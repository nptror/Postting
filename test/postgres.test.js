import { importTokenKey, seal } from '../src/security.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {postgresDB} from '../server/supabase.js';
import { library,tick } from '../src/library.js';
import app from '../src/api.js';
import {start,advance} from '../src/posts.js';

test('Supabase schema and bound queries support sessions, duplicate requests and publication state',async t=>{
  const pg=new PGlite();
  t.after(()=>pg.close());
  // Supabase supplies these roles and the storage catalog in hosted projects.
  await pg.exec(`CREATE ROLE flowershop_runtime LOGIN NOINHERIT; CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`);
  await pg.exec(await readFile(new URL('../supabase/migrations/0001_flowershop.sql',import.meta.url),'utf8'));
  await pg.exec(await readFile(new URL('../supabase/migrations/0002_library.sql',import.meta.url),'utf8'));
  await pg.exec(await readFile(new URL('../supabase/migrations/0004_security.sql',import.meta.url),'utf8'));
  await pg.exec('SET ROLE flowershop_runtime');
  await assert.rejects(pg.query('SELECT endpoint FROM flowershop.scheduler_config'),/permission denied/);
  await assert.rejects(pg.query('DELETE FROM flowershop.sessions'),/permission denied/);
  await pg.query("SELECT 1 FROM flowershop.scheduler_config WHERE secret='test'");
  const DB=postgresDB({async unsafe(sql,args){
    const {rows,affectedRows}=await pg.query(sql,args);rows.count=affectedRows;return rows;
  }});
  const env={tokenKey:await importTokenKey(Buffer.alloc(32,1).toString("base64")),APP_URL:'https://shop.example/',DB, IMAGES:{readUrl:async()=>'https://storage.example/image'}};
  const url='https://shop.example/api/session';
  const session=await app.fetch(new Request(url,{headers:{Origin:env.APP_URL.slice(0,-1)}}),env);
  assert.equal(session.status,200);
  const handle=(await session.json()).session;
  const {id}=await DB.first('SELECT id FROM sessions');
  const s={id,account:'test-account',token:'test-token',expires:2e9};
  s.token=await seal(env.tokenKey,s,s.token);
  await DB.run('INSERT INTO images(id,owner,mime,uploader) VALUES(?,?,?,?)','pic',id,'image/png',s.account);
  await pg.query("INSERT INTO flowershop.images(id,owner,mime,uploader) SELECT 'quota'||n,$1,'image/png','quota-user' FROM generate_series(1,25) n",[id]);
  await assert.rejects(DB.run("INSERT INTO images(id,owner,mime,uploader) VALUES('overflow',?,'image/png','quota-user')",id),/image_quota/);
  await start(env,s,{id:'pic'},'Hoa');
  await start(env,s,{id:'pic'},'Hoa');
  const latest=await (await app.fetch(new Request(url,{headers:{Origin:'https://shop.example','X-Session':handle}}),env)).json();
  assert.equal(latest.post.stage,'queued');
  let published=0;
  t.mock.method(globalThis,'fetch',async u=>{
    if(u.pathname.endsWith('/threads'))return Response.json({id:'container'});
    if(u.pathname.endsWith('/threads_publish')){published++;return Response.json({id:'media'});}
    if(u.pathname.endsWith('/container'))return Response.json({status:'FINISHED'});
    return Response.json({permalink:'https://www.threads.com/@test/post/sample'});
  });
  await advance(env,s,'pic');await advance(env,s,'pic');
  assert.equal((await advance(env,s,'pic')).stage,'done');
  assert.equal(published,1);
  await DB.run('UPDATE sessions SET account=?,token=?,expires=? WHERE id=?',s.account,s.token,s.expires,id);
  await DB.run('INSERT INTO images(id,owner,mime,uploader) VALUES(?,?,?,?)','scheduled',id,'image/png',s.account);
  await library(env,s,{action:'add',id:'scheduled'});
  await library(env,s,{action:'save',due:Math.ceil(Date.now()/60000)*60+60});
  await DB.run('UPDATE schedules SET due=?',Math.floor(Date.now()/1000));
  env.GROQ_API_KEY='mock';
  env.GROQ_MODEL='qwen/qwen3.8-27b';
  const mockMeta=globalThis.fetch.mock;
  const previous=mockMeta.calls.length;
  mockMeta.mockImplementation(async u=>{
    if(typeof u==='string')return Response.json({choices:[{message:{content:'Hoa cho hôm nay'}}]});
    if(u.pathname.endsWith('/threads'))return Response.json({id:'container2'});
    if(u.pathname.endsWith('/threads_publish'))return Response.json({id:'media2'});
    if(u.pathname.endsWith('/container2'))return Response.json({status:'FINISHED'});
    return Response.json({permalink:'https://www.threads.com/@test/post/sample2'});
  });
  await tick(env);
  assert.equal(mockMeta.calls.length-previous,5);
  const result=await library(env,s,{});
  assert.equal(result.items[0].stage,'done');
  assert.equal(result.schedule.due,0);
});

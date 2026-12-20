import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {postgresDB} from '../server/supabase.js';
import worker from '../src/worker.js';
import {start,advance} from '../src/posts.js';

test('Supabase schema and bound queries support sessions, duplicate requests and publication state',async t=>{
  const pg=new PGlite();
  t.after(()=>pg.close());
  // Supabase supplies these roles and the storage catalog in hosted projects.
  await pg.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`);
  await pg.exec(await readFile(new URL('../supabase/migrations/0001_flowershop.sql',import.meta.url),'utf8'));
  const DB=postgresDB({async unsafe(sql,args){
    const {rows,affectedRows}=await pg.query(sql,args);rows.count=affectedRows;return rows;
  }});
  const env={DB, IMAGES:{readUrl:async()=>'https://storage.example/image'}};
  const url='https://shop.example/api/session';
  const session=await worker.fetch(new Request(url),env);
  assert.equal(session.status,200);
  const cookie=session.headers.get('Set-Cookie').split(';')[0];
  const id=cookie.slice(3);
  const s={id,account:'test-account',token:'test-token',expires:2e9};
  await DB.prepare('INSERT INTO images(id,owner,mime) VALUES(?,?,?)').bind('pic',id,'image/png').run();
  await start(env,s,{id:'pic'},'Hoa');
  await start(env,s,{id:'pic'},'Hoa');
  const latest=await (await worker.fetch(new Request(url,{headers:{Cookie:cookie}}),env)).json();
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
});


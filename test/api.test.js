import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import app from '../src/api.js';
import { captionLength } from '../public/rules.js';

const origin='https://flowers.example';
async function fixture(t) {
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('./sqlite.sql',import.meta.url),'utf8'));
  t.after(()=>sql.close());
  const files=new Map();
  const env={APP_URL:origin+'/Postting/',THREADS_APP_ID:'test',THREADS_APP_SECRET:'mock',GROQ_API_KEY:'mock',GROQ_MODEL:'qwen/qwen3.8-27b',
    DB:{
      run:async(query,...args)=>sql.prepare(query).run(...args).changes,
      first:async(query,...args)=>sql.prepare(query).get(...args)
    },IMAGES:{put:(id,data)=>files.set(id,data),readUrl:async id=>origin+'/media/'+id,delete:id=>files.delete(id)}};
  let sid='';
  const call=(path,body,headers={})=>app.fetch(new Request(origin+path,{
    method:body===undefined?'GET':'POST',headers:{Origin:origin,'X-Session':sid,...headers},
    body:body===undefined?undefined:body instanceof Uint8Array?body:JSON.stringify(body)
  }),env);
  const session=await call('/api/session'); sid=(await session.json()).session;
  sql.prepare('UPDATE sessions SET account=?,username=?,token=?,expires=? WHERE id=?').run('123','flowers','fake',2e9,sid);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4u8AAAAASUVORK5CYII=','base64');
  const upload=async()=> (await (await call('/api/images',png,{'Content-Type':'image/png'})).json()).id;
  return {call,sql,png,upload,sid,env};
}
test('Upload rejects MIME mismatch, oversized bodies, corrupt image, extreme aspect ratio and CSRF',async t=>{
  const {call,png}=await fixture(t);
  const send=(data,mime,headers)=>call('/api/images',data,{'Content-Type':mime,...headers});
  assert.equal((await send(png,'image/gif')).status,415);
  assert.equal((await send(png,'image/jpeg')).status,422);
  assert.equal((await send(png.slice(0,25),'image/png')).status,422);
  assert.equal((await send(png,'image/png',{'Content-Length':'9999999'})).status,413);
  assert.equal((await send(new Uint8Array(8388609),'image/png')).status,413);
  const wide=Buffer.from(png);wide.writeUInt32BE(100,16);
  assert.equal((await send(wide,'image/png')).status,422);
  assert.equal((await send(png,'image/png',{Origin:'https://other.example'})).status,403);
});
test('Caption uses image and handles Groq errors; publishing validates length and token expiry',async t=>{
  const {call,upload,sql}=await fixture(t);const id=await upload();assert.ok(id);
  const input={id,idea:'Hoa hồng'};
  t.mock.method(globalThis,'fetch',async(_,init)=>{
    const body=JSON.parse(init.body);assert.equal(body.messages[1].content[1].image_url.url,origin+'/media/'+id);
    assert.deepEqual(JSON.parse(body.messages[1].content[0].text),{yChinh:input.idea});
    assert.match(body.messages[0].content,/sốp/);
    return Response.json({choices:[{message:{content:'Hoa hồng hôm nay'}}]});
  });
  assert.equal((await (await call('/api/caption',input)).json()).caption,'Hoa hồng hôm nay');
  globalThis.fetch.mock.mockImplementation(async()=>new Response('',{status:429}));
  assert.match((await (await call('/api/caption',input)).json()).error,/giới hạn/);
  assert.equal(captionLength('🌹'),4);
  assert.equal((await call('/api/posts',{id,caption:'a'.repeat(501)})).status,422);
  sql.exec('UPDATE sessions SET expires=1');
  assert.equal((await call('/api/posts',{id,caption:'Hoa'})).status,401);
});
test('Photo-only captions default to the flower shop voice and require visual context',async t=>{
  const {call,upload,env}=await fixture(t);
  const id=await upload();
  const groq=t.mock.method(globalThis,'fetch',async(_,options)=>{
    const {messages}=JSON.parse(options.body);
    assert.match(messages[0].content,/sốp/);
    assert.equal(messages[1].content[1].image_url.url,origin+'/media/'+id);
    return Response.json({choices:[{message:{content:'Sopp ưng mấy em hoa hồng hồng phấn nè 🎀'}}]});
  });
  const result=await call('/api/caption',{id,idea:''});
  assert.equal(result.status,200);
  assert.equal((await result.json()).caption,'Sốp ưng mấy em hoa hồng phấn nè 🎀');
  env.GROQ_MODEL='text-only';
  assert.equal((await call('/api/caption',{id})).status,400);
  assert.equal(groq.mock.callCount(),1);
});

test('Caption rotation uses one gentle sales prompt per four successful drafts',async t=>{
  const {call,upload}=await fixture(t);
  const id=await upload();
  const recent=[];
  const prompts=[];
  t.mock.method(globalThis,'fetch',async(_,request)=>{
    const {messages}=JSON.parse(request.body);
    prompts.push(messages[0].content);
    const context=JSON.parse(messages[1].content[0].text);
    assert.deepEqual(context.cauGanDay ?? [],recent);
    if(recent.length) assert.ok(context.tranhDungLaiEmoji.includes(recent[0].split(' ').at(-1)));
    return Response.json({choices:[{message:{content:'Bó hoa '+prompts.length+' 🌸'}}]});
  });
  for(let turn=0;turn<8;turn++){
    const result=await call('/api/caption',{id,turn,recent});
    assert.equal(result.status,200);
    const {caption}=await result.json();
    const icon=caption.split(' ').at(-1);
    assert.ok(!recent.some(text=>text.includes(icon)));
    recent.unshift(caption);
    recent.length=Math.min(recent.length,4);
  }
  assert.equal(new Set(prompts).size,8);
  assert.deepEqual(prompts.map(p=>p.includes('lời mời nhẹ')),[false,false,false,true,false,false,false,true]);
  assert.equal((await call('/api/caption',{id,turn:-1})).status,400);
  assert.equal((await call('/api/caption',{id,recent:[...recent,'thừa']})).status,400);
  globalThis.fetch.mock.mockImplementation(async()=>Response.json({choices:[{message:{content:recent[0]}}]}));
  assert.match((await (await call('/api/caption',{id,recent})).json()).error,/trùng/);
});

test('Concurrent submits, refresh and lost publish response reuse the same container',async t=>{
  const {call,upload,sql}=await fixture(t);const id=await upload();
  let published=false, creates=0, attempts=0; const statuses=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url.pathname.endsWith('/threads')) {creates++;return Response.json({id:'c1'});}
    if(url.pathname.endsWith('/c1')) {statuses.push(published?'PUBLISHED':'FINISHED');return Response.json({status:statuses.at(-1)});}
    if(url.pathname.endsWith('/threads_publish')){
      assert.equal(init.body.get('creation_id'),'c1');attempts++;
      if(!published){published=true;throw Error('timeout after commit');}
      return Response.json({id:'p1'});
    }
    return Response.json({permalink:'https://www.threads.com/@flowers/post/example'});
  });
  const input={id,caption:'Hoa'};await Promise.all([call('/api/posts',input),call('/api/posts',input)]);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM posts').get().n,1);
  const step=()=>call('/api/advance',{id});
  await Promise.all([step(),step()]);assert.equal(creates,1);
  assert.equal((await step()).status,503);
  assert.equal((await (await call('/api/session')).json()).post.stage,'publishing');
  await step();await step();await step();assert.deepEqual(statuses,['FINISHED','PUBLISHED']);assert.equal(attempts,2);
  const {post}=await (await call('/api/session')).json();assert.equal(post.stage,'done');assert.equal(post.media,'p1');assert.ok(post.permalink);
});
test('OAuth state is single-use and Meta code 190 prompts reconnection',async t=>{
  const {call,upload}=await fixture(t);const {url}=await (await call('/api/connect',{})).json();
  const state=new URL(url).searchParams.get('state');assert.ok(state);
  const cb=()=>call('/api/callback',{code:'x',state});
  assert.equal(new URL(url).searchParams.get('redirect_uri'),origin+'/Postting/');
  t.mock.method(globalThis,'fetch',async url=>Response.json(url.pathname==='/oauth/access_token'?{access_token:'short'}:
    url.pathname==='/access_token'?{access_token:'long',expires_in:3600}:{id:'123',username:'flowers'}));
  assert.equal((await cb()).status,200);
  assert.equal((await cb()).status,403);
  const id=await upload();await call('/api/posts',{id,caption:'Hoa'});
  globalThis.fetch.mock.mockImplementation(async()=>Response.json({error:{code:190}},{status:400}));
  const denied=await call('/api/advance',{id});assert.equal(denied.status,401);assert.match((await denied.json()).error,/kết nối lại/);
});


test('Signed storage upload is scoped to the session and validated before promotion',async t=>{
  const {env,sid,call,png}=await fixture(t);
  const removed=[]; let staged=png;
  env.IMAGES.uploadUrl=async key=>'https://storage.example/'+key;
  env.IMAGES.staged=async key=>{ assert.ok(target.url.endsWith(key));return new Blob([staged]); };
  env.IMAGES.delete=async key=>removed.push(key);
  const target=await (await call('/api/upload-target',{})).json();
  assert.ok(target.url.endsWith('/'+target.id));
  assert.ok(!target.url.includes(sid));
  const input={id:target.id,mime:'image/png'};
  assert.equal((await call('/api/upload-confirm',input)).status,201);
  staged=new Uint8Array([0xff]);
  assert.equal((await call('/api/upload-confirm',input)).status,422);
  assert.equal(removed.length,2);
});

test('Groq retries the same caption on 429 and respects both organizations cooldowns',async t=>{
  const {env,upload,call}=await fixture(t);
  const id=await upload();
  env.GROQ_API_KEY_2='backup';
  const keys=[], bodies=[];
  let status=200;
  t.mock.method(globalThis,'fetch',async(_,init)=>{
    keys.push(init.headers.Authorization);
    bodies.push(init.body);
    if(keys.length===1 || status===429) return new Response(null,{status:429,headers:{'Retry-After':'100'}});
    return Response.json({choices:[{message:{content:'Hoa'}}]});
  });
  assert.equal((await call('/api/caption',{id})).status,200);
  assert.deepEqual(keys,['Bearer mock','Bearer backup']);
  assert.equal(bodies[0],bodies[1]);
  status=429;
  assert.equal((await call('/api/caption',{id})).status,429);
  const blocked=await call('/api/caption',{id});
  assert.equal(blocked.status,429);
  assert.ok((await blocked.json()).retryAfter>0);
  assert.deepEqual(keys,['Bearer mock','Bearer backup','Bearer backup']);
});

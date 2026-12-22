import { digest, seal, limit, audit } from './security.js';
import { meta, now, Problem, requireValue, row, run, upload, makeCaption, connected } from './services.js';
import { library } from './library.js';
import { start, advance, view } from './posts.js';

const json = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
async function stagingKey(sid,id) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sid));
  const folder=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  return 'staging/'+folder+'/'+id;
}

async function api(req,env) {
  const path=new URL(req.url).pathname.replace(/^\/flowershop\//,'/');
  const method=req.method;
  requireValue(req.headers.get('Origin')===new URL(env.APP_URL).origin,403,'Nguồn yêu cầu không hợp lệ.');
  let handle=req.headers.get('X-Session');
  let s=handle?.length===36 && await row(env,'SELECT * FROM sessions WHERE session_hash=? AND valid_until>?',await digest(handle),now());
  let sid=s?.id;
  if (path==='/api/session' && method==='GET') {
    if (!s) {
      await limit(env,'session','global',120);
      handle=crypto.randomUUID();
      sid=crypto.randomUUID();
      await run(env,'INSERT INTO sessions(id,session_hash,valid_until) VALUES(?,?,?)',sid,await digest(handle),now()+900);
      s={id:sid};
    }
    const latest=await row(env,'SELECT * FROM posts WHERE owner=? AND id IN (SELECT id FROM images WHERE library IS NULL) ORDER BY created DESC,rowid DESC LIMIT 1',sid);
    return json({session:handle,account:s.account?{id:s.account,name:s.username,active:!!s.token&&s.expires>now()}:null,post:view(latest)});
  }
  requireValue(s,401,'Phiên đã hết hạn. Hãy tải lại trang.');
  if (path==='/api/logout' && method==='POST') {
    await run(env,'UPDATE sessions SET token=NULL,expires=0,state=NULL,session_hash=NULL,valid_until=0 WHERE id=?',sid);
    await run(env,'UPDATE schedules SET due=0,retry=0,lease=NULL,image=NULL WHERE owner=?',sid);
    if(s.account) await audit(env,s.account,'logout');
    return json({ok:true});
  }
  if (path==='/api/library' && method==='POST') {
    connected(s);
    return json(await library(env,s,await req.json()));
  }
  if (path==='/api/connect' && method==='POST') {
    requireValue(env.THREADS_APP_ID && env.THREADS_APP_SECRET,503,'Quản trị viên cần cấu hình Threads App ID và App Secret.');
    await limit(env,'connect',sid,10);
    const state=crypto.randomUUID();
    await run(env,'UPDATE sessions SET state=?,state_until=? WHERE id=?',state,now()+600,sid);
    const params=new URLSearchParams({client_id:env.THREADS_APP_ID,redirect_uri:env.APP_URL,scope:'threads_basic,threads_content_publish',response_type:'code',state});
    return json({url:'https://threads.com/oauth/authorize?'+params});
  }
  if (path==='/api/callback' && method==='POST') {
    const {state,code}=await req.json();
    requireValue(typeof state==='string' && typeof code==='string' && code,400,'Chưa cấp quyền Threads.');
    const valid=await run(env,'UPDATE sessions SET state=NULL WHERE id=? AND state=? AND state_until>?',sid,state,now());
    requireValue(valid,403,'Phiên cấp quyền không hợp lệ hoặc đã hết hạn. Hãy kết nối lại.');
    try {
      const short=await meta('/oauth/access_token',{form:{client_id:env.THREADS_APP_ID,client_secret:env.THREADS_APP_SECRET,grant_type:'authorization_code',redirect_uri:env.APP_URL,code}});
      requireValue(short.access_token,502,'Thiếu token.');
      const long=await meta('/access_token',{query:{grant_type:'th_exchange_token',client_secret:env.THREADS_APP_SECRET,access_token:short.access_token}});
      requireValue(long.access_token && long.expires_in,502,'Thiếu token dài hạn.');
      const me=await meta('/v1.0/me',{token:long.access_token,query:{fields:'id,username'}});
      requireValue(me.id && me.username,502,'Không đọc được tài khoản.');
      if(s.account && s.account!==me.id) return json({error:'Hãy đăng xuất trước khi đổi tài khoản Threads.'},409);
      const next=crypto.randomUUID();
      const token=await seal(env.tokenKey,{id:sid,account:me.id},long.access_token);
      const updated=await run(env,'UPDATE sessions SET account=?,username=?,token=?,expires=?,session_hash=?,valid_until=? WHERE id=? AND session_hash=?',
        me.id,me.username,token,now()+Number(long.expires_in),await digest(next),now()+43200,sid,await digest(handle));
      if(!updated) return json({error:'Phiên đã kết thúc. Hãy kết nối lại.'},401);
      return json({ok:true,session:next});
    } catch { throw new Problem(502,'Kết nối thất bại. Kiểm tra thông tin ứng dụng và URL chuyển hướng.'); }
  }
  if (env.IMAGES.uploadUrl && method==='POST' && path==='/api/upload-target') {
    connected(s);
    await limit(env,'upload',s.account,30);
    const id=crypto.randomUUID();
    return json({id,url:await env.IMAGES.uploadUrl(await stagingKey(sid,id))});
  }
  if (env.IMAGES.uploadUrl && method==='POST' && path==='/api/upload-confirm') {
    connected(s);
    const {id,mime,library:inLibrary}=await req.json();
    requireValue(typeof id==='string' && /^[a-f0-9-]{36}$/.test(id),400,'Mã ảnh không hợp lệ.');
    const key=await stagingKey(sid,id);
    const blob=await env.IMAGES.staged(key);
    try {
      const request=new Request(req.url,{method:'POST',headers:{'Content-Type':mime},body:blob});
      return json({id:await upload(request,env,sid,s.account,inLibrary===true?s.account:null)},201);
    } finally { await env.IMAGES.delete(key); }
  }
  if ((path==='/api/images' || path==='/api/library-upload') && method==='POST') {
    connected(s);
    await limit(env,'upload',s.account,30);
    return json({id:await upload(req,env,sid,s.account,path==='/api/library-upload'?s.account:null)},201);
  }
  if (method==='POST' && ['/api/caption','/api/posts','/api/advance','/api/remove','/api/preview'].includes(path)) {
    let input;
    try { input=await req.json(); } catch {}
    requireValue(typeof input?.id==='string',400,'Thiếu mã ảnh.');
    if (path==='/api/advance') return json(await advance(env,s,input.id));
    const image=await row(env,'SELECT * FROM images WHERE id=? AND owner=? AND library IS NULL',input.id,sid);
    requireValue(image,404,'Hãy chọn lại ảnh.');
    if (path==='/api/preview') return json({url:await env.IMAGES.readUrl(image.id,300)});
    if (path==='/api/remove') {
      const result=await run(env,'DELETE FROM images WHERE id=? AND owner=? AND library IS NULL AND NOT EXISTS (SELECT 1 FROM posts WHERE id=?)',image.id,sid,image.id);
      if(result) await env.IMAGES.delete(image.id);
      return json({ok:true});
    }
    connected(s);
    if(path==='/api/caption') await limit(env,'caption',s.account,12);
    if(path==='/api/caption') return json({caption:await makeCaption(env,image,input)});
    return json(await start(env,s,image,input.caption));
  }
  throw new Problem(404,'Đường dẫn không tồn tại.');
}
export default {async fetch(req,env) {
  try { return await api(req,env); }
  catch(e) { return json({...(e.retryAfter ? {retryAfter:e.retryAfter} : {}),error:e instanceof Problem?e.message:'Lỗi dịch vụ. Hãy kiểm tra kết nối cơ sở dữ liệu và kho ảnh rồi thử lại.'},e.status||500); }
}};

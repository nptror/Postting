import { meta, now, Problem, requireValue, row, run, upload, makeCaption, connected } from './services.js';
import { start, advance, view } from './posts.js';

const json = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const redirect = path => new Response(null,{status:303,headers:{Location:path,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const callback = env => new URL('/api/callback',env.APP_ORIGIN).href;
async function api(req,env) {
  const {pathname:path,searchParams:q,origin} = new URL(req.url);
  const method = req.method;
  if (method==='POST') requireValue(req.headers.get('Origin')===origin,403,'Nguồn yêu cầu không hợp lệ. Hãy tải lại trang.');
  let sid=req.headers.get('Cookie')?.match(/(?:^|; *)fs=([a-f\d-]{36})(?:;|$)/)?.[1];
  let s=sid && await row(env,'SELECT * FROM sessions WHERE id=?',sid);
  if (path==='/api/session' && method==='GET') {
    if (!s) { sid=crypto.randomUUID(); await run(env,'INSERT INTO sessions(id) VALUES(?)',sid); s={id:sid}; }
    const latest=await row(env,'SELECT * FROM posts WHERE owner=? ORDER BY created DESC,rowid DESC LIMIT 1',sid);
    const res=json({directUpload:!!env.IMAGES.uploadUrl,account:s.account?{id:s.account,name:s.username,active:!!s.token&&s.expires>now()}:null,post:view(latest)});
    res.headers.append('Set-Cookie','fs='+sid+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=7776000'+(origin.startsWith('https:')?'; Secure':''));
    return res;
  }
  if (path.startsWith('/media/') && ['GET','HEAD'].includes(method)) {
    const id=path.slice(7);
    const image=await row(env,'SELECT * FROM images WHERE id=?',id);
    requireValue(image && (image.owner===sid || image.readable_until>now()),404,'Ảnh không còn khả dụng.');
    if (env.IMAGES.readUrl) return redirect(await env.IMAGES.readUrl(id,120));
    const file=await env.IMAGES.get(id);
    requireValue(file,404,'Không tìm thấy ảnh.');
    return new Response(method==='HEAD'?null:file.body,{headers:{'Content-Type':image.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }
  requireValue(s,401,'Phiên đã hết hạn. Hãy tải lại trang.');
  if (path==='/api/connect' && method==='POST') {
    requireValue(env.THREADS_APP_ID && env.THREADS_APP_SECRET,503,'Quản trị viên cần cấu hình Threads App ID và App Secret.');
    requireValue(origin===env.APP_ORIGIN,400,
      `Bạn đang mở ${origin}. Để kết nối Threads, hãy mở ${env.APP_ORIGIN} sau khi Worker được triển khai.`);
    const state=crypto.randomUUID();
    await run(env,'UPDATE sessions SET state=?,state_until=? WHERE id=?',state,now()+600,sid);
    const params=new URLSearchParams({client_id:env.THREADS_APP_ID,redirect_uri:callback(env),scope:'threads_basic,threads_content_publish',response_type:'code',state});
    return json({url:'https://threads.com/oauth/authorize?'+params});
  }
  if (path==='/api/callback' && method==='GET') {
    const valid=await run(env,'UPDATE sessions SET state=NULL WHERE id=? AND state=? AND state_until>?',sid,q.get('state'),now());
    if (!valid.meta.changes || !q.get('code')) return redirect('/?auth=denied');
    try {
      const short=await meta('/oauth/access_token',{form:{client_id:env.THREADS_APP_ID,client_secret:env.THREADS_APP_SECRET,grant_type:'authorization_code',redirect_uri:callback(env),code:q.get('code')}});
      requireValue(short.access_token,502,'Thiếu token.');
      const long=await meta('/access_token',{query:{grant_type:'th_exchange_token',client_secret:env.THREADS_APP_SECRET,access_token:short.access_token}});
      requireValue(long.access_token && long.expires_in,502,'Thiếu token dài hạn.');
      const me=await meta('/v1.0/me',{token:long.access_token,query:{fields:'id,username'}});
      requireValue(me.id && me.username,502,'Không đọc được tài khoản.');
      await run(env,'UPDATE sessions SET account=?,username=?,token=?,expires=? WHERE id=?',me.id,me.username,long.access_token,now()+Number(long.expires_in),sid);
      return redirect('/?auth=ok');
    } catch { return redirect('/?auth=failed'); }
  }
  if (env.IMAGES.uploadUrl && method==='POST' && path==='/api/upload-target') {
    connected(s);
    const id=crypto.randomUUID();
    return json({id,url:await env.IMAGES.uploadUrl('staging/'+sid+'/'+id)});
  }
  if (env.IMAGES.uploadUrl && method==='POST' && path==='/api/upload-confirm') {
    connected(s);
    const {id,mime}=await req.json();
    requireValue(typeof id==='string' && /^[a-f0-9-]{36}$/.test(id),400,'Mã ảnh không hợp lệ.');
    const key='staging/'+sid+'/'+id;
    const blob=await env.IMAGES.staged(key);
    try {
      const request=new Request(req.url,{method:'POST',headers:{'Content-Type':mime},body:blob});
      return json({id:await upload(request,env,sid)},201);
    } finally { await env.IMAGES.delete(key); }
  }
  if (path==='/api/images' && method==='POST') {
    connected(s);
    return json({id:await upload(req,env,sid)},201);
  }
  if (method==='POST' && ['/api/caption','/api/posts','/api/advance','/api/remove'].includes(path)) {
    let input;
    try { input=await req.json(); } catch {}
    requireValue(typeof input?.id==='string',400,'Thiếu mã ảnh.');
    if (path==='/api/advance') return json(await advance(env,s,input.id));
    const image=await row(env,'SELECT * FROM images WHERE id=? AND owner=?',input.id,sid);
    requireValue(image,404,'Hãy chọn lại ảnh.');
    if (path==='/api/remove') {
      const result=await run(env,'DELETE FROM images WHERE id=? AND owner=? AND NOT EXISTS (SELECT 1 FROM posts WHERE id=?)',image.id,sid,image.id);
      if(result.meta.changes) await env.IMAGES.delete(image.id);
      return json({ok:true});
    }
    connected(s);
    if(path==='/api/caption') return json({caption:await makeCaption(env,image,input)});
    return json(await start(env,s,image,input.caption));
  }
  throw new Problem(404,'Đường dẫn không tồn tại.');
}
export default {async fetch(req,env) {
  try { return await api(req,env); }
  catch(e) { return json({error:e instanceof Problem?e.message:'Lỗi dịch vụ. Hãy kiểm tra kết nối cơ sở dữ liệu và kho ảnh rồi thử lại.'},e.status||500); }
}};


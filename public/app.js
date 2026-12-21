import { apiBase } from './config.js';
import { MAX_BYTES, captionLength } from './rules.js';
const $=id=>document.getElementById(id);
let account, imageId, post, busy=false, checking=false, localDemo=false;
const say=text=>{$('status').textContent=text};
async function api(path,data) {
  const options=data instanceof File?{method:'POST',headers:{'Content-Type':data.type},body:data}:data===undefined?{}:
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};
  const session=localStorage.getItem('flowershop-session');
  if(session) options.headers={...options.headers,'X-Session':session};
  let r;
  try {r=await fetch(apiBase+'/api/'+path,options);} catch {throw Error('Mất kết nối. Kiểm tra mạng rồi thử lại.');}
  const body=await r.json();
  if (!r.ok) throw Object.assign(Error(body.error||'Không thực hiện được yêu cầu.'),{retryAfter:body.retryAfter});
  if(body.session) localStorage.setItem('flowershop-session',body.session);
  return body;
}
function render() {
  const count=captionLength($('caption').value.trim());
  $('count').textContent=count+' / 500'; $('count').classList.toggle('over',count>500);
  $('editor').disabled=busy||!!post||!account?.active;
  $('connect').disabled=busy||checking;
  $('generate').disabled=!imageId;
  $('generate').textContent=$('caption').value.trim()?'Tạo lại caption':'Tạo caption';
  $('remove').hidden=!imageId;
  $('publish').disabled=busy||!!post||!account?.active||!imageId||!count||count>500;
  $('photo').hidden=!imageId; $('empty').hidden=!!imageId;
  if(imageId && $('photo').dataset.id!==imageId) {
    const id=imageId;
    $('photo').dataset.id=id;
    $('photo').removeAttribute('src');
    api('preview',{id}).then(({url})=>{
      if(imageId===id) $('photo').src=url;
    }).catch(e=>{delete $('photo').dataset.id;say(e.message);});
  }
  if(!imageId){delete $('photo').dataset.id;$('photo').removeAttribute('src');}
  $('copy').textContent=$('caption').value;
  $('retry').hidden=!post||['done','failed'].includes(post.stage)||checking;
  $('reset').hidden=!post||!['done','failed'].includes(post.stage);
  $('link').hidden=!post?.permalink;
  if(post?.permalink) $('link').href=post.permalink;
}
async function action(fn) {
  if(busy)return;
  busy=true;render();
  try {await fn();} catch(e){say(e.message);} finally {busy=false;render();}
}
async function load(){
  const data=await api('session');account=data.account;post=data.post;
  localDemo=!!data.localDemo;
  $('connect').hidden=localDemo;
  $('demo').hidden=!localDemo;
  if(localDemo) $('publish').textContent='Thử đăng mô phỏng';
  $('identity').textContent=account?'@'+account.name+(account.active?'':' · Cần kết nối lại'):'Chưa kết nối';
  $('byline').textContent=account?'@'+account.name:'Tài khoản Threads';
  $('connect').textContent=account?'Kết nối lại':'Kết nối Threads';
  if(post){imageId=post.id;$('caption').value=post.caption;
    if(post.account!==account?.id)$('byline').textContent='Threads · '+post.account;
    say(post.message||stages[post.stage]);}
  render();
}
const stages={queued:'Đang chuẩn bị ảnh…',processing:'Đang chờ Meta xử lý ảnh…',publishing:'Đang xác nhận xuất bản…',link:'Đã đăng. Đang lấy liên kết…',done:'Đã đăng lên Threads.',failed:'Đăng bài thất bại.'};
async function monitor(){
  if(checking||!post)return;
  checking=true;render();
  try {
    for(let i=0;i<20;i++){
      if(['done','failed'].includes(post.stage))break;
      say(stages[post.stage]); post=await api('advance',{id:post.id});
      say(post.message||stages[post.stage]);render();
      if(!['done','failed'].includes(post.stage)) await new Promise(r=>setTimeout(r,3000));
    }
    if(!['done','failed'].includes(post.stage))say('Meta vẫn đang xử lý. Bấm kiểm tra lại để tiếp tục.');
  }catch(e){say(e.message);}finally{checking=false;render();}
}
$('connect').onclick=()=>action(async()=>{location.assign((await api('connect',{})).url);});
$('file').onchange=()=>action(async()=>{
  const file=$('file').files[0];$('file').value='';if(!file)return;
  if(file.size>MAX_BYTES)throw Error('Ảnh vượt quá 8 MB. Hãy giảm dung lượng.');
  if(!['image/jpeg','image/png'].includes(file.type))throw Error('Hãy chọn JPEG hoặc PNG.');
  say('Đang tải ảnh…'); const old=imageId;
  if(localDemo) {
    imageId=(await api('images',file)).id;
  } else {
    const target=await api('upload-target',{});
    const response=await fetch(target.url,{method:'PUT',headers:{'Content-Type':file.type},body:file,credentials:'omit'});
    if(!response.ok) throw Error('Không tải được ảnh lên Supabase. Hãy kiểm tra mạng và chọn lại ảnh.');
    imageId=(await api('upload-confirm',{id:target.id,mime:file.type})).id;
  }
  $('caption').value='';
  render();
  const cleanup = old && api('remove',{id:old}).catch(()=>null);
  await generateCaption();
  if(old && !await cleanup) say('Đã tạo caption. Chưa xóa được ảnh cũ trên máy chủ.');
});
$('remove').onclick=()=>action(async()=>{
  await api('remove',{id:imageId});
  imageId=null;
  $('caption').value='';
  say('Đã xóa ảnh.');
});
$('idea').oninput=$('caption').oninput=render;
let pendingCaptionTimer;
async function generateCaption() {
  clearTimeout(pendingCaptionTimer);
  say('Đang tạo caption từ ảnh…');
  const key='flowershop-drafts:'+account.id;
  const {turn=0,recent=[]}=JSON.parse(sessionStorage.getItem(key) || '{}');
  const id = imageId, idea = $('idea').value, draft = $('caption').value;
  let result;
  try { result = await api('caption',{id,idea,turn,recent}); }
  catch (e) {
    if (!e.retryAfter) throw e;
    say('Chờ tạo caption. Sẽ thử lại sau '+e.retryAfter+' giây nếu bạn giữ trang này mở.');
    pendingCaptionTimer = setTimeout(()=>{
      if (!busy && !post && imageId===id && $('idea').value===idea && $('caption').value===draft)
        action(generateCaption);
    },Math.min(e.retryAfter*1000,2147483647));
    return;
  }
  const {caption}=result;
  sessionStorage.setItem(key,JSON.stringify({
    turn:turn+1,
    recent:[caption,...recent].slice(0,4)
  }));
  $('caption').value=caption;
  say('Đã tạo caption. Bạn có thể chỉnh sửa trước khi đăng.');
}
$('generate').onclick=()=>action(generateCaption);
$('publish').onclick=()=>action(async()=>{say('Đang lưu yêu cầu đăng…');post=await api('posts',{id:imageId,caption:$('caption').value});await monitor();});
$('retry').onclick=monitor;
$('reset').onclick=()=>{post=null;imageId=null;$('idea').value=$('caption').value='';$('generate').textContent='Tạo caption';say('');render();};
render();
async function initialize() {
  const params=new URLSearchParams(location.search);
  if(params.has('code') || params.has('error')) {
    history.replaceState({},'',location.pathname);
    try {
      await api('callback',{state:params.get('state'),code:params.get('code')});
      say('Đã kết nối Threads.');
    } catch(e) {say(e.message);}
  }
  await load();
  if(account?.active && post && !['done','failed'].includes(post.stage))monitor();
}
initialize().catch(e=>say(e.message));

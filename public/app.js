import { MAX_BYTES, captionLength, tones } from './rules.js';
const $=id=>document.getElementById(id);
let account, imageId, post, directUpload=false, busy=false, checking=false;
const say=text=>{$('status').textContent=text};
async function api(path,data) {
  const options=data===undefined?{}:data instanceof File?{method:'POST',headers:{'Content-Type':data.type},body:data}:
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};
  let r;
  try {r=await fetch('/api/'+path,options);} catch {throw Error('Mất kết nối. Kiểm tra mạng rồi thử lại.');}
  const body=await r.json();
  if (!r.ok) throw Error(body.error||'Không thực hiện được yêu cầu.');
  return body;
}
function render() {
  const count=captionLength($('caption').value.trim());
  $('count').textContent=count+' / 500'; $('count').classList.toggle('over',count>500);
  $('editor').disabled=busy||!!post||!account?.active;
  $('connect').disabled=busy||checking;
  $('generate').disabled=!imageId||!$('idea').value.trim();
  $('remove').hidden=!imageId;
  $('publish').disabled=busy||!!post||!account?.active||!imageId||!count||count>500;
  $('photo').hidden=!imageId; $('empty').hidden=!!imageId;
  if(imageId && $('photo').getAttribute('src')!=='/media/'+imageId) $('photo').src='/media/'+imageId;
  if(!imageId) $('photo').removeAttribute('src');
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
  const data=await api('session');account=data.account;post=data.post;directUpload=data.directUpload;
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
tones.forEach(t=>$('tone').add(new Option(t,t)));
$('connect').onclick=()=>action(async()=>{location.assign((await api('connect',{})).url);});
$('file').onchange=()=>action(async()=>{
  const file=$('file').files[0];$('file').value='';if(!file)return;
  if(file.size>MAX_BYTES)throw Error('Ảnh vượt quá 8 MB. Hãy giảm dung lượng.');
  if(!['image/jpeg','image/png'].includes(file.type))throw Error('Hãy chọn JPEG hoặc PNG.');
  say('Đang tải ảnh…'); const old=imageId;
  if(directUpload) {
    const target=await api('upload-target',{});
    const response=await fetch(target.url,{method:'PUT',headers:{'Content-Type':file.type},body:file,credentials:'omit'});
    if(!response.ok) throw Error('Không tải được ảnh lên Supabase. Hãy kiểm tra mạng và chọn lại ảnh.');
    imageId=(await api('upload-confirm',{id:target.id,mime:file.type})).id;
  } else {
    imageId=(await api('images',file)).id;
  }
  if(old)await api('remove',{id:old});say('Đã tải ảnh.');
});
$('remove').onclick=()=>action(async()=>{await api('remove',{id:imageId});imageId=null;say('Đã xóa ảnh.');});
$('idea').oninput=$('caption').oninput=render;
$('generate').onclick=()=>action(async()=>{say('Đang tạo caption…');
  const {caption}=await api('caption',{id:imageId,idea:$('idea').value,tone:$('tone').value});
  $('caption').value=caption;$('generate').textContent='Tạo lại caption';say('Đã tạo caption. Bạn có thể chỉnh sửa trước khi đăng.');
});
$('publish').onclick=()=>action(async()=>{say('Đang lưu yêu cầu đăng…');post=await api('posts',{id:imageId,caption:$('caption').value});await monitor();});
$('retry').onclick=monitor;
$('reset').onclick=()=>{post=null;imageId=null;$('idea').value=$('caption').value='';$('generate').textContent='Tạo caption';say('');render();};
render();
load().then(()=>{const auth=new URLSearchParams(location.search).get('auth');
 if(auth){say(auth==='ok'?'Đã kết nối Threads.':auth==='denied'?'Quyền chưa được cấp hoặc phiên kết nối đã hết hạn. Hãy kết nối lại.':'Kết nối thất bại. Kiểm tra App Secret, URI chuyển hướng và quyền của ứng dụng.');history.replaceState({},'','/');}
 if(account?.active && post && !['done','failed'].includes(post.stage))monitor();
}).catch(e=>say(e.message));


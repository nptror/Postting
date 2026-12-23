import { apiBase } from './config.js';
import { MAX_BYTES, captionLength } from './rules.js';
localStorage.removeItem('flowershop-session');
const $=id=>document.getElementById(id);
let account, imageId, post, busy=false, checking=false, localDemo=false;
const say=text=>{$('status').textContent=text};
async function api(path,data,signal) {
  const options=data instanceof File?{method:'POST',headers:{'Content-Type':data.type},body:data}:data===undefined?{}:
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};
  const session=sessionStorage.getItem('flowershop-session');
  if(session) options.headers={...options.headers,'X-Session':session};
  let r;
  try {
    r=await fetch(apiBase+'/api/'+path,{...options,signal});
  } catch {
    if(signal?.aborted) throw Error('Máy chủ phản hồi chậm. Làm mới kho trước khi thử lại.');
    throw Error('Mất kết nối. Kiểm tra mạng rồi thử lại.');
  }
  const body=await r.json();
  if (!r.ok) throw Object.assign(Error(body.error||'Không thực hiện được yêu cầu.'),{status:r.status,retryAfter:body.retryAfter});
  if(body.session) sessionStorage.setItem('flowershop-session',body.session);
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
      if(!validPhotoUrl(url)) throw Error('Chưa lấy được địa chỉ ảnh. Hãy tải lại trang.');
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
  $('logout').hidden=!account||localDemo;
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
$('connect').onclick=async()=>{
  if(!await canLeaveSchedule()) return;
  action(async()=>{location.assign((await api('connect',{})).url);});
};
$('file').onchange=()=>action(async()=>{
  const file=$('file').files[0];$('file').value='';if(!file)return;
  say('Đang tải ảnh…');
  const old=imageId;
  imageId=await uploadFile(file);
  if(manualPreview) URL.revokeObjectURL(manualPreview);
  manualPreview=URL.createObjectURL(file);
  $('photo').dataset.id=imageId;
  $('photo').src=manualPreview;
  $('caption').value='';
  render();
  const cleanup = old && api('remove',{id:old}).catch(()=>null);
  await generateCaption();
  if(old && !await cleanup) say('Đã tạo caption. Chưa xóa được ảnh cũ trên máy chủ.');
});
function confirmDelete(photo,note,onDelete) {
  const dialog=$('deleteDialog');
  const preview=$('deletePhoto');
  preview.hidden=!photo.getAttribute('src');
  if(!preview.hidden) preview.src=photo.src;
  $('deleteNote').textContent=note;
  dialog.returnValue='';
  dialog.onclose=()=>{
    preview.removeAttribute('src');
    dialog.onclose=null;
    if(dialog.returnValue==='delete') onDelete();
  };
  dialog.showModal();
}
$('remove').onclick=()=>confirmDelete($('photo'),'Ảnh và caption đang soạn sẽ bị xóa.',()=>action(async()=>{
  await api('remove',{id:imageId});
  imageId=null;
  $('caption').value='';
  say('Đã xóa ảnh.');
}));
$('idea').oninput=$('caption').oninput=render;
let pendingCaptionTimer, manualPreview;

// Only send the session header to the app API, never to a signed storage URL.
function sendPhoto(file, report, storageUrl) {
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open(storageUrl?'PUT':'POST',storageUrl || apiBase+'/api/library-upload');
    xhr.setRequestHeader('Content-Type',file.type);
    if(!storageUrl) xhr.setRequestHeader('X-Session',sessionStorage.getItem('flowershop-session'));
    xhr.responseType='json';
    xhr.timeout=90000;
    let idle;
    function resetTimer() {
      clearTimeout(idle);
      idle=setTimeout(()=>xhr.abort(),30000);
    }
    xhr.onloadend=()=>clearTimeout(idle);
    xhr.ontimeout=xhr.onabort=()=>reject(Error('Quá thời gian chờ. Làm mới kho trước khi thử lại.'));
    xhr.onerror=()=>reject(Error('Mất kết nối. Kiểm tra mạng và làm mới kho.'));
    xhr.upload.onprogress=e=>{
      resetTimer();
      if(e.lengthComputable && e.total) report('Đang gửi '+Math.floor(100*e.loaded/e.total)+'%');
    };
    xhr.upload.onload=()=>{resetTimer();report('Đang lưu…');};
    xhr.onload=()=>{
      if(xhr.status>=200 && xhr.status<300 && (storageUrl || xhr.response?.id)) resolve(xhr.response?.id);
      else reject(Error(xhr.response?.error || 'Tải ảnh thất bại (HTTP '+xhr.status+'). Làm mới kho rồi thử lại.'));
    };
    resetTimer();
    report('Đang gửi 0%');
    xhr.send(file);
  });
}

async function uploadFile(file,library=false,report=()=>{}) {
  if(file.size>MAX_BYTES)throw Error('Ảnh vượt quá 8 MB. Hãy giảm dung lượng.');
  if(!['image/jpeg','image/png'].includes(file.type))throw Error('Hãy chọn JPEG hoặc PNG.');
  if(localDemo || file.size<=4*1024*1024) {
    if(library) return sendPhoto(file,report);
    return (await api('images',file)).id;
  }
  report('Đang kết nối…');
  const target=await api('upload-target',{},AbortSignal.timeout(30000));
  await sendPhoto(file,report,target.url);
  report('Đang kiểm tra và lưu…');
  return (await api('upload-confirm',{id:target.id,mime:file.type,library},AbortSignal.timeout(45000))).id;
}

async function uploadBatch(files) {
  const list=$('fileProgress'),bar=$('batchBar');
  list.replaceChildren();
  $('uploadProgress').hidden=false;
  bar.max=files.length;
  bar.value=0;
  const start=Date.now();
  let saved=0,failed=0;
  function update() {
    bar.value=saved+failed;
    const elapsed=Math.floor((Date.now()-start)/1000);
    const state=bar.value===files.length?'Hoàn tất':'Đang tải '+files.length+' ảnh';
    $('batchStatus').textContent=state+' · Đã lưu '+saved+'/'+files.length+
      (failed?' · '+failed+' lỗi':'')+' · '+elapsed+' giây';
  }
  const queue=files.map(file=>{
    const row=document.createElement('li'),name=document.createElement('span'),status=document.createElement('span');
    name.textContent=name.title=file.name;
    status.textContent='Đang chờ';
    row.append(name,status);
    list.append(row);
    return {file,status};
  }).values();
  async function worker() {
    for(const {file,status} of queue) {
      let id;
      try {
        id=await uploadFile(file,true,message=>{status.textContent=message;});
      } catch(e) {
        failed++;
        status.className='uploadError';
        status.textContent=e.message;
        update();
        continue;
      }
      saved++;
      status.textContent='Đã lưu';
      previews.set(id,{url:URL.createObjectURL(file),expires:Infinity});
      if(galleryData) {
        galleryData.items.push({id});
        showGallery(galleryData.items,galleryData.schedule);
      }
      update();
    }
  }
  update();
  const timer=setInterval(update,1000);
  try { await Promise.all(Array.from({length:Math.min(5,files.length)},worker)); }
  finally { clearInterval(timer);update(); }
}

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
$('logout').onclick=()=>action(async()=>{
  if(!confirm('Đăng xuất và dừng lịch do phiên này quản lý? Bài đã gửi cho Threads có thể vẫn được đăng.')) return;
  await api('logout',{});
  sessionStorage.removeItem('flowershop-session');
  sessionStorage.removeItem('flowershop-drafts:'+account.id);
  window.removeEventListener('beforeunload',warnBeforeExit);
  location.reload();
});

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
  if($('manual').hidden) await refreshLibrary();
  if(account?.active && post && !['done','failed'].includes(post.stage))monitor();
}
initialize().catch(e=>say(e.message));

const vietnamTime = seconds => new Date((seconds+7*3600)*1000).toISOString().slice(0,16);
const localDate = seconds => new Date(seconds*1000).toLocaleString('vi-VN',{
  timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'
});
const previews=new Map();
function validPhotoUrl(url) {
  return typeof url==='string' && /^(https?:\/\/|blob:|data:image\/(jpeg|png);base64,)/i.test(url);
}
async function loadPreview(photo) {
  const id=photo.dataset.id;
  try {
    const data=await api('library',{action:'preview',id});
    if(!photo.isConnected) return;
    const url=validPhotoUrl(data.url) ? data.url : data.items?.find(item=>item.id===id)?.url;
    if(!validPhotoUrl(url)) {
      previewFailed(photo);
      return;
    }
    previews.set(id,{url,expires:Date.now()+1500000});
    photo.src=url;
  } catch { previewFailed(photo); }
}
function previewFailed(photo) {
  if(!photo.isConnected) return;
  previews.delete(photo.dataset.id);
  photo.alt='Chưa tải được ảnh';
  const retry=document.createElement('button');
  retry.textContent='Tải lại ảnh';
  retry.onclick=()=>{
    retry.remove();
    photo.removeAttribute('src');
    loadPreview(photo);
  };
  photo.after(retry);
}
const visiblePhotos=new IntersectionObserver(entries=>{
  for (const entry of entries) {
    if(!entry.isIntersecting) continue;
    const photo=entry.target;
    visiblePhotos.unobserve(photo);
    loadPreview(photo);
  }
},{rootMargin:'200px'});
let galleryData;
let galleryReadAt=0;
let updatingLibrary=false;
function freshGallery() {
  if(!galleryData || Date.now()-galleryReadAt>=30000) return false;
  const due=galleryData.schedule?.due;
  return !due || due*1000>Date.now();
}
let reloadRequested=false;
function showLibrary(data,summary) {
  const {schedule,items}=data;
  if(!summary) {
    if(!Array.isArray(items)) throw Error('Chưa lấy được danh sách ảnh. Bấm Làm mới kho để thử lại.');
    showGallery(items,schedule);
    return;
  }
  const remaining=data.remaining ?? items?.filter(item=>!item.stage && item.id!==schedule?.image).length;
  if(!Number.isInteger(remaining)) throw Error('Chưa lấy được số ảnh. Hãy làm mới lịch.');
  $('plan').textContent=schedule?.due
    ? (schedule.image?'Đang xử lý lượt ':'Lượt tiếp theo ')+localDate(schedule.due)+(schedule.daily?' · Hằng ngày':' · Một lần')
    : 'Lịch đang tắt';
  $('outcome').textContent=schedule?.message || '';
  savedSchedule=schedule;
  readyPhotos=remaining;
  if(!scheduleEdited) restoreSchedule();
  updateScheduleControls();
  $('explain').textContent=localDemo?'Bản thử trên máy gửi ảnh cho Groq và mô phỏng đăng khi máy chủ local đang chạy.':
    'Đến giờ, hệ thống chọn ngẫu nhiên một ảnh, tạo caption và tự đăng lên @'+account.name+' ngay cả khi bạn đóng trang.';
}
function showGallery(items,schedule) {
  const remaining=items.filter(item=>!item.stage && item.id!==schedule?.image).length;
  $('stock').textContent=remaining+' ảnh sẵn sàng · '+items.length+' ảnh trong kho';
  const gallery=$('gallery');
  const existing=new Map([...gallery.children].map(tile=>[tile.dataset.id,tile]));
  const current=new Set(items.map(item=>item.id));
  for(const [id,preview] of previews) {
    if(current.has(id) && preview.expires>Date.now()) continue;
    if(preview.url.startsWith('blob:')) URL.revokeObjectURL(preview.url);
    previews.delete(id);
  }
  for(const [id,tile] of existing) {
    if(current.has(id)) continue;
    visiblePhotos.unobserve(tile.querySelector('img'));
    tile.remove();
  }
  if (!items.length) gallery.textContent='Thêm ảnh để bắt đầu hẹn giờ.';
  else if(!gallery.childElementCount) gallery.replaceChildren();
  for (const item of items) {
    const previous=existing.get(item.id);
    const state=JSON.stringify([item.stage,item.message,item.caption,item.permalink,item.id===schedule?.image]);
    if(previous?.dataset.state===state) continue;
    const tile=document.createElement('div');
    tile.dataset.id=item.id;
    tile.dataset.state=state;
    const photo=document.createElement('img');
    photo.alt='Ảnh trong kho';
    photo.loading='lazy';
    photo.dataset.id=item.id;
    photo.onerror=()=>previewFailed(photo);
    const url=previews.get(item.id)?.url ?? item.url;
    if(validPhotoUrl(url)) photo.src=url;
    else visiblePhotos.observe(photo);
    tile.append(photo);
    const info=document.createElement('small');
    info.textContent=item.message || stages[item.stage] || (item.id===schedule?.image?'Đã chọn':'Sẵn sàng');
    if(localDemo && item.stage==='done') info.textContent='Đã đăng mô phỏng';
    tile.append(info);
    if(item.caption) {
      const details=document.createElement('details');
      const summary=document.createElement('summary');
      summary.textContent='Caption';
      details.append(summary,item.caption);
      tile.append(details);
    }
    if(item.permalink && !localDemo) {
      const link=document.createElement('a');
      link.href=item.permalink;
      link.target='_blank';
      link.rel='noopener noreferrer';
      link.textContent='Mở bài ↗';
      tile.append(link);
    }
    if(!item.stage && item.id!==schedule?.image) {
      const remove=document.createElement('button');
      remove.textContent='Xóa ảnh';
      remove.onclick=()=>confirmDelete(photo,'Ảnh sẽ bị xóa khỏi kho và không thể khôi phục.',
        ()=>refreshLibrary({action:'remove',id:item.id}));
      tile.append(remove);
    }
    if(previous) {
      visiblePhotos.unobserve(previous.querySelector('img'));
      previous.replaceWith(tile);
    } else gallery.append(tile);
  }
}

async function refreshLibrary(input={},files=[]) {
  if(updatingLibrary) { reloadRequested=true; return; }
  const summary=!$('schedule').hidden;
  const status=$('libraryStatus');
  if(!account?.active) {
    $('collection').disabled=$('calendar').disabled=true;
    status.textContent='Kết nối Threads để quản lý kho ảnh và lịch đăng.';
    return;
  }
  updatingLibrary=true;
  $('reloadGallery').disabled=true;
  $('collection').disabled=$('calendar').disabled=true;
  try {
    status.textContent=summary?'Đang đọc lịch…':input.action==='remove'?'Đang xóa ảnh…':'Đang tải danh sách ảnh…';
    if(files.length) {
      status.textContent='';
      await uploadBatch(files);
    } else if(!summary) $('uploadProgress').hidden=true;
    let data;
    if(files.length && galleryData) {
      data=galleryData;
    } else {
      data=await api('library',{...input,summary,compact:!!galleryData});
      if(input.action==='remove' && !Array.isArray(data.items)) {
        data=galleryData && data.ok
          ? {...galleryData,items:galleryData.items.filter(item=>item.id!==input.id)}
          : await api('library',{});
      } else if(!summary) {
        galleryReadAt=Date.now();
      }
    }
    if(summary) galleryReadAt=0;
    else galleryData=data;
    const saved=input.action==='save' || input.action==='stop';
    if(saved) {
      setScheduleEdited(false);
      if(input.action==='stop') rememberInactiveTime();
    }
    showLibrary(data,summary);
    status.textContent=saved?'Đã lưu lịch.':'';
    return true;
  } catch(e) { status.textContent=e.message; }
  finally {
    updatingLibrary=false;
    $('reloadGallery').disabled=false;
    $('collection').disabled=$('calendar').disabled=false;
    if(reloadRequested) {
      reloadRequested=false;
      if($('manual').hidden) refreshLibrary();
    }
  }
}
for(const mode of ['manual','library','schedule']) {
  $(mode+'Tab').onclick=async()=>{
    if(!$(mode).hidden) return;
    if(!await canLeaveSchedule()) return;
    for(const name of ['manual','library','schedule']) {
      $(name).hidden=name!==mode;
      $(name+'Tab').setAttribute('aria-pressed',String(name===mode));
    }
    $('libraryStatus').hidden=mode==='manual';
    if(mode==='manual') return;
    if(!updatingLibrary && freshGallery()) {
      $('libraryStatus').textContent='';
      if(mode==='schedule') showLibrary(galleryData,true);
      return;
    }
    refreshLibrary();
  };
}
$('reloadGallery').onclick=()=>refreshLibrary();
$('photos').onchange=()=>{
  const files=Array.from($('photos').files);
  if(!files.length) return;
  $('photos').value='';
  refreshLibrary({},files);
};
$('refreshLibrary').onclick=()=>refreshLibrary();
let savedSchedule, readyPhotos=0, scheduleEdited=false;
let originalFields;
function scheduleFields() {
  return {
    date:$('startDate').value, time:$('startTime').value,
    daily:$('daily').checked, enabled:$('autoPost').checked
  };
}
function rememberInactiveTime() {
  localStorage.setItem('flowershop-time:'+account.id,JSON.stringify(scheduleFields()));
}
function restoreSchedule() {
  const schedule=savedSchedule;
  const inactive=JSON.parse(localStorage.getItem('flowershop-time:'+account.id) || '{}');
  const [date,time]=schedule?.due?vietnamTime(schedule.due).split('T'):[inactive.date,inactive.time];
  $('autoPost').checked=!!schedule?.due;
  $('startDate').value=date || '';
  $('startTime').value=time || '';
  $('daily').checked=schedule?.due?!!schedule.daily:!!inactive.daily;
  originalFields=scheduleFields();
}
function warnBeforeExit(event) {
  event.preventDefault();
  event.returnValue=true;
}
function setScheduleEdited(edited) {
  scheduleEdited=edited;
  if(edited) window.addEventListener('beforeunload',warnBeforeExit);
  else window.removeEventListener('beforeunload',warnBeforeExit);
}
function updateScheduleControls() {
  const enabled=$('autoPost').checked;
  const pending=enabled?'Nhấn Lưu để áp dụng lịch đăng.':
    savedSchedule?.due?'Nhấn Lưu để tắt lịch đăng.':'Lưu giờ trên thiết bị này và giữ lịch tắt.';
  $('autoHint').textContent=scheduleEdited?pending:(enabled?'Đã bật':'Đã tắt');
  $('saveSchedule').disabled=!scheduleEdited;
}
$('calendar').oninput=()=>{
  const fields=scheduleFields();
  setScheduleEdited(Object.keys(fields).some(key=>fields[key]!==originalFields?.[key]));
  updateScheduleControls();
};
async function canLeaveSchedule() {
  if(!scheduleEdited) return true;
  if(updatingLibrary) return false;
  const dialog=$('leaveSchedule');
  $('leaveNote').textContent=$('autoPost').checked?'Bạn có muốn lưu lịch tự động đăng trước khi rời trang này?':
    savedSchedule?.due?'Chọn Lưu để tắt tự động đăng. Bỏ thay đổi sẽ giữ lịch đang chạy.':
    'Chọn Lưu để giữ giờ đã chỉnh trên thiết bị này. Lịch vẫn tắt.';
  dialog.returnValue='stay';
  const choice=await new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue),{once:true});
    dialog.showModal();
  });
  if(choice==='save') return saveSchedule();
  if(choice!=='discard') return false;
  setScheduleEdited(false);
  restoreSchedule();
  updateScheduleControls();
  return true;
}
$('saveSchedule').onclick=saveSchedule;
async function saveSchedule() {
  if(!$('autoPost').checked) {
    if(savedSchedule?.due) return refreshLibrary({action:'stop'});
    rememberInactiveTime();
    originalFields=scheduleFields();
    setScheduleEdited(false);
    updateScheduleControls();
    $('libraryStatus').textContent='Đã lưu giờ trên thiết bị này. Lịch đang tắt.';
    return true;
  }
  if(!readyPhotos || savedSchedule?.image) {
    $('libraryStatus').textContent=savedSchedule?.image?'Hãy đợi lượt đăng hiện tại hoàn tất.':'Hãy thêm ảnh vào kho trước khi bật lịch.';
    return false;
  }
  if(!$('startDate').reportValidity() || !$('startTime').reportValidity()) return;
  const due=Date.parse($('startDate').value+'T'+$('startTime').value+':00+07:00')/1000;
  if(!Number.isFinite(due) || due<=Date.now()/1000) {
    $('libraryStatus').textContent='Chọn ngày giờ trong tương lai theo giờ Việt Nam.';
    return;
  }
  const daily=$('daily').checked;
  if(!localDemo && !confirm('Tự động đăng '+(daily?'hằng ngày từ ':'một bài lúc ')+localDate(due)+' lên @'+account.name+' mà không cần duyệt caption?')) return;
  return refreshLibrary({action:'save',due,daily});
}
setInterval(()=>{
  if(!$('schedule').hidden && !document.hidden && savedSchedule?.due && !updatingLibrary) refreshLibrary();
},60000);

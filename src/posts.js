import { connected, meta, now, Problem, requireValue, row, run, shareImage, validateCaption } from './services.js';

import { openToken } from './security.js';
export function view(p) {
  if (!p) return null;
  const {id,account,caption,stage,media,permalink,message} = p;
  return {id,account,caption,stage,media,permalink,message};
}
export async function start(env,s,image,caption) {
  connected(s);
  caption = validateCaption(caption);
  await run(env,`INSERT INTO posts(id,owner,account,caption,created) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    image.id,s.id,s.account,caption,now());
  const p = await row(env,'SELECT * FROM posts WHERE id=? AND owner=?',image.id,s.id);
  requireValue(p.account===s.account && p.caption===caption,409,'Ảnh đã thuộc lần đăng trước. Kiểm tra kết quả hoặc chọn ảnh lại để tạo bài mới.');
  return view(p);
}

// One external operation per lease. Persist the container before any publish call.
export async function advance(env,s,id) {
  const lease = crypto.randomUUID();
  const find = () => row(env,'SELECT * FROM posts WHERE id=? AND owner=?',id,s.id);
  let p = await find();
  requireValue(p,404,'Không tìm thấy bài đăng.');
  if (['done','failed'].includes(p.stage)) return view(p);
  connected(s);
  requireValue(p.account===s.account,409,'Kết nối lại tài khoản đã chọn khi bắt đầu đăng.');
  const lock = await run(env,`UPDATE posts SET lease=?,lease_until=? WHERE id=? AND owner=?
    AND stage NOT IN ('done','failed') AND lease_until<=?`,lease,now()+90,id,s.id,now());
  if (!lock) return view(await find());
  const save = (fields,...values) => run(env,'UPDATE posts SET '+fields+' WHERE id=? AND lease=?',...values,id,lease);
  try {
    p = await find();
    const opts = {token:await openToken(env,s)};
    if (!p.container) {
      const image_url = await shareImage(env,id);
      const data = await meta('/v1.0/'+s.account+'/threads',{...opts,form:{media_type:'IMAGE',image_url,text:p.caption}});
      requireValue(data.id,502,'Meta chưa trả mã container. Hãy thử lại.');
      await save("stage='processing',container=?,message=NULL",data.id);
    } else if (!p.media) {
      const {status,error_message} = await meta('/v1.0/'+p.container,{...opts,query:{fields:'status,error_message'}});
      if (['EXPIRED','ERROR'].includes(status)) {
        await save("stage='failed',message=?",status==='EXPIRED'?'Container đã hết hạn. Chọn lại ảnh để tạo bài mới.':
          'Meta không xử lý được ảnh'+(error_message==='INVALID_ASPEC_RATIO'?' do tỉ lệ chưa phù hợp':'')+'. Hãy kiểm tra URL công khai và chọn lại ảnh.');
      } else if (['FINISHED','PUBLISHED'].includes(status)) {
        // Meta documents replay with the same published creation_id returns the original post ID.
        await save("stage='publishing',message=NULL");
        const data = await meta('/v1.0/'+s.account+'/threads_publish',{...opts,form:{creation_id:p.container}});
        requireValue(data.id,503,'Chưa nhận được mã bài. Kiểm tra trạng thái để khôi phục kết quả.');
        await save("stage='link',media=?,message=NULL",data.id);
      }
    } else {
      const {permalink} = await meta('/v1.0/'+p.media,{...opts,query:{fields:'permalink'}});
      requireValue(/^https:\/\/(www\.)?threads\.(com|net)\//.test(permalink),502,'Bài đã đăng. Hãy kiểm tra lại để lấy liên kết.');
      await save("stage='done',permalink=?,message=NULL",permalink);
    }
  } catch(e) {
    if (e instanceof Problem && e.status===401) {
      await run(env,'UPDATE sessions SET expires=0 WHERE id=? AND token=?',s.id,s.token);
    }
    await save('message=?',e instanceof Problem?e.message:'Chưa xác nhận được kết quả. Hãy kiểm tra lại.');
    throw e;
  } finally { await save('lease=NULL,lease_until=0'); }
  return view(await find());
}


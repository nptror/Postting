import { connected, makeCaption, now, Problem, requireValue, row, run } from './services.js';
import { start, advance } from './posts.js';

const available = 'library=? AND NOT EXISTS (SELECT 1 FROM posts WHERE posts.id=images.id)';

export async function library(env,s,input) {
  const {account,id:owner}=s;
  const {action,id}=input;
  requireValue([undefined,'add','remove','save','stop','preview'].includes(action),400,'Thao tác kho ảnh không hợp lệ.');
  if (action==='add' || action==='remove' || action==='preview') {
    requireValue(typeof id==='string' && id.length>0,400,'Thiếu mã ảnh.');
  }
  if (action==='preview') {
    requireValue(await row(env,'SELECT id FROM images WHERE id=? AND library=?',id,account),404,'Ảnh không còn trong kho.');
    const url=env.IMAGES.thumbnail ? await env.IMAGES.thumbnail(id) : await env.IMAGES.readUrl(id,1800);
    return {url};
  }
  if (action==='add') {
    const added=await run(env,`UPDATE images SET library=? WHERE owner=? AND id=? AND library IS NULL
      AND NOT EXISTS (SELECT 1 FROM posts WHERE id=?)`,account,owner,id,id);
    requireValue(added,409,'Ảnh đã được sử dụng.');
    return {ok:true};
  }
  if (action==='remove') {
    const removed=await run(env,`DELETE FROM images WHERE id=? AND ${available}
      AND NOT EXISTS (SELECT 1 FROM schedules WHERE image=?)`,id,account,id);
    requireValue(removed,409,'Ảnh đã được chọn hoặc đã xóa. Hãy tải lại kho.');
    await env.IMAGES.delete(id);
    if(input.compact===true) return {ok:true};
  }
  if (action==='save' || action==='stop') {
    const due=action==='stop'?0:input.due;
    if (action==='save') {
      requireValue(Number.isInteger(due) && due>now() && due<2147483647 && due%60===0,400,'Chọn thời điểm trong tương lai.');
      requireValue(await row(env,'SELECT id FROM images WHERE '+available+' LIMIT 1',account),409,'Hãy thêm ảnh chưa đăng vào kho.');
    }
    if (action==='stop') {
      const stopped=await run(env,`UPDATE schedules SET due=0,retry=0,image=NULL,lease=NULL,message='Đã tắt lịch.'
        WHERE account=? AND (lease IS NULL OR retry<=?)
        AND NOT EXISTS (SELECT 1 FROM posts WHERE posts.id=schedules.image AND stage NOT IN ('done','failed'))`,account,now());
      requireValue(stopped,409,'Lượt đăng đang xử lý. Hãy kiểm tra kết quả rồi tắt lịch.');
    } else {
      const saved=await run(env,`INSERT INTO schedules(account,owner,due,daily) VALUES(?,?,?,?)
      ON CONFLICT(account) DO UPDATE SET due=excluded.due,daily=excluded.daily,owner=excluded.owner,
      retry=0,message=NULL WHERE schedules.image IS NULL AND schedules.lease IS NULL`,
      account,owner,due,input.daily===true?1:0);
      requireValue(saved,409,'Lượt đăng đang chạy. Vui lòng đợi kết quả trước khi đổi lịch.');
    }
  }
  if(action==='save'||action==='stop') await audit(env,account,'schedule_'+action);
  const schedule=await row(env,'SELECT due,daily,image,message,last_run FROM schedules WHERE account=?',account);
  if (input.summary===true) {
    const counts=await row(env,`SELECT COUNT(*) AS remaining FROM images WHERE ${available}
      AND NOT EXISTS (SELECT 1 FROM schedules WHERE schedules.image=images.id)`,account);
    return {schedule,remaining:Number(counts.remaining)};
  }
  const items=await env.DB.all(`SELECT images.id,posts.stage,posts.caption,posts.permalink,posts.message
    FROM images LEFT JOIN posts ON posts.id=images.id WHERE images.library=?
    ORDER BY posts.created DESC,images.id`,account);
  return {schedule,items};
}

import { audit, limit } from './security.js';

export async function tick(env) {
  const time=now();
  const job=await row(env,`SELECT * FROM schedules WHERE due>0 AND due<=? AND retry<=? ORDER BY due LIMIT 1`,time,time);
  if (!job) return;
  const lease=crypto.randomUUID();
  const locked=await run(env,`UPDATE schedules SET lease=?,retry=?,image=COALESCE(image,
    (SELECT id FROM images WHERE ${available} ORDER BY random() LIMIT 1))
    WHERE account=? AND owner=? AND due=? AND retry<=?`,
    lease,time+180,job.account,job.account,job.owner,job.due,time);
  if (!locked) return;
  const {image}=await row(env,'SELECT image FROM schedules WHERE lease=?',lease);
  const finish=async(message,stop=false)=>{
    await audit(env,job.account,stop?'schedule_stopped':'schedule_finished');
    const next=job.daily && !stop ? job.due+(Math.floor((now()-job.due)/86400)+1)*86400 : 0;
    await run(env,`UPDATE schedules SET image=NULL,lease=NULL,retry=0,due=?,message=?,last_run=?,turn=turn+1
      WHERE lease=?`,next,message,time,lease);
  };
  const retry=(message,delay=60)=>run(env,`UPDATE schedules SET lease=NULL,retry=?,message=? WHERE lease=?`,
    now()+delay,message,lease);
  try {
    if (!image) return await finish('Kho hết ảnh chưa đăng. Hãy thêm ảnh và bật lịch lại.',true);
    const s=await row(env,'SELECT * FROM sessions WHERE id=? AND account=?',job.owner,job.account);
    if (!s || !s.token || s.expires<=now()) return await finish('Kết nối lại Threads và đặt lại lịch.',true);
    // One distinct automatic attempt per account and local day, including after rescheduling.
    const day=Math.floor((now()+7*3600)/86400);
    await run(env,'INSERT INTO auto_runs(account,day_number,image) VALUES(?,?,?) ON CONFLICT(account,day_number) DO NOTHING',s.account,day,image);
    const reserved=await row(env,'SELECT image FROM auto_runs WHERE account=? AND day_number=?',s.account,day);
    if(reserved.image!==image) return await finish('Đã dùng lượt đăng tự động hôm nay. Mỗi ngày tối đa một bài.');
    let post=await row(env,'SELECT * FROM posts WHERE id=?',image);
    if (!post) {
      await limit(env,'caption',s.account,12);
      const recent=await env.DB.all('SELECT caption FROM posts WHERE account=? ORDER BY created DESC LIMIT 4',s.account);
      const caption=await makeCaption(env,{id:image},{turn:job.turn,recent:recent.map(r=>r.caption)});
      post=await start(env,s,{id:image},caption);
    }
    if (env.demo) {
      await run(env,"UPDATE posts SET stage='done',permalink='/done' WHERE id=?",image);
      return await finish('Đã đăng mô phỏng.');
    }
    for (let i=0;i<3 && !['done','failed'].includes(post.stage);i++) {
      if(!await row(env,'SELECT 1 FROM schedules WHERE lease=? AND due>0',lease)) return;
      const stage=post.stage;
      post=await advance(env,s,image);
      if (stage===post.stage) break;
    }
    if (post.stage==='done') return await finish('Đã đăng lên Threads.');
    if (now()-job.due>=900 && post.stage!=='failed') {
      return await finish('Chưa xác nhận được kết quả. Hãy kiểm tra Threads trước khi bật lại lịch.',true);
    }
    if (post.stage==='failed') return await finish(post.message || 'Đăng thất bại.');
    await retry('Đang chờ Threads xác nhận.',5);
  } catch(e) {
    const message=e instanceof Problem?e.message:'Lỗi kết nối khi đăng theo lịch.';
    if (e.status===401 || now()-job.due>=900 || [400,422].includes(e.status)) {
      return finish(message+' Lịch đã dừng. Kiểm tra kết quả trước khi bật lại.',true);
    }
    await retry(message+' Sẽ thử lại.',Math.min(e.retryAfter || 60,900));
  }
}

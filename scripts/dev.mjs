import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import app from '../src/api.js';

import { digest } from '../src/security.js';
import { tick } from '../src/library.js';
const origin = 'http://127.0.0.1:8188';
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../test/sqlite.sql', import.meta.url), 'utf8'));
const files = new Map();
const env = {
  demo: true,
  APP_URL: origin,
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GROQ_API_KEY_2: process.env.GROQ_API_KEY_2,
  GROQ_MODEL: process.env.GROQ_MODEL || 'qwen/qwen3.8-27b',
  DB: {
    all: (query,...args) => db.prepare(query).all(...args),
    first: (sql,...args) => db.prepare(sql).get(...args),
    run: (sql,...args) => db.prepare(sql).run(...args).changes
  },
  IMAGES: {
    put: (id,data,mime) => files.set(id,{data,mime}),
    delete: id => files.delete(id),
    readUrl(id) {
      const {data,mime} = files.get(id);
      return 'data:'+mime+';base64,'+Buffer.from(data).toString('base64');
    },
    async thumbnail(id) {
      const file=files.get(id);
      if (!file.thumbnail) {
        const jpeg=await sharp(file.data).rotate().resize(360,360,{fit:'inside',withoutEnlargement:true})
          .flatten({background:'white'}).jpeg({quality:75}).toBuffer();
        file.thumbnail='data:image/jpeg;base64,'+jpeg.toString('base64');
      }
      return file.thumbnail;
    },
    async inlineImage(id) {
      const {data} = files.get(id);
      const resized = await sharp(data).rotate().resize(1280,1280,{fit:'inside',withoutEnlargement:true})
        .flatten({background:'white'}).jpeg({quality:85}).toBuffer();
      return 'data:image/jpeg;base64,'+resized.toString('base64');
    }
  }
};

setInterval(()=>tick(env).catch(()=>console.error('Demo schedule failed')),5000).unref();
const assets = new Map([
  ['/favicon.png','image/png'],
  ['/favicon.svg','image/svg+xml'],
  ['/fonts/noto-color-emoji-hands.woff2','font/woff2'],
  ['/', 'text/html'], ['/app.js','text/javascript'], ['/rules.js','text/javascript'], ['/style.css','text/css']
]);
async function handle(req) {
  if(req.headers.host !== new URL(origin).host) return new Response(null,{status:403});
  const path = new URL(req.url,origin).pathname;
  if(assets.has(path)) {
    const file = path==='/' ? '/index.html' : path;
    return new Response(readFileSync(new URL('../public'+file,import.meta.url)),{
      headers:{'Content-Type':assets.get(path)+'; charset=utf-8'}
    });
  }
  if(path==='/config.js') return new Response("export const apiBase='';",{headers:{'Content-Type':'text/javascript'}});
  if(path==='/done') return new Response('Đã thử đăng. Bài chỉ hiển thị trên máy bạn.');
  if(req.method==='POST' && req.headers.origin!==origin) return new Response(null,{status:403});
  const headers = new Headers(req.headers);
  headers.set('Origin',origin);
  const request = new Request(origin+path,{method:req.method,headers,
    body:req.method==='POST'?req:undefined,duplex:'half'});
  if(path==='/api/session' && req.method==='GET') {
    const session = await (await app.fetch(request,env)).json();
    db.prepare('UPDATE sessions SET account=?,username=?,token=?,expires=? WHERE session_hash=?')
      .run('demo','demo_local','local',Math.floor(Date.now()/1000)+86400,await digest(session.session));
    return Response.json({...session,localDemo:true,account:{id:'demo',name:'demo_local',active:true}});
  }
  if(path==='/api/posts' && req.method==='POST') {
    const {id,caption}=await request.json();
    return Response.json({id,caption,stage:'done',permalink:'/done',message:'Đã đăng mô phỏng trên máy.'});
  }
  if(['/api/library','/api/library-upload','/api/images','/api/preview','/api/remove','/api/caption'].includes(path)) return app.fetch(request,env);
  return Response.json({error:'Bản thử chỉ hỗ trợ tạo caption và đăng mô phỏng.'},{status:404});
}

createServer(async (req,res)=>{
  try {
    const response = await handle(req);
    res.writeHead(response.status,{...Object.fromEntries(response.headers),'Cache-Control':'no-store'});
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500,{'Content-Type':'application/json'});
    res.end(JSON.stringify({error:'Không xử lý được yêu cầu. Thử chọn lại ảnh JPEG hoặc PNG.'}));
  }
}).listen(8188,'127.0.0.1',()=>console.log('FlowerShop '+origin));

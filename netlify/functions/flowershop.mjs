import app from '../../src/worker.js';
import { productionEnv } from '../../server/supabase.js';

let env;
export default async function handler(request) {
  try {
    env ??= productionEnv(process.env);
    return await app.fetch(request, env);
  } catch {
    return Response.json({error:'Máy chủ chưa kết nối được Supabase. Hãy kiểm tra cấu hình Netlify.'},
      {status:503, headers:{'Cache-Control':'no-store'}});
  }
}

export const config = { path: ['/api/*', '/media/*'] };


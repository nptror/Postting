import { tick } from '../../../src/library.js';
import app from '../../../src/api.js';
import { productionEnv } from '../../../server/supabase.js';

let env;
Deno.serve(async request => {
  try {
    env ??= productionEnv(Deno.env.toObject());
    if (request.method==='POST' && new URL(request.url).pathname.endsWith('/api/tick')) {
      const key=request.headers.get('X-Flower-Tick');
      if (!key || !await env.DB.first('SELECT 1 FROM scheduler_config WHERE secret=?',key)) {
        return new Response(null,{status:403});
      }
      await tick(env);
      return new Response(null,{status:204});
    }
    const allowed = new URL(env.APP_URL).origin;
    if (request.headers.get('Origin') !== allowed) return new Response(null, {status:403});
    const response = request.method === 'OPTIONS'
      ? new Response(null, {status:204})
      : await app.fetch(request,env);
    response.headers.set('Access-Control-Allow-Origin',allowed);
    response.headers.set('Access-Control-Allow-Headers','content-type,x-session');
    response.headers.set('Access-Control-Allow-Methods','GET,POST,OPTIONS');
    response.headers.set('Vary','Origin');
    return response;
  } catch {
    return Response.json({error:'Kiểm tra cấu hình Supabase.'},{status:503});
  }
});

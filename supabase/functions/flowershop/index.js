import app from '../../../src/api.js';
import { productionEnv } from '../../../server/supabase.js';

let env;
Deno.serve(async request => {
  try {
    env ??= productionEnv(Deno.env.toObject());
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

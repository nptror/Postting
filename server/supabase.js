import { importTokenKey } from '../src/security.js';
import postgres from 'postgres';
import { createClient } from '@supabase/supabase-js';

export function postgresDB(sql) {
  function execute(statement, args) {
    let index = 0;
    const query = statement.replace(/\?/g, () => '$'+(++index))
      .replace(/\b(FROM|INTO|UPDATE|JOIN) (sessions|images|posts|schedules|scheduler_config|activity|auto_runs|usage_limits)\b/gi, '$1 flowershop.$2');
    return sql.unsafe(query,args);
  }
  return {
    all: (statement,...args) => execute(statement,args),
    first: async (statement,...args) => (await execute(statement,args))[0],
    run: async (statement,...args) => (await execute(statement,args)).count
  };
}

function checked(result) {
  if(result.error) throw new Error('Supabase Storage request failed');
  return result.data;
}

export function productionEnv(vars) {
  for(const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','FLOWERSHOP_DB_URL','FLOWERSHOP_TOKEN_KEY','THREADS_APP_ID','THREADS_APP_SECRET','GROQ_API_KEY']) {
    if (!vars[key]) throw new Error('Missing server configuration');
  }
  const username=new URL(vars.FLOWERSHOP_DB_URL).username.split('.')[0];
  if(username!=='flowershop_runtime') throw Error('Expected flowershop_runtime');
  const sql=postgres(vars.FLOWERSHOP_DB_URL,{ssl:'require',prepare:false,max:1,idle_timeout:20,connect_timeout:8});
  const bucket=createClient(vars.SUPABASE_URL,vars.SUPABASE_SERVICE_ROLE_KEY,{
    auth:{persistSession:false,autoRefreshToken:false}
  }).storage.from('flowershop-images');
  return {
    tokenKey:importTokenKey(vars.FLOWERSHOP_TOKEN_KEY),
    APP_URL:new URL(vars.APP_URL).href,
    GROQ_MODEL:vars.GROQ_MODEL || 'qwen/qwen3.8-27b',
    GROQ_API_KEY_2:vars.GROQ_API_KEY_2, GROQ_API_KEY:vars.GROQ_API_KEY, THREADS_APP_ID:vars.THREADS_APP_ID, THREADS_APP_SECRET:vars.THREADS_APP_SECRET,
    DB:postgresDB(sql),
    IMAGES:{
      async uploadUrl(key) { return checked(await bucket.createSignedUploadUrl(key)).signedUrl; },
      async staged(key) { return checked(await bucket.download(key)); },
      async readUrl(key,seconds) { return checked(await bucket.createSignedUrl(key,seconds)).signedUrl; },
      async put(key,body,contentType) { checked(await bucket.upload(key,body,{contentType})); },
      async delete(key) { checked(await bucket.remove([key])); }
    }
  };
}

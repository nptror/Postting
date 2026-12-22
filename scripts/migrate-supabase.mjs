import { resolveProjectRef } from './supabase-ref.mjs';
import { importTokenKey, seal } from '../src/security.js';
import postgres from 'postgres';
import { readdir,readFile } from 'node:fs/promises';

const uri=process.env.SUPABASE_DB_URL;
if(!uri) throw Error('Missing SUPABASE_DB_URL');
const db=postgres(uri,{ssl:'require',prepare:false,max:1,connect_timeout:10});
try {
  if(!process.env.FLOWERSHOP_TOKEN_KEY) throw Error('Missing FLOWERSHOP_TOKEN_KEY');
  const key=await importTokenKey(process.env.FLOWERSHOP_TOKEN_KEY);
  const dir=new URL('../supabase/migrations/',import.meta.url);
  const files=(await readdir(dir)).filter(f=>f.endsWith('.sql')).sort();
  const endpoint='https://'+resolveProjectRef(process.env)+'.supabase.co/functions/v1/flowershop/api/tick';
  const [role]=await db`SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb
    FROM pg_roles WHERE rolname='flowershop_runtime'`;
  if(!role?.rolcanlogin || role.rolsuper || role.rolbypassrls || role.rolcreaterole || role.rolcreatedb) {
    console.error('Configure the limited flowershop_runtime login before deployment. See README.');
    throw Error('Invalid runtime role');
  }
  await db.begin(async tx=>{
    await tx`SELECT pg_advisory_xact_lock(45100719)`;
    await tx`CREATE SCHEMA IF NOT EXISTS flowershop_migrations`;
    await tx`CREATE TABLE IF NOT EXISTS flowershop_migrations.applied (name text PRIMARY KEY)`;
    for(const name of files) {
      if((await tx`SELECT 1 FROM flowershop_migrations.applied WHERE name=${name}`).length) continue;
      await tx.unsafe(await readFile(new URL(name,dir),'utf8')).simple();
      if(name==='0004_security.sql') {
        const rows=await tx`SELECT id,account,token FROM flowershop.sessions WHERE token IS NOT NULL FOR UPDATE`;
        for(const session of rows) {
          const encrypted=await seal(key,session,session.token);
          await tx`UPDATE flowershop.sessions SET token=${encrypted} WHERE id=${session.id}`;
        }
        await tx`ALTER TABLE flowershop.sessions ADD CONSTRAINT encrypted_token CHECK(token IS NULL OR token LIKE 'v1.%')`;
      }
      await tx`INSERT INTO flowershop_migrations.applied VALUES (${name})`;
      console.log('Applied '+name);
    }
    await tx`INSERT INTO flowershop.scheduler_config(endpoint) VALUES(${endpoint})
      ON CONFLICT(singleton) DO UPDATE SET endpoint=excluded.endpoint`;
    const [cron]=await tx`SELECT active,schedule FROM cron.job WHERE jobname='flowershop-due' AND username=current_user`;
    if(!cron?.active || cron.schedule!=='* * * * *') {
      console.error('Cron flowershop-due is missing, disabled or has an unexpected schedule.');
      throw Error('Invalid Cron setup');
    }
  });
} catch {
  console.error('Migration failed. Verify the database pooler URL, password, schema and bucket permissions.');
  process.exitCode=1;
} finally {await db.end();}


import postgres from 'postgres';
import { readdir,readFile } from 'node:fs/promises';

const uri=process.env.SUPABASE_DB_URL;
if(!uri) throw Error('Missing SUPABASE_DB_URL');
const db=postgres(uri,{ssl:'require',prepare:false,max:1,connect_timeout:10});
try {
  const dir=new URL('../supabase/migrations/',import.meta.url);
  const files=(await readdir(dir)).filter(f=>f.endsWith('.sql')).sort();
  await db.begin(async tx=>{
    await tx`SELECT pg_advisory_xact_lock(45100719)`;
    await tx`CREATE SCHEMA IF NOT EXISTS flowershop_migrations`;
    await tx`CREATE TABLE IF NOT EXISTS flowershop_migrations.applied (name text PRIMARY KEY)`;
    for(const name of files) {
      if((await tx`SELECT 1 FROM flowershop_migrations.applied WHERE name=${name}`).length) continue;
      await tx.unsafe(await readFile(new URL(name,dir),'utf8')).simple();
      await tx`INSERT INTO flowershop_migrations.applied VALUES (${name})`;
      console.log('Applied '+name);
    }
  });
} catch {
  console.error('Migration failed. Verify the database pooler URL, password, schema and bucket permissions.');
  process.exitCode=1;
} finally {await db.end();}


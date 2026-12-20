import { cp, writeFile } from 'node:fs/promises';

const ref = process.env.SUPABASE_PROJECT_REF;
if (!/^[a-z0-9]{20}$/.test(ref || '')) throw Error('Missing or invalid SUPABASE_PROJECT_REF');
await cp('public','dist',{recursive:true});
const base = 'https://' + ref + '.supabase.co/functions/v1/flowershop';
await writeFile('dist/config.js','export const apiBase = ' + JSON.stringify(base) + ';\n');

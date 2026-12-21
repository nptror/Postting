import { cp, writeFile } from 'node:fs/promises';

import { resolveProjectRef } from './supabase-ref.mjs';
const ref = resolveProjectRef(process.env);
await cp('public','dist',{recursive:true});
const base = 'https://' + ref + '.supabase.co/functions/v1/flowershop';
await writeFile('dist/config.js','export const apiBase = ' + JSON.stringify(base) + ';\n');

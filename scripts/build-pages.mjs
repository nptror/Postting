import { cp, readFile, writeFile } from 'node:fs/promises';

import { resolveProjectRef } from './supabase-ref.mjs';
const ref = resolveProjectRef(process.env);
await cp('public','dist',{recursive:true});
const base = 'https://' + ref + '.supabase.co/functions/v1/flowershop';
await writeFile('dist/config.js','export const apiBase = ' + JSON.stringify(base) + ';\n');

const origin=new URL(base).origin;
const html=await readFile('public/index.html','utf8');
await writeFile('dist/index.html',html.replace("connect-src 'self'", "connect-src 'self' "+origin)
  .replace("img-src 'self'", "img-src 'self' "+origin));

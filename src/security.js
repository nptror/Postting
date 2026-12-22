import { now, Problem, run } from './services.js';

const utf8 = new TextEncoder();
const encode = data => btoa(String.fromCharCode(...new Uint8Array(data)));
const decode = value => Uint8Array.from(atob(value), c=>c.charCodeAt(0));
export async function digest(value) {
  return encode(await crypto.subtle.digest('SHA-256',utf8.encode(value)));
}
export function importTokenKey(value) {
  const bytes=decode(value);
  if(bytes.length!==32) throw Error('Invalid FLOWERSHOP_TOKEN_KEY');
  return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
}
function params(iv,session) {
  return {name:'AES-GCM',iv,additionalData:utf8.encode(JSON.stringify([session.id,session.account]))};
}
export async function seal(key,session,token) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt(params(iv,session),await key,utf8.encode(token));
  return ['v1',encode(iv),encode(ciphertext)].join('.');
}
export async function openToken(env,s) {
  if(env.demo) return s.token;
  const [version,iv,data,extra]=s.token.split('.');
  if(version!=='v1'||extra!==undefined) throw Error('Invalid token format');
  return new TextDecoder().decode(await crypto.subtle.decrypt(params(decode(iv),s),await env.tokenKey,decode(data)));
}

// Atomic fixed windows, shared by all sessions of the same account.
export async function limit(env,scope,subject,max,seconds=60) {
  const time=now(), window=Math.floor(time/seconds);
  const changed=await run(env,`INSERT INTO usage_limits(scope,subject,period,hits) VALUES(?,?,?,1)
    ON CONFLICT(scope,subject) DO UPDATE SET period=excluded.period,
    hits=CASE WHEN usage_limits.period=excluded.period THEN usage_limits.hits+1 ELSE 1 END
    WHERE usage_limits.period<>excluded.period OR usage_limits.hits<?`,scope,subject,window,max);
  if(!changed) {
    const retryAfter=seconds-time%seconds;
    const error=new Problem(429,'Đã đạt giới hạn thao tác. Thử lại sau '+retryAfter+' giây.');
    error.retryAfter=retryAfter;
    throw error;
  }
}
export function audit(env,account,event) {
  return run(env,'INSERT INTO activity(account,event,created) VALUES(?,?,?)',account,event,now());
}

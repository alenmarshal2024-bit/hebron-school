// Uses the Web Crypto API only, so the same code runs on Cloudflare Workers and on Node.js 20+.
// Passwords: PBKDF2-SHA256 with a random 16-byte salt. 100,000 iterations is the maximum Cloudflare
// Workers allows for PBKDF2 and keeps each login within the Workers CPU budget.
const enc=new TextEncoder();
export const PBKDF2_ITERATIONS=100000;
const toHex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const fromHex=h=>{if(!/^(?:[0-9a-f]{2})+$/i.test(h))return null;const out=new Uint8Array(h.length/2);for(let i=0;i<out.length;i++)out[i]=parseInt(h.slice(i*2,i*2+2),16);return out;};
const b64url=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const randomBytes=n=>crypto.getRandomValues(new Uint8Array(n));
function equal(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0;}
async function pbkdf2(password,salt,iterations){
  const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations},key,256));
}
export function emailKey(v){return String(v??'').trim().toLowerCase();}
export async function hashPassword(password){
  if(typeof password!=='string'||password.length<10||password.length>200)throw new Error('Password must contain 10–200 characters');
  const salt=randomBytes(16);
  const out=await pbkdf2(password,salt,PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(out)}`;
}
// Accounts created by the earlier Netlify version use scrypt hashes. They are still accepted, and
// login upgrades them to PBKDF2 (see needsRehash) so the heavier scrypt check runs only once per account.
async function verifyLegacyScrypt(password,stored){
  const parts=stored.split('$');if(parts.length!==4||parts[1]!=='16384')return false;
  const expected=fromHex(parts[3]);if(!expected||expected.length!==64)return false;
  const {scrypt}=await import('node:crypto');
  const actual=await new Promise((res,rej)=>scrypt(String(password??''),parts[2],64,{N:16384,r:8,p:1},(e,k)=>e?rej(e):res(new Uint8Array(k))));
  return equal(expected,actual);
}
export function needsRehash(stored){return typeof stored==='string'&&!stored.startsWith(`pbkdf2-sha256$${PBKDF2_ITERATIONS}$`);}
export async function verifyPassword(password,stored){
  if(typeof stored==='string'&&stored.startsWith('scrypt$'))return verifyLegacyScrypt(password,stored);
  if(typeof stored!=='string'||!stored.startsWith('pbkdf2-sha256$'))return false;
  const parts=stored.split('$');if(parts.length!==4)return false;
  const iterations=Number(parts[1]);if(!Number.isInteger(iterations)||iterations<10000||iterations>PBKDF2_ITERATIONS)return false;
  const salt=fromHex(parts[2]),expected=fromHex(parts[3]);if(!salt||!expected||expected.length!==32)return false;
  const actual=await pbkdf2(String(password??''),salt,iterations);
  return equal(expected,actual);
}
export function randomPassword(){return b64url(randomBytes(18));}
export function randomToken(){return b64url(randomBytes(32));}
export async function tokenHash(token){return toHex(await crypto.subtle.digest('SHA-256',enc.encode(String(token))));}
export function cookieForSession(token,age=60*60*24*7){return `hebron_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${age}`;}
export function clearCookie(){return 'hebron_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0';}
export function readCookie(hdr, key='hebron_session'){
  const pair=String(hdr??'').split(';').map(x=>x.trim()).find(x=>x.startsWith(key+'='));
  return pair?pair.slice(key.length+1):null;
}
export const ROLES=new Set(['principal','teacher','accountant','store','office','canteen','sports']);
export function authorized(roles,action){
  const set=new Set(roles||[]);if(set.has('principal'))return true;
  if(action==='student:read')return [...set].some(x=>['teacher','accountant','store','office'].includes(x));
  if(action==='attendance')return set.has('teacher')||set.has('office');
  if(action==='observation')return set.has('teacher');
  if(action==='fees')return set.has('accountant')||set.has('office');
  if(action==='store')return set.has('store');
  if(action==='profile')return set.size>0;
  return false;
}

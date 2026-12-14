// Cloudflare Workers entry point.
// - /api/* runs the school API (server/api.mjs) against Neon Postgres.
// - Everything else is served from the static files in dist/ (staff portal + fictional /preview/ demo).
import { Pool } from '@neondatabase/serverless';
import { handleApi } from '../server/api.mjs';

const SECURITY_HEADERS={
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'X-Frame-Options':'DENY',
  'Permissions-Policy':'geolocation=(), camera=(), microphone=()',
  'Strict-Transport-Security':'max-age=31536000',
};
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...SECURITY_HEADERS}});

export default {
  async fetch(request, env, ctx){
    const url=new URL(request.url);
    if(url.pathname!=='/api'&&!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(request);
    if(!env.DATABASE_URL)return json(503,{error:'School database unavailable; DATABASE_URL is not set on Cloudflare'});
    const headers={};for(const [k,v] of request.headers)headers[k.toLowerCase()]=v;
    const body=['GET','HEAD'].includes(request.method)?'':await request.text();
    // Database connections cannot be shared between Worker requests, so each request gets its own pool.
    const db=new Pool({connectionString:env.DATABASE_URL,max:1,connectionTimeoutMillis:8000});
    db.on?.('error',e=>console.error('Neon pool error',e?.message));
    try{
      const r=await handleApi({method:request.method,path:url.pathname,query:url.search,headers,body,db,env,selfOrigin:url.origin});
      return new Response(r.body,{status:r.statusCode,headers:{...SECURITY_HEADERS,...r.headers}});
    }catch(e){
      console.error('Hebron worker error',e?.message);
      return json(503,{error:'School database unavailable; check Neon and Cloudflare configuration'});
    }finally{
      ctx.waitUntil(db.end().catch(()=>{}));
    }
  }
};

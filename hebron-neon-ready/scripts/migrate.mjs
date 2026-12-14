import fs from 'node:fs/promises';
if(!process.env.DATABASE_URL){console.error('DATABASE_URL is missing. Run Neon init/deploy and load the server-side env vars.');process.exit(2);}
const {Pool}=await import('pg');const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false},max:2});
try{
  // Apply every migration in db/ in order. Each file is written to be safe to run more than once.
  const dir=new URL('../db/',import.meta.url);
  for(const f of (await fs.readdir(dir)).filter(x=>x.endsWith('.sql')).sort()){
    await pool.query(await fs.readFile(new URL(f,dir),'utf8'));console.log('Applied',f);
  }
  console.log('Database schema is up to date. No student records were seeded.');
}finally{await pool.end();}

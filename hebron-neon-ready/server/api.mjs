import { hashPassword,verifyPassword,needsRehash,randomPassword,randomToken,tokenHash,emailKey,readCookie,cookieForSession,clearCookie,ROLES,authorized } from './security.mjs';
import { previewRows,validateStudent } from './csv.mjs';
import { toPaise } from './finance.mjs';
const tz='Asia/Kolkata';const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:tz});
const reply=(status,data,headers={})=>({statusCode:status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers},body:JSON.stringify(data)});
const fail=(status,msg)=>reply(status,{error:msg});
const validUUID=s=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(s||''));
const q=(db,sql,params=[])=>db.query(sql,params);
// A real calendar date in YYYY-MM-DD form (rejects 2026-02-30, 2026-13-01, etc.).
export function isDate(v){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v||'')))return false;const d=new Date(v+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===v;}
function cleanJson(body){if(body?.length>2_000_000)throw Error('Request body too large');return body?JSON.parse(body):{};}
function allowOrigin(headers,env,selfOrigin){const origin=headers.origin||headers.Origin;return !origin||origin===selfOrigin||(!!env.CORS_ORIGIN&&origin===env.CORS_ORIGIN)||origin==='http://localhost:4173';}
async function actor(db,headers){
  const token=readCookie(headers.cookie||headers.Cookie);if(!token)return null;
  const r=await q(db,`SELECT u.id,u.school_id,u.email,u.name,u.roles,u.status,u.must_change_password,u.profile_complete,u.phone,u.qualification,u.years_experience,u.address,u.subjects
      FROM sessions ss JOIN staff_users u ON u.id=ss.staff_id
      WHERE ss.token_hash=$1 AND ss.revoked_at IS NULL AND ss.expires_at>now() AND u.status <> 'disabled'`,[await tokenHash(token)]);
  const u=r.rows[0];if(!u)return null;
  // Legacy principal accounts continue to work only for their original school until
  // the central administrator is explicitly promoted by the operator.
  const admin=await q(db,'SELECT 1 FROM platform_admins WHERE user_id=$1 AND is_active=true',[u.id]);
  u.is_platform_admin=admin.rowCount>0;
  if(u.is_platform_admin){
    const requested=headers['x-school-id']||headers['X-School-Id'];
    if(requested){
      if(!validUUID(requested))return {...u,invalid_school:true};
      const school=await q(db,'SELECT id FROM schools WHERE id=$1 AND is_active=true',[requested]);
      if(!school.rowCount)return {...u,invalid_school:true};
      u.school_id=requested;
    }
    u.roles=[...new Set([...u.roles,'principal'])];
  } else if(headers['x-school-id']||headers['X-School-Id']){
    // Never trust a school override supplied by a school-bound user.
    return {...u,invalid_school:true};
  }
  const sc=(await q(db,'SELECT id,name,logo_path,settings FROM schools WHERE id=$1',[u.school_id])).rows[0];
  if(sc)u.school={id:sc.id,name:sc.name,logo_path:sc.logo_path,accent:sc.settings?.accent||null};
  return u;
}
function actorView(u){return {id:u.id,email:u.email,name:u.name,roles:u.roles,status:u.status,must_change_password:u.must_change_password,profile_complete:u.profile_complete,phone:u.phone,qualification:u.qualification,years_experience:u.years_experience,address:u.address,subjects:u.subjects,school_id:u.school_id,is_platform_admin:!!u.is_platform_admin,school:u.school||null};}
async function audit(db,u,action,entity,entityId=null,details={}){return q(db,'INSERT INTO audit_events(school_id,actor_id,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5,$6)',[u.school_id,u.id,action,entity,entityId,JSON.stringify(details)])}
async function requireClassTeacher(db,u,studentId){
  const r=await q(db,'SELECT s.id FROM students s JOIN classes c ON c.id=s.class_id WHERE s.id=$1 AND s.school_id=$2 AND c.class_teacher_id=$3',[studentId,u.school_id,u.id]);
  return r.rowCount>0;
}
async function teachesClass(db,u,c){
  if(!u.roles.includes('teacher'))return false;
  if(c.class_teacher_id===u.id)return true;
  return (await q(db,'SELECT 1 FROM staff_class_assignments WHERE staff_id=$1 AND class_id=$2',[u.id,c.id])).rowCount>0;
}
// Teachers take attendance for their own classes. The principal and office can view registers but not mark them.
async function canViewClass(db,u,classId){
  if(!validUUID(classId))return null;
  const c=(await q(db,`SELECT c.id,c.name,c.class_teacher_id FROM classes c WHERE c.id=$1 AND c.school_id=$2`,[classId,u.school_id])).rows[0];
  if(!c)return null;
  c.can_mark=await teachesClass(db,u,c);
  if(c.can_mark||u.roles.includes('principal')||u.roles.includes('office'))return c;
  return null;
}
async function canMarkClass(db,u,classId){
  if(!validUUID(classId))return null;
  const c=(await q(db,`SELECT c.id,c.name,c.class_teacher_id FROM classes c WHERE c.id=$1 AND c.school_id=$2`,[classId,u.school_id])).rows[0];
  if(!c||!u.roles.includes('teacher'))return null;
  if(c.class_teacher_id===u.id)return c;
  const a=await q(db,'SELECT 1 FROM staff_class_assignments WHERE staff_id=$1 AND class_id=$2',[u.id,classId]);
  return a.rowCount?c:null;
}
// Students absent on each of the last N days on which their class's attendance was taken.
// Days with no attendance taken (holidays, weekends) are skipped automatically.
async function longAbsentees(db,schoolId,days=3){
  const r=await q(db,`WITH class_days AS (
      SELECT s.class_id,e.on_date,dense_rank() OVER (PARTITION BY s.class_id ORDER BY e.on_date DESC) AS rk
      FROM attendance_entries e JOIN students s ON s.id=e.student_id
      WHERE s.school_id=$1 AND e.on_date<=$3 GROUP BY s.class_id,e.on_date)
    SELECT s.id,s.name,s.admission_number,c.name AS class_name,s.guardian_name,s.guardian_phone,
      MIN(cd.on_date)::text AS since
    FROM students s JOIN classes c ON c.id=s.class_id
    JOIN class_days cd ON cd.class_id=s.class_id AND cd.rk<=$2
    LEFT JOIN attendance_entries e ON e.student_id=s.id AND e.on_date=cd.on_date
    WHERE s.school_id=$1 AND s.status='active'
    GROUP BY s.id,s.name,s.admission_number,c.name,s.guardian_name,s.guardian_phone
    HAVING COUNT(*)=$2 AND COUNT(*) FILTER (WHERE e.status='absent')=$2
    ORDER BY c.name,s.name`,[schoolId,days,today()]);
  return r.rows;
}
// ---------- Parent messages (tap-to-send WhatsApp; the queue is ready for automatic sending later) ----------
const OBS_LABEL={homework:'Homework',uniform:'Uniform',books:'Books',late:'Arrival time',punctuality:'Punctuality',cleanliness:'Cleanliness & hygiene',outcome:'Overall'};
const OUTCOME_LABEL={good:'Good 👍',needs_improvement:'Needs improvement',missing:'Missing',incomplete:'Incomplete',late:'Late'};
export function waNumber(phone){let d=String(phone||'').replace(/\D/g,'');if(d.length===10)d='91'+d;if(d.length===11&&d.startsWith('0'))d='91'+d.slice(1);return d.length>=11&&d.length<=15?d:null;}
const niceDate=d=>new Date(String(d).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
export function composeDaily({guardian,student,className,date,lines,comments,teacher,school}){
  return `Dear ${guardian||'Parent'},\n\nA quick update about ${student} (${className}) for ${niceDate(date)}:\n${lines.map(l=>'• '+l).join('\n')}${comments.length?'\n\nTeacher\'s note: '+comments.join(' '):''}\n\nThank you,\n${teacher}\n${school}`;
}
export function composeAbsence({guardian,student,className,date,school}){
  return `Dear ${guardian||'Parent'},\n\n${student} (${className}) was marked absent today, ${niceDate(date)}. If this is unexpected, please contact the school.\n\nThank you,\n${school}`;
}
export function composeAnnouncement({title,body,eventDate,school}){
  return `Dear Parent,\n\n📢 ${title}${eventDate?'\n📅 '+niceDate(eventDate):''}\n\n${body}\n\nThank you,\n${school}`;
}
async function messageScope(db,u){
  // Parent communication is managed only by the principal.
  if(u.roles.includes('principal'))return {all:true,classIds:[]};
  return null;
  const r=await q(db,`SELECT c.id FROM classes c WHERE c.school_id=$1 AND (c.class_teacher_id=$2 OR EXISTS(SELECT 1 FROM staff_class_assignments a WHERE a.class_id=c.id AND a.staff_id=$2))`,[u.school_id,u.id]);
  return {all:false,classIds:r.rows.map(x=>x.id)};
}
async function upsertDraft(db,m){
  const existing=(await q(db,'SELECT id,status FROM parent_message_queue WHERE dedupe_key=$1',[m.dedupe_key])).rows[0];
  if(existing){
    if(existing.status!=='draft')return 'kept';
    await q(db,'UPDATE parent_message_queue SET rendered_message=$1,recipient_snapshot=$2,guardian_name=$3 WHERE id=$4',[m.text,m.phone,m.guardian,existing.id]);return 'updated';
  }
  await q(db,`INSERT INTO parent_message_queue(student_id,message_type,rendered_message,status,recipient_snapshot,queued_by,school_id,class_id,on_date,guardian_name,dedupe_key,announcement_id)
    VALUES($1,$2,$3,'draft',$4,$5,$6,$7,$8,$9,$10,$11)`,[m.student_id,m.type,m.text,m.phone,m.queued_by,m.school_id,m.class_id,m.date,m.guardian,m.dedupe_key,m.announcement_id||null]);
  return 'created';
}
// Principal can add students to any class; teachers only to classes they teach.
async function studentClassesFor(db,u,conn=null){
  const run=(sql,p)=>conn?conn.query(sql,p):q(db,sql,p);
  if(u.roles.includes('principal'))return (await run('SELECT id,name FROM classes WHERE school_id=$1',[u.school_id])).rows;
  if(!u.roles.includes('teacher'))return null;
  return (await run(`SELECT c.id,c.name FROM classes c WHERE c.school_id=$1 AND (c.class_teacher_id=$2 OR EXISTS(SELECT 1 FROM staff_class_assignments a WHERE a.class_id=c.id AND a.staff_id=$2))`,[u.school_id,u.id])).rows;
}
async function explainClassErrors(db,u,rows){
  if(u.roles.includes('principal'))return rows;
  const all=new Set((await q(db,'SELECT lower(name) AS n FROM classes WHERE school_id=$1',[u.school_id])).rows.map(x=>x.n));
  return rows.map(r=>!r.valid&&/class/i.test(r.error||'')&&all.has(String(r.class||'').trim().toLowerCase())?{...r,error:'Not one of your classes'}:r);
}
async function readStudents(db,u){
  const principal=u.roles.includes('principal');const teacher=u.roles.includes('teacher');
  const query=teacher&&!principal&&!authorized(u.roles,'fees')&&!u.roles.includes('store')&&!u.roles.includes('office')?
   `SELECT s.id,s.name,s.admission_number,c.name AS class_name,s.class_id,s.guardian_name,s.guardian_phone,s.preferred_language,s.whatsapp_consent,s.status
      FROM students s JOIN classes c ON c.id=s.class_id
      WHERE s.school_id=$1 AND s.status='active' AND (c.class_teacher_id=$2 OR EXISTS(SELECT 1 FROM staff_class_assignments a WHERE a.class_id=c.id AND a.staff_id=$2)) ORDER BY c.name,s.name`:
   `SELECT s.id,s.name,s.admission_number,c.name AS class_name,s.class_id,s.guardian_name,s.guardian_phone,s.preferred_language,s.whatsapp_consent,s.status
      FROM students s JOIN classes c ON c.id=s.class_id WHERE s.school_id=$1 ORDER BY (s.status<>'active'),c.name,s.name`;
  const params=query.includes('c.class_teacher_id=$2')?[u.school_id,u.id]:[u.school_id];
  const r=await q(db,query,params);
  // Teachers and store staff should not receive guardian phone numbers unless explicitly authorized.
  return r.rows.map(s=>u.roles.includes('principal')||u.roles.includes('office')||u.roles.includes('accountant')?s:{...s,guardian_phone:null});
}
export async function handleApi({method,path,query='',headers={},body='',db,env=globalThis.process?.env??{},selfOrigin=null}){
  try {
    method=method.toUpperCase();if(path.includes('?')){query=query||path.slice(path.indexOf('?')+1);path=path.slice(0,path.indexOf('?'));}query=String(query||'').replace(/^\?/,'');path=path.replace(/^\/\.netlify\/functions\/api(?=\/|$)/,'/api').replace(/^\/api\/?/,'/').replace(/\/$/,'')||'/';
    const write=!['GET','HEAD','OPTIONS'].includes(method);
    if(write&&!allowOrigin(headers,env,selfOrigin))return fail(403,'Invalid request origin');
    const input=write?cleanJson(body):{};
    if(method==='GET'&&path==='/health'){
      const r=await q(db,'SELECT CURRENT_TIMESTAMP AS checked_at');return reply(200,{ok:true,postgres:true,checked_at:r.rows[0].checked_at});
    }
    if(method==='GET'&&path==='/setup'){
      const n=(await q(db,'SELECT COUNT(*)::int AS n FROM staff_users')).rows[0].n;
      return reply(200,{setup_needed:n===0,setup_enabled:String(env.SETUP_TOKEN||'').length>=16});
    }
    if(method==='POST'&&path==='/setup'){
      // One-time creation of the first principal from the browser. Requires the SETUP_TOKEN secret
      // set in Cloudflare and only works while no staff account exists yet.
      const secret=String(env.SETUP_TOKEN||'');const given=String(input.setup_token||'');
      if(secret.length<16)return fail(403,'Setup is switched off. Add a SETUP_TOKEN secret in Cloudflare first.');
      if(await tokenHash(given)!==await tokenHash(secret))return fail(403,'Setup code is incorrect');
      const email=emailKey(input.email),name=String(input.name||'').trim();
      if(!/^\S+@\S+\.\S+$/.test(email)||name.length<2||name.length>140)return fail(422,'Enter a valid name and email');
      const hash=await hashPassword(String(input.password||''));
      const conn=await db.connect();
      try{
        await conn.query('BEGIN');
        await conn.query('LOCK TABLE staff_users IN EXCLUSIVE MODE');
        if((await conn.query('SELECT 1 FROM staff_users LIMIT 1')).rowCount){await conn.query('ROLLBACK');return fail(409,'Setup has already been completed');}
        let school=(await conn.query('SELECT id FROM schools WHERE name=$1 LIMIT 1',['Hebron School'])).rows[0];
        if(!school)school=(await conn.query('INSERT INTO schools(name) VALUES($1) RETURNING id',['Hebron School'])).rows[0];
        let year=(await conn.query('SELECT id FROM academic_years WHERE school_id=$1 AND label=$2',[school.id,'2026-27'])).rows[0];
        if(!year)year=(await conn.query('INSERT INTO academic_years(school_id,label,active) VALUES($1,$2,true) RETURNING id',[school.id,'2026-27'])).rows[0];
        for(const c of ['LKG','UKG',...Array.from({length:10},(_,i)=>'Class '+(i+1))])
          await conn.query('INSERT INTO classes(school_id,academic_year_id,name) VALUES($1,$2,$3) ON CONFLICT (school_id,academic_year_id,name) DO NOTHING',[school.id,year.id,c]);
        await conn.query(`INSERT INTO staff_users(school_id,email,name,password_hash,roles,status,must_change_password,profile_complete)
          VALUES($1,$2,$3,$4,ARRAY['principal']::text[],'active',false,true)`,[school.id,email,name,hash]);
        await conn.query('COMMIT');
      }catch(err){await conn.query('ROLLBACK').catch(()=>{});throw err}finally{conn.release()}
      return reply(201,{ok:true});
    }
    if(method==='POST'&&path==='/login'){
      const email=emailKey(input.email);const password=String(input.password||'');
      if(email.length>250||password.length>300)return fail(400,'Invalid credentials');
      const res=await q(db,"SELECT id,school_id,email,name,password_hash,roles,status,must_change_password,profile_complete FROM staff_users WHERE email=$1 AND status <> 'disabled' LIMIT 1",[email]);
      const u=res.rows[0];
      if(!u||!await verifyPassword(password,u.password_hash))return fail(401,'Incorrect email or password');
      if(needsRehash(u.password_hash))await q(db,'UPDATE staff_users SET password_hash=$1,updated_at=now() WHERE id=$2',[await hashPassword(password),u.id]);
      const admin=await q(db,'SELECT 1 FROM platform_admins WHERE user_id=$1 AND is_active=true',[u.id]);
      u.is_platform_admin=admin.rowCount>0;
      if(u.is_platform_admin)u.roles=[...new Set([...u.roles,'principal'])];
      const sc=(await q(db,'SELECT id,name,logo_path,settings FROM schools WHERE id=$1',[u.school_id])).rows[0];
      if(sc)u.school={id:sc.id,name:sc.name,logo_path:sc.logo_path,accent:sc.settings?.accent||null};
      const token=randomToken();
      await q(db,"INSERT INTO sessions(staff_id,token_hash,expires_at) VALUES($1,$2,now()+interval '7 days')",[u.id,await tokenHash(token)]);
      return reply(200,{user:actorView(u)}, {'Set-Cookie':cookieForSession(token)});
    }
    const user=await actor(db,headers);
    if(!user)return fail(401,'Please sign in');
    if(user.invalid_school)return fail(403,'School selection is not permitted');
    if(method==='GET'&&path==='/schools'){
      if(!user.is_platform_admin)return fail(403,'Central administrator only');
      const schools=await q(db,"SELECT id,name,timezone,logo_path,settings->>'accent' AS accent FROM schools WHERE is_active=true ORDER BY name");
      return reply(200,{schools:schools.rows,selected_school_id:user.school_id});
    }
    if(method==='GET'&&path==='/me')return reply(200,{user:actorView(user)});
    if(method==='POST'&&path==='/logout'){
      const token=readCookie(headers.cookie||headers.Cookie);
      if(token)await q(db,'UPDATE sessions SET revoked_at=now() WHERE token_hash=$1',[await tokenHash(token)]);
      return reply(200,{ok:true},{'Set-Cookie':clearCookie()});
    }
    if(method==='POST'&&path==='/change-password'){
      if(!await verifyPassword(input.current_password,(await q(db,'SELECT password_hash FROM staff_users WHERE id=$1',[user.id])).rows[0].password_hash))return fail(403,'Current password incorrect');
      const hash=await hashPassword(String(input.new_password||''));
      await q(db,'UPDATE staff_users SET password_hash=$1,must_change_password=false,status=$3,updated_at=now() WHERE id=$2',[hash,user.id,'active']);
      await q(db,'UPDATE sessions SET revoked_at=now() WHERE staff_id=$1 AND token_hash<>$2',[user.id,await tokenHash(readCookie(headers.cookie||headers.Cookie))]);
      await audit(db,user,'password_changed','staff',user.id);
      return reply(200,{ok:true});
    }
    if(method==='POST'&&path==='/profile'){
      const name=String(input.name||user.name).trim();const phone=String(input.phone||'').trim();
      const qualification=String(input.qualification||'').trim();const address=String(input.address||'').trim();
      const exp=Number(input.years_experience||0);const subjects=String(input.subjects||'').trim();
      if(name.length<2||name.length>140||phone.length>25||qualification.length>180||address.length>400||subjects.length>250||!Number.isInteger(exp)||exp<0||exp>60)return fail(422,'Invalid staff profile fields');
      await q(db,'UPDATE staff_users SET name=$1,phone=$2,qualification=$3,address=$4,years_experience=$5,subjects=$6,profile_complete=true,updated_at=now() WHERE id=$7',[name,phone,qualification,address,exp,subjects,user.id]);
      await audit(db,user,'profile_updated','staff',user.id);
      return reply(200,{ok:true});
    }
    if(user.must_change_password)return fail(428,'Change the temporary password before continuing');
    if(user.roles.includes('teacher')&&!user.profile_complete)return fail(428,'Complete your teacher profile');
    if(method==='GET'&&path==='/classes'){
      const classes=await q(db,`SELECT c.id,c.name,c.class_teacher_id,u.name AS class_teacher FROM classes c LEFT JOIN staff_users u ON u.id=c.class_teacher_id
        WHERE c.school_id=$1 AND ($2::boolean OR c.class_teacher_id=$3 OR EXISTS(SELECT 1 FROM staff_class_assignments a WHERE a.staff_id=$3 AND a.class_id=c.id)) ORDER BY COALESCE(substring(c.name from '[0-9]+')::int,-1),c.name`,[user.school_id,user.roles.some(r=>['principal','accountant','office','store'].includes(r)),user.id]);
      return reply(200,{classes:classes.rows});
    }
    if(method==='GET'&&path==='/students'){
      if(!authorized(user.roles,'student:read'))return fail(403,'Student directory access denied');
      return reply(200,{students:await readStudents(db,user)});
    }
    if(method==='POST'&&path==='/students'){
      const allowed=await studentClassesFor(db,user);if(!allowed)return fail(403,'Only teachers and the principal can add students');
      const v=validateStudent(input);if(v.error)return fail(422,v.error);const s=v.value;
      const cls=allowed.find(c=>c.name.toLowerCase()===s.class.toLowerCase());if(!cls)return fail(422,user.roles.includes('principal')?'Class not found':'You can only add students to your own classes');
      try{
        const r=await q(db,`INSERT INTO students(school_id,class_id,admission_number,name,guardian_name,guardian_phone,preferred_language)
           VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,admission_number,name`,[user.school_id,cls.id,s.admission_number,s.name,s.guardian_name,s.guardian_phone,s.preferred_language]);
        await audit(db,user,'student_created','student',r.rows[0].id);
        return reply(201,{student:r.rows[0]});
      }catch(err){if(err.code==='23505')return fail(409,'Duplicate admission number');throw err;}
    }
    if(method==='POST'&&path==='/students/import/preview'){
      const classes=await studentClassesFor(db,user);if(!classes)return fail(403,'Only teachers and the principal can import students');
      if(!Array.isArray(input.rows)||input.rows.length>1000)return fail(422,'Send no more than 1000 rows');
      const existing=new Set((await q(db,'SELECT admission_number FROM students WHERE school_id=$1',[user.school_id])).rows.map(x=>x.admission_number));
      const rows=await explainClassErrors(db,user,previewRows(input.rows,classes,existing));
      return reply(200,{rows,valid:rows.filter(x=>x.valid).length,invalid:rows.filter(x=>!x.valid).length});
    }
    if(method==='POST'&&path==='/students/import'){
      if(!await studentClassesFor(db,user))return fail(403,'Only teachers and the principal can import students');
      if(!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>1000)return fail(422,'Provide 1–1000 student rows');
      // Validation and writing happen inside one database transaction; no partial import due to server errors.
      const conn=await db.connect();let result;
      try{
        await conn.query('BEGIN');
        const classes=await studentClassesFor(db,user,conn);
        const existing=new Set((await conn.query('SELECT admission_number FROM students WHERE school_id=$1 FOR UPDATE',[user.school_id])).rows.map(x=>x.admission_number));
        const preview=await explainClassErrors(db,user,previewRows(input.rows,classes,existing));let accepted=0;
        for(const x of preview.filter(x=>x.valid)){
          try {
            await conn.query('SAVEPOINT student_row');
            const v=validateStudent(x).value;
            await conn.query(`INSERT INTO students(school_id,class_id,admission_number,name,guardian_name,guardian_phone,preferred_language)
                VALUES($1,$2,$3,$4,$5,$6,$7)`,[user.school_id,x.class_id,v.admission_number,v.name,v.guardian_name,v.guardian_phone,v.preferred_language]);
            await conn.query('RELEASE SAVEPOINT student_row');accepted++;
          }catch(e){await conn.query('ROLLBACK TO SAVEPOINT student_row');x.valid=false;x.error=e.code==='23505'?'Duplicate admission number': 'Database constraint failed';}
        }
        const errors=preview.filter(x=>!x.valid).map(x=>({row:x.row_number,admission_number:x.admission_number,reason:x.error}));
        await conn.query('INSERT INTO student_imports(school_id,created_by,total_rows,accepted_rows,rejected_rows,report) VALUES($1,$2,$3,$4,$5,$6)',[user.school_id,user.id,preview.length,accepted,errors.length,JSON.stringify(errors)]);
        await conn.query('INSERT INTO audit_events(school_id,actor_id,entity_type,action,details) VALUES($1,$2,$3,$4,$5)',[user.school_id,user.id,'student_import','students_imported',JSON.stringify({accepted,rejected:errors.length})]);
        await conn.query('COMMIT');result={accepted,rejected:errors.length,errors};
      }catch(err){await conn.query('ROLLBACK');throw err}finally{conn.release()}
      return reply(200,result);
    }
    if(method==='GET'&&path==='/staff'){
      if(!user.roles.includes('principal'))return fail(403,'Only principal may manage staff');
      const r=await q(db,`SELECT u.id,u.email,u.name,u.roles,u.status,u.profile_complete,u.must_change_password,
          COALESCE((SELECT array_agg(a.class_id) FROM staff_class_assignments a WHERE a.staff_id=u.id),'{}') AS class_ids,
          (SELECT c.id FROM classes c WHERE c.class_teacher_id=u.id AND c.school_id=u.school_id LIMIT 1) AS class_teacher_of
        FROM staff_users u WHERE u.school_id=$1 ORDER BY u.name`,[user.school_id]);
      return reply(200,{staff:r.rows});
    }
    if(method==='POST'&&path==='/staff/invite'){
      if(!user.roles.includes('principal'))return fail(403,'Only principal may invite staff');
      const email=emailKey(input.email),name=String(input.name||'').trim();const roles=Array.isArray(input.roles)?input.roles:[];
      const classIds=Array.isArray(input.class_ids)?input.class_ids:[];
      if(!/^\S+@\S+\.\S+$/.test(email)||name.length<2||!roles.length||!roles.every(r=>ROLES.has(r))||classIds.length>30||!classIds.every(validUUID))return fail(422,'Invalid staff invitation');
      if(roles.includes('principal'))return fail(422,'Principal invitations require a separate secure approval flow');
      const pwd=randomPassword(),hash=await hashPassword(pwd);const conn=await db.connect();
      try{
        await conn.query('BEGIN');
        const r=await conn.query(`INSERT INTO staff_users(school_id,email,name,password_hash,roles,status,profile_complete,must_change_password)
            VALUES($1,$2,$3,$4,$5,'invited',$6,true) RETURNING id,email,name,roles`,[user.school_id,email,name,hash,roles,!roles.includes('teacher')]);
        const u=r.rows[0];
        for(const c of classIds){
          const check=(await conn.query('SELECT id FROM classes WHERE id=$1 AND school_id=$2',[c,user.school_id])).rows[0];if(!check){await conn.query('ROLLBACK');return fail(422,'One of the selected classes does not belong to this school');}
          await conn.query('INSERT INTO staff_class_assignments(staff_id,class_id) VALUES($1,$2)',[u.id,c]);
          if(input.class_teacher_id===c)await conn.query('UPDATE classes SET class_teacher_id=$1 WHERE id=$2 AND school_id=$3',[u.id,c,user.school_id]);
        }
        await conn.query('INSERT INTO audit_events(school_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,$3,$4,$5)',[user.school_id,user.id,'staff',u.id,'staff_invited']);
        await conn.query('COMMIT');return reply(201,{staff:u,temporary_password:pwd,delivery:'manual'});
      }catch(err){await conn.query('ROLLBACK');if(err.code==='23505')return fail(409,'Email is already registered');throw err}finally{conn.release()}
    }
    if(method==='PATCH'&&/^\/staff\/[0-9a-f-]+$/.test(path)){
      if(!user.roles.includes('principal'))return fail(403,'Only principal may change access');
      const id=path.split('/').pop();if(!validUUID(id)||id===user.id)return fail(422,'Cannot disable your own account');
      if(input.status===undefined&&Array.isArray(input.roles)){
        const roles=input.roles,classIds=Array.isArray(input.class_ids)?[...new Set(input.class_ids)]:[];let ct=input.class_teacher_id||null;
        if(!roles.length||!roles.every(r=>ROLES.has(r))||roles.includes('principal')||classIds.length>30||!classIds.every(validUUID)||(ct&&!validUUID(ct)))return fail(422,'Invalid roles or classes');
        if(ct&&!classIds.includes(ct))classIds.push(ct);
        const conn=await db.connect();
        try{
          await conn.query('BEGIN');
          const t=(await conn.query("UPDATE staff_users SET roles=$1,updated_at=now() WHERE id=$2 AND school_id=$3 AND NOT ('principal'=ANY(roles)) RETURNING id",[roles,id,user.school_id])).rows[0];
          if(!t){await conn.query('ROLLBACK');return fail(404,'Staff not found or protected');}
          const ok=(await conn.query('SELECT count(*)::int AS n FROM classes WHERE id=ANY($1::uuid[]) AND school_id=$2',[classIds,user.school_id])).rows[0].n;
          if(ok!==classIds.length){await conn.query('ROLLBACK');return fail(422,'One of the selected classes does not belong to this school');}
          await conn.query('DELETE FROM staff_class_assignments WHERE staff_id=$1',[id]);
          for(const c of classIds)await conn.query('INSERT INTO staff_class_assignments(staff_id,class_id) VALUES($1,$2)',[id,c]);
          await conn.query('UPDATE classes SET class_teacher_id=NULL WHERE class_teacher_id=$1 AND school_id=$2',[id,user.school_id]);
          if(ct&&roles.includes('teacher'))await conn.query('UPDATE classes SET class_teacher_id=$1 WHERE id=$2 AND school_id=$3',[id,ct,user.school_id]);
          await conn.query('INSERT INTO audit_events(school_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,$3,$4,$5)',[user.school_id,user.id,'staff',id,'staff_access_changed']);
          await conn.query('COMMIT');
        }catch(err){await conn.query('ROLLBACK').catch(()=>{});throw err}finally{conn.release()}
        return reply(200,{ok:true});
      }
      if(input.status!=='disabled')return fail(422,'Only account deactivation is supported here');
      const r=await q(db,"UPDATE staff_users SET status='disabled',updated_at=now() WHERE id=$1 AND school_id=$2 AND NOT ('principal'=ANY(roles)) RETURNING id",[id,user.school_id]);
      if(!r.rowCount)return fail(404,'Staff not found or protected');
      await q(db,'UPDATE sessions SET revoked_at=now() WHERE staff_id=$1',[id]);
      await q(db,'UPDATE classes SET class_teacher_id=NULL WHERE class_teacher_id=$1 AND school_id=$2',[id,user.school_id]);
      await audit(db,user,'staff_disabled','staff',id);
      return reply(200,{ok:true});
    }
    if(method==='GET'&&path==='/fees/summary'){
      if(!authorized(user.roles,'fees'))return fail(403,'Financial access denied');
      const r=await q(db,`SELECT
        COALESCE((SELECT SUM(fc.amount_paise) FROM fee_charges fc JOIN students s ON s.id=fc.student_id WHERE s.school_id=$1),0)::text AS charges,
        COALESCE((SELECT SUM(fd.amount_paise) FROM fee_discounts fd JOIN students s ON s.id=fd.student_id WHERE s.school_id=$1),0)::text AS discounts,
        COALESCE((SELECT SUM(fp.amount_paise) FROM fee_payments fp JOIN students s ON s.id=fp.student_id WHERE s.school_id=$1 AND fp.status='posted'),0)::text AS collected,
        COALESCE((SELECT SUM(fp.amount_paise) FROM fee_payments fp JOIN students s ON s.id=fp.student_id WHERE s.school_id=$1 AND fp.status='posted' AND fp.paid_on=$2),0)::text AS collected_today`,[user.school_id,today()]);
      return reply(200,{summary:r.rows[0]});
    }
    if(method==='GET'&&/^\/fees\/students\/[0-9a-f-]+$/.test(path)){
      if(!authorized(user.roles,'fees'))return fail(403,'Financial access denied');
      const id=path.split('/').pop();if(!validUUID(id))return fail(422,'Invalid student');
      const student=(await q(db,'SELECT id,name,admission_number FROM students WHERE id=$1 AND school_id=$2',[id,user.school_id])).rows[0];if(!student)return fail(404,'Student not found');
      const charges=(await q(db,'SELECT id,category,amount_paise,due_on FROM fee_charges WHERE student_id=$1 ORDER BY due_on',[id])).rows;
      const discounts=(await q(db,'SELECT id,reason,amount_paise FROM fee_discounts WHERE student_id=$1',[id])).rows;
      const payments=(await q(db,'SELECT id,amount_paise,paid_on,payment_method,reference,status FROM fee_payments WHERE student_id=$1 ORDER BY paid_on DESC',[id])).rows;
      return reply(200,{student,charges,discounts,payments});
    }
    if(method==='PATCH'&&/^\/students\/[0-9a-f-]+$/.test(path)){
      // Fix a student's details, move them to another class, or mark them as left (records are kept).
      const id=path.split('/').pop();if(!validUUID(id))return fail(422,'Invalid student');
      const principal=user.roles.includes('principal');
      const cur=(await q(db,`SELECT s.*,c.name AS class_name,c.class_teacher_id FROM students s JOIN classes c ON c.id=s.class_id WHERE s.id=$1 AND s.school_id=$2`,[id,user.school_id])).rows[0];
      if(!cur)return fail(404,'Student not found');
      const allowed=await studentClassesFor(db,user);if(!allowed)return fail(403,'Only teachers and the principal can change students');
      if(!principal&&!allowed.some(c=>c.id===cur.class_id))return fail(403,'You can only change students in your own classes');
      if(input.status!==undefined){
        if(!['active','left'].includes(input.status))return fail(422,'Status must be active or left');
        await q(db,'UPDATE students SET status=$1,updated_at=now() WHERE id=$2 AND school_id=$3',[input.status,id,user.school_id]);
        await audit(db,user,input.status==='left'?'student_marked_left':'student_restored','student',id);
        return reply(200,{ok:true});
      }
      // Teachers never receive parent phone numbers, so they cannot change them either.
      const merged={name:cur.name,admission_number:cur.admission_number,class:cur.class_name,guardian_name:cur.guardian_name||'',guardian_phone:cur.guardian_phone||'',preferred_language:cur.preferred_language,...input};
      if(!principal)merged.guardian_phone=cur.guardian_phone||'';
      const v=validateStudent(merged);if(v.error)return fail(422,v.error);const st=v.value;
      const cls=allowed.find(c=>c.name.toLowerCase()===st.class.toLowerCase());if(!cls)return fail(422,principal?'Class not found':'You can only move students between your own classes');
      try{
        await q(db,`UPDATE students SET name=$1,admission_number=$2,class_id=$3,guardian_name=NULLIF($4,''),guardian_phone=NULLIF($5,''),preferred_language=$6,updated_at=now() WHERE id=$7 AND school_id=$8`,
          [st.name,st.admission_number,cls.id,st.guardian_name,st.guardian_phone,st.preferred_language,id,user.school_id]);
      }catch(e){if(e.code==='23505')return fail(409,'Another student already has this admission number');throw e}
      await audit(db,user,'student_updated','student',id,{class_changed:cls.id!==cur.class_id});
      return reply(200,{ok:true});
    }
    if(method==='POST'&&path==='/fees/charge/class'){
      // One fee for every current student in a class. Students already charged the same fee (same name and due date) are skipped,
      // so pressing the button twice never double-charges anyone.
      if(!authorized(user.roles,'fees'))return fail(403,'Financial access denied');
      const classId=String(input.class_id||'');const amt=toPaise(input.amount_rupees);const cat=String(input.category||'').trim().slice(0,80);
      if(!validUUID(classId)||!cat)return fail(422,'Choose a class and a fee name');
      if(input.due_on&&!isDate(input.due_on))return fail(422,'Invalid due date');
      const cls=(await q(db,'SELECT id,name FROM classes WHERE id=$1 AND school_id=$2',[classId,user.school_id])).rows[0];if(!cls)return fail(404,'Class not found');
      const due=input.due_on||null;
      const r=await q(db,`INSERT INTO fee_charges(student_id,category,amount_paise,due_on,created_by)
        SELECT s.id,$3,$4,$5::date,$6 FROM students s
        WHERE s.class_id=$1 AND s.school_id=$2 AND s.status='active'
          AND NOT EXISTS(SELECT 1 FROM fee_charges f WHERE f.student_id=s.id AND lower(f.category)=lower($3) AND f.due_on IS NOT DISTINCT FROM $5::date)
        RETURNING id`,[cls.id,user.school_id,cat,amt,due,user.id]);
      const total=(await q(db,"SELECT count(*)::int AS n FROM students WHERE class_id=$1 AND school_id=$2 AND status='active'",[cls.id,user.school_id])).rows[0].n;
      await audit(db,user,'class_fee_charged','class',cls.id,{category:cat,amount_paise:amt,charged:r.rowCount});
      return reply(201,{charged:r.rowCount,skipped:total-r.rowCount,class:cls.name});
    }
    if(method==='POST'&&path==='/fees/charge'){
      if(!authorized(user.roles,'fees'))return fail(403,'Financial access denied');
      const id=String(input.student_id||'');const amt=toPaise(input.amount_rupees);const cat=String(input.category||'').trim().slice(0,80);
      if(!validUUID(id)||!cat)return fail(422,'Invalid fee charge');
      if(input.due_on&&!isDate(input.due_on))return fail(422,'Invalid due date');
      const exists=(await q(db,'SELECT 1 FROM students WHERE id=$1 AND school_id=$2',[id,user.school_id])).rowCount;
      if(!exists)return fail(404,'Student not found');
      const r=await q(db,'INSERT INTO fee_charges(student_id,category,amount_paise,due_on,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id',[id,cat,amt,input.due_on||null,user.id]);
      await audit(db,user,'fee_charge_created','fee_charge',r.rows[0].id,{student_id:id,amount_paise:amt});
      return reply(201,{ok:true});
    }
    if(method==='POST'&&path==='/fees/payment'){
      if(!authorized(user.roles,'fees'))return fail(403,'Financial access denied');
      const studentId=String(input.student_id||'');const amount=toPaise(input.amount_rupees);
      const methodName=String(input.payment_method||'');const date=String(input.paid_on||today());const key=String(input.idempotency_key||'');
      if(!validUUID(studentId)||!['Cash','UPI','Bank transfer','Cheque','Other'].includes(methodName)||!isDate(date)||key.length<16||key.length>90)return fail(422,'Invalid payment fields');
      const conn=await db.connect();
      try{
        await conn.query('BEGIN');
        const student=(await conn.query('SELECT id FROM students WHERE id=$1 AND school_id=$2 FOR UPDATE',[studentId,user.school_id])).rows[0];
        if(!student){await conn.query('ROLLBACK');return fail(404,'Student not found')}
        const existing=(await conn.query('SELECT id,student_id,amount_paise FROM fee_payments WHERE idempotency_key=$1',[key])).rows[0];
        if(existing){await conn.query('COMMIT');return existing.student_id===studentId && Number(existing.amount_paise)===amount?reply(200,{ok:true,duplicate:true,id:existing.id}):fail(409,'Payment key was already used');}
        const inserted=await conn.query(`INSERT INTO fee_payments(student_id,amount_paise,payment_method,paid_on,reference,note,recorded_by,idempotency_key)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[studentId,amount,methodName,date,String(input.reference||'').slice(0,100),String(input.note||'').slice(0,500),user.id,key]);
        await conn.query('INSERT INTO audit_events(school_id,actor_id,entity_type,entity_id,action,details) VALUES($1,$2,$3,$4,$5,$6)',[user.school_id,user.id,'payment',inserted.rows[0].id,'fee_payment_recorded',JSON.stringify({amount_paise:amount,student_id:studentId})]);
        await conn.query('COMMIT');return reply(201,{ok:true,id:inserted.rows[0].id});
      }catch(e){await conn.query('ROLLBACK');if(e.code==='23505')return fail(409,'Duplicate payment key');throw e}finally{conn.release()}
    }
    if(method==='GET'&&path==='/attendance'){
      const params=new URLSearchParams(query||'');const classId=params.get('class_id');const date=params.get('date')||today();
      if(!isDate(date))return fail(422,'Invalid date');
      const cls=await canViewClass(db,user,classId);if(!cls)return fail(403,'You cannot view attendance for this class');
      const r=await q(db,`SELECT s.id,s.name,s.admission_number,e.status,e.updated_at,m.name AS marked_by
        FROM students s LEFT JOIN attendance_entries e ON e.student_id=s.id AND e.on_date=$3
        LEFT JOIN staff_users m ON m.id=e.marked_by
        WHERE s.class_id=$1 AND s.school_id=$2 AND s.status='active' ORDER BY s.name`,[cls.id,user.school_id,date]);
      return reply(200,{class:{id:cls.id,name:cls.name},date,today:today(),can_mark:!!cls.can_mark,students:r.rows});
    }
    if(method==='POST'&&path==='/attendance'){
      const date=String(input.date||today());
      if(!isDate(date))return fail(422,'Invalid date');
      if(date>today())return fail(422,'Attendance cannot be marked for a future date');
      const cls=await canMarkClass(db,user,input.class_id);if(!cls)return fail(403,'Only the class\'s teacher can take attendance');
      const entries=Array.isArray(input.entries)?input.entries:[];
      if(!entries.length||entries.length>200)return fail(422,'Send 1–200 attendance entries');
      if(!entries.every(x=>validUUID(x?.student_id)&&['present','absent','late','half'].includes(x?.status)))return fail(422,'Invalid attendance entry');
      const ids=[...new Set(entries.map(x=>x.student_id))];
      const ok=(await q(db,"SELECT id FROM students WHERE id = ANY($1::uuid[]) AND class_id=$2 AND school_id=$3 AND status='active'",[ids,cls.id,user.school_id])).rows.length;
      if(ok!==ids.length)return fail(422,'Some students are not in this class');
      const conn=await db.connect();
      try{
        await conn.query('BEGIN');
        for(const x of entries){
          await conn.query(`INSERT INTO attendance_entries(student_id,on_date,status,marked_by,updated_at) VALUES($1,$2,$3,$4,now())
            ON CONFLICT (student_id,on_date) DO UPDATE SET status=EXCLUDED.status,marked_by=EXCLUDED.marked_by,updated_at=now()`,[x.student_id,date,x.status,user.id]);
        }
        const counts=entries.reduce((m,x)=>(m[x.status]=(m[x.status]||0)+1,m),{});
        await conn.query('INSERT INTO audit_events(school_id,actor_id,entity_type,entity_id,action,details) VALUES($1,$2,$3,$4,$5,$6)',[user.school_id,user.id,'class',cls.id,'attendance_saved',JSON.stringify({date,...counts})]);
        await conn.query('COMMIT');
      }catch(e){await conn.query('ROLLBACK').catch(()=>{});throw e}finally{conn.release()}
      return reply(200,{ok:true,saved:entries.length});
    }
    if(method==='GET'&&path==='/attendance/absentees'){
      if(!user.roles.includes('principal')&&!user.roles.includes('office'))return fail(403,'Principal or office access required');
      const params=new URLSearchParams(query||'');const date=params.get('date')||today();
      if(!isDate(date))return fail(422,'Invalid date');
      const r=await q(db,`SELECT s.id,s.name,s.admission_number,c.name AS class_name,s.guardian_name,s.guardian_phone,s.whatsapp_consent,e.status
        FROM attendance_entries e JOIN students s ON s.id=e.student_id JOIN classes c ON c.id=s.class_id
        WHERE s.school_id=$1 AND e.on_date=$2 AND e.status='absent' ORDER BY c.name,s.name`,[user.school_id,date]);
      return reply(200,{date,absent:r.rows,long_absent:await longAbsentees(db,user.school_id)});
    }
    if(method==='GET'&&path==='/messages'){
      const scope=await messageScope(db,user);if(!scope)return fail(403,'Parent messages are managed by the principal');
      const params=new URLSearchParams(query||'');const status=['draft','sent','skipped'].includes(params.get('status'))?params.get('status'):'draft';
      const r=await q(db,`SELECT m.id,m.message_type,m.rendered_message,m.status,m.recipient_snapshot AS phone,m.guardian_name,m.on_date::text AS on_date,m.created_at,m.sent_at,
          s.name AS student_name,c.name AS class_name,su.name AS sent_by_name
        FROM parent_message_queue m JOIN students s ON s.id=m.student_id LEFT JOIN classes c ON c.id=m.class_id LEFT JOIN staff_users su ON su.id=m.sent_by
        WHERE m.school_id=$1 AND m.status=$2 AND ($3::boolean OR m.class_id = ANY($4::uuid[]))
        ORDER BY ${status==='draft'?'m.message_type,c.name,s.name':'COALESCE(m.sent_at,m.created_at) DESC'} LIMIT 300`,[user.school_id,status,scope.all,scope.classIds]);
      return reply(200,{messages:r.rows.map(m=>({...m,wa:waNumber(m.phone)}))});
    }
    if(method==='POST'&&path==='/messages/prepare'){
      const scope=await messageScope(db,user);if(!scope)return fail(403,'Parent messages are managed by the principal');
      const kind=input.kind,date=String(input.date||today());
      if(!['daily','absence'].includes(kind))return fail(422,'Unknown message kind');
      if(!isDate(date)||date>today())return fail(422,'Invalid date');
      const school=(await q(db,'SELECT name FROM schools WHERE id=$1',[user.school_id])).rows[0]?.name||'School';
      const counts={created:0,updated:0,kept:0,no_phone:0};
      if(kind==='absence'){
        const r=await q(db,`SELECT s.id,s.name,s.guardian_name,s.guardian_phone,s.class_id,c.name AS class_name
          FROM attendance_entries e JOIN students s ON s.id=e.student_id JOIN classes c ON c.id=s.class_id
          WHERE s.school_id=$1 AND e.on_date=$2 AND e.status='absent' AND ($3::boolean OR s.class_id = ANY($4::uuid[]))`,[user.school_id,date,scope.all,scope.classIds]);
        for(const st of r.rows){
          if(!waNumber(st.guardian_phone)){counts.no_phone++;continue}
          counts[await upsertDraft(db,{type:'absence',text:composeAbsence({guardian:st.guardian_name,student:st.name,className:st.class_name,date,school}),phone:st.guardian_phone,guardian:st.guardian_name,student_id:st.id,class_id:st.class_id,school_id:user.school_id,date,queued_by:user.id,dedupe_key:`absence:${st.id}:${date}`})]++;
        }
      } else {
        const r=await q(db,`SELECT s.id,s.name,s.guardian_name,s.guardian_phone,s.class_id,c.name AS class_name,
            o.kind,o.outcome,o.comments,o.created_at,u.name AS teacher, NULL::text AS att
          FROM student_observations o JOIN students s ON s.id=o.student_id JOIN classes c ON c.id=s.class_id JOIN staff_users u ON u.id=o.created_by
          WHERE s.school_id=$1 AND o.on_date=$2 AND ($3::boolean OR s.class_id = ANY($4::uuid[]))
          UNION ALL
          SELECT s.id,s.name,s.guardian_name,s.guardian_phone,s.class_id,c.name,'attendance',e.status,NULL,e.updated_at,u.name,e.status
          FROM attendance_entries e JOIN students s ON s.id=e.student_id JOIN classes c ON c.id=s.class_id LEFT JOIN staff_users u ON u.id=e.marked_by
          WHERE s.school_id=$1 AND e.on_date=$2 AND e.status IN ('late','half') AND ($3::boolean OR s.class_id = ANY($4::uuid[]))
          ORDER BY 1,10`,[user.school_id,date,scope.all,scope.classIds]);
        const by=new Map();
        for(const x of r.rows){const g=by.get(x.id)||{st:x,latest:{},comments:[],teacher:x.teacher};
          if(x.kind==='attendance'){g.latest.attendance=x.att==='late'?'Arrival: Came late today':'Attendance: Half day today';}
          else if(x.outcome==='not_observed'){delete g.latest[x.kind];}
          else{g.latest[x.kind]=`${OBS_LABEL[x.kind]||x.kind}: ${OUTCOME_LABEL[x.outcome]||x.outcome}`;if(x.comments)g.comments.push(String(x.comments).trim());}
          if(x.kind!=='attendance'&&x.teacher)g.teacher=x.teacher;by.set(x.id,g);}
        for(const g of by.values()){
          const lines=Object.values(g.latest);if(!lines.length)continue;
          if(!waNumber(g.st.guardian_phone)){counts.no_phone++;continue}
          counts[await upsertDraft(db,{type:'daily_update',text:composeDaily({guardian:g.st.guardian_name,student:g.st.name,className:g.st.class_name,date,lines,comments:[...new Set(g.comments)],teacher:g.teacher||'Class teacher',school}),phone:g.st.guardian_phone,guardian:g.st.guardian_name,student_id:g.st.id,class_id:g.st.class_id,school_id:user.school_id,date,queued_by:user.id,dedupe_key:`daily:${g.st.id}:${date}`})]++;
        }
      }
      return reply(200,counts);
    }
    if(method==='POST'&&path==='/announcements'){
      if(!user.roles.includes('principal'))return fail(403,'Only the principal can send announcements');
      const title=String(input.title||'').trim(),text=String(input.body||'').trim(),eventDate=input.event_date?String(input.event_date):null;
      const classIds=Array.isArray(input.class_ids)?input.class_ids:[];
      if(title.length<3||title.length>120||text.length<3||text.length>1500)return fail(422,'Add a title (3–120 characters) and a message (3–1500 characters)');
      if(eventDate&&!isDate(eventDate))return fail(422,'Invalid event date');
      if(classIds.length>50||!classIds.every(validUUID))return fail(422,'Invalid class selection');
      const school=(await q(db,'SELECT name FROM schools WHERE id=$1',[user.school_id])).rows[0]?.name||'School';
      const a=(await q(db,'INSERT INTO announcements(school_id,title,body,event_date,class_ids,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[user.school_id,title,text,eventDate,classIds,user.id])).rows[0];
      const msg=composeAnnouncement({title,body:text,eventDate,school});
      const r=await q(db,`SELECT DISTINCT ON (regexp_replace(s.guardian_phone,'\\D','','g')) s.id,s.guardian_name,s.guardian_phone,s.class_id
        FROM students s WHERE s.school_id=$1 AND s.status='active' AND s.guardian_phone IS NOT NULL AND s.guardian_phone<>''
          AND (cardinality($2::uuid[])=0 OR s.class_id = ANY($2::uuid[]))
        ORDER BY regexp_replace(s.guardian_phone,'\\D','','g'),s.name`,[user.school_id,classIds]);
      const counts={created:0,updated:0,kept:0,no_phone:0};
      for(const st of r.rows){const wa=waNumber(st.guardian_phone);if(!wa){counts.no_phone++;continue}
        counts[await upsertDraft(db,{type:'announcement',text:msg,phone:st.guardian_phone,guardian:st.guardian_name,student_id:st.id,class_id:st.class_id,school_id:user.school_id,date:eventDate||today(),queued_by:user.id,dedupe_key:`ann:${a.id}:${wa}`,announcement_id:a.id})]++;}
      await audit(db,user,'announcement_created','announcement',a.id,{recipients:counts.created});
      return reply(201,{...counts,group_text:msg});
    }
    if(method==='POST'&&/^\/messages\/[0-9a-f-]+\/status$/.test(path)){
      const scope=await messageScope(db,user);if(!scope)return fail(403,'Parent messages are managed by the principal');
      const id=path.split('/')[2];const status=input.status;if(!validUUID(id)||!['sent','skipped','draft'].includes(status))return fail(422,'Invalid message update');
      const r=await q(db,`UPDATE parent_message_queue SET status=$1,sent_at=CASE WHEN $1='sent' THEN now() ELSE NULL END,sent_by=CASE WHEN $1='sent' THEN $2::uuid ELSE NULL END
        WHERE id=$3 AND school_id=$4 AND ($5::boolean OR class_id = ANY($6::uuid[])) RETURNING id`,[status,user.id,id,user.school_id,scope.all,scope.classIds]);
      if(!r.rowCount)return fail(404,'Message not found');
      return reply(200,{ok:true});
    }
    if(method==='GET'&&path==='/dashboard'){
      if(!user.roles.includes('principal'))return reply(200,{attendance_by_class:[],escalations:[]});
      const a=await q(db,`SELECT c.id,c.name,COUNT(s.id)::int AS total,COUNT(e.id)::int AS marked,
        COUNT(e.id) FILTER (WHERE e.status IN ('present','late','half'))::int AS present,
        COUNT(e.id) FILTER (WHERE e.status='absent')::int AS absent
        FROM classes c LEFT JOIN students s ON s.class_id=c.id AND s.school_id=$1 AND s.status='active'
        LEFT JOIN attendance_entries e ON e.student_id=s.id AND e.on_date=$2
        WHERE c.school_id=$1 GROUP BY c.id,c.name ORDER BY COALESCE(substring(c.name from '[0-9]+')::int,-1),c.name`,[user.school_id,today()]);
      const b=await q(db,`SELECT e.id,e.title,e.urgency,e.status,e.created_at,s.name AS student_name
          FROM teacher_escalations e JOIN students s ON s.id=e.student_id WHERE s.school_id=$1 AND e.status<>'resolved' ORDER BY e.created_at DESC LIMIT 10`,[user.school_id]);
      return reply(200,{attendance_by_class:a.rows,absent_today:a.rows.reduce((n,r)=>n+Number(r.absent),0),escalations:b.rows,long_absent:await longAbsentees(db,user.school_id)});
    }
    if(method==='POST'&&path==='/escalations'){
      if(!authorized(user.roles,'observation'))return fail(403,'Teacher access required');
      if(!validUUID(input.student_id)||!await requireClassTeacher(db,user,input.student_id))return fail(403,'Only the assigned class teacher can report concerns');
      const title=String(input.title||'').trim(),details=String(input.details||'').trim();
      if(title.length<4||title.length>160||details.length>2000)return fail(422,'Invalid escalation');
      const r=await q(db,`INSERT INTO teacher_escalations(student_id,teacher_id,title,details,urgency)
        VALUES($1,$2,$3,$4,$5) RETURNING id`,[input.student_id,user.id,title,details,input.urgency==='high'?'high':'normal']);
      await audit(db,user,'escalation_opened','escalation',r.rows[0].id);
      return reply(201,{ok:true});
    }
    if(method==='GET'&&path==='/observations/today'){
      if(!user.roles.includes('teacher'))return fail(403,'Teacher access required');
      // Latest note per student and category today, for the class teacher's own students.
      const r=await q(db,`SELECT DISTINCT ON (o.student_id,o.kind) o.student_id,o.kind,o.outcome
        FROM student_observations o JOIN students s ON s.id=o.student_id JOIN classes c ON c.id=s.class_id
        WHERE s.school_id=$1 AND c.class_teacher_id=$2 AND o.on_date=$3
        ORDER BY o.student_id,o.kind,o.created_at DESC`,[user.school_id,user.id,today()]);
      return reply(200,{notes:r.rows});
    }
    if(method==='POST'&&path==='/observations'){
      if(!authorized(user.roles,'observation'))return fail(403,'Teacher access required');
      if(!validUUID(input.student_id)||!await requireClassTeacher(db,user,input.student_id))return fail(403,'Only the assigned class teacher may update observations');
      if(!['homework','uniform','books','late','punctuality','cleanliness','outcome'].includes(input.kind)||!['good','needs_improvement','not_observed','missing','incomplete','late'].includes(input.outcome))return fail(422,'Invalid observation');
      const r=await q(db,`INSERT INTO student_observations(student_id,created_by,on_date,kind,outcome,comments)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[input.student_id,user.id,today(),input.kind,input.outcome,String(input.comments||'').slice(0,1000)]);
      await audit(db,user,'observation_created','observation',r.rows[0].id);
      return reply(201,{ok:true});
    }
    if(method==='GET'&&path==='/services'){
      if(!user.roles.includes('principal'))return fail(403,'Only principal may view integrations');
      return reply(200,{postgres:true,auth_provisioned:!!env.NEON_AUTH_BASE_URL,ai_gateway_configured:!!env.NEON_AI_GATEWAY_BASE_URL,storage_configured:!!env.AWS_ENDPOINT_URL_S3,realtime_configured:!!env.NEON_REALTIME_SECRET,whatsapp:'not_configured',note:'Presence of environment variables does not prove service integration or connectivity'});
    }
    return fail(404,'Unknown API endpoint');
  } catch(e) {
    // Do not leak SQL, student data, or credentials to callers.
    if(e instanceof SyntaxError)return fail(400,'Invalid JSON');
    if(/Password must|Invalid or oversized|Amount must|valid rupee/.test(e.message||''))return fail(422,e.message);
    console.error('Hebron API error:',e?.message);
    return fail(500,'A server error occurred. Please contact the school administrator.');
  }
}

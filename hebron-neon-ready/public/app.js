import { rowsFromCsv } from './csv.js';
const $=x=>document.querySelector(x),app=$('#app');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const INR=v=>'₹'+(Number(v||0)/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const roleLabel={principal:'Principal',teacher:'Teacher',accountant:'Accountant',store:'Store',office:'Front Office',canteen:'Canteen',sports:'Sports'};
const S={schools:[],selectedSchoolId:null,user:null,view:'dashboard',students:[],classes:[],staff:[],dashboard:null,feeSummary:null,ledger:null,selectedStudent:null,modal:'',pendingImport:[],importPreview:null,att:{classId:'',date:'',data:null,draft:{}},notes:{},careId:null,editId:null,payId:null,payLedger:null,feeQuery:'',msg:{tab:'draft',list:[],groupText:''},inviteResult:null,error:'',notice:'',loading:false};
function school(){return S.user?.school||S.schools.find(x=>x.id===S.selectedSchoolId)||{name:'School'}}
function schoolShort(){return school().name.replace(/\s+(English Medium\s+)?School$/i,'')}
function applyTheme(){const a=school().accent;const ok=/^#[0-9a-f]{6}$/i.test(a||'');document.documentElement.style.setProperty('--blue',ok?a:'#2563eb');document.title=`${school().name} · Staff Workspace`}
function has(role){return S.user?.roles?.includes(role)}
function feeRole(){return has('principal')||has('accountant')||has('office')}
function frontDesk(){return (has('accountant')||has('office'))&&!has('principal')}
function canAddStudents(){return has('principal')||(has('teacher')&&S.classes.length>0)}
function attendanceRole(){return has('principal')||has('teacher')||has('office')}
function studentRole(){return has('principal')||has('accountant')||has('teacher')||has('office')||has('store')}
async function api(path,method='GET',data=null){
 const options={method,credentials:'same-origin',headers:{'Accept':'application/json'}};
 if(S.user?.is_platform_admin&&S.selectedSchoolId)options.headers['X-School-Id']=S.selectedSchoolId;
 if(data!==null){options.headers['Content-Type']='application/json';options.body=JSON.stringify(data)}
 const r=await fetch('/api/'+path.replace(/^\//,''),options);
 let body={};try{body=await r.json()}catch{}
 if(!r.ok){const e=new Error(body.error||'Request failed ('+r.status+')');e.code=r.status;throw e}
 return body;
}
function toast(msg,error=false){S.notice=msg;S.error=error?msg:'';render();setTimeout(()=>{if(S.notice===msg){S.notice='';$('#toast')?.remove()}},5000)}
function navi(page){S.view=page;S.modal='';S.error='';loadView().catch(e=>toast(e.message,true))}
function navItems(){const items=[['dashboard','🏠','Home']];
 if(has('teacher'))items.push(['attendance','📋','Attendance'],['teacher','🌱','My Class']);
 if(feeRole())items.push(['fees','💳','Fees']);
 if(studentRole())items.push(['students','🎒','Students']);
 if(attendanceRole()&&!has('teacher'))items.push(['attendance','📋','Attendance']);
 if(has('principal'))items.push(['messages','💬','Parents'],['staff','👩‍🏫','Staff']);
 items.push(['profile','👤','Profile']);return items}
function field(label,name,value='',type='text',attrs=''){return `<div class="field"><label class="label" for="${esc(name)}">${esc(label)}</label><input id="${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}" ${attrs}/></div>`}
function select(label,name,values,selected=''){return `<div class="field"><label class="label" for="${esc(name)}">${esc(label)}</label><select id="${esc(name)}" name="${esc(name)}">${values.map(([v,l])=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(l)}</option>`).join('')}</select></div>`}
const panel=(title,content)=>`<section class="panel"><h3>${esc(title)}</h3>${content}</section>`;
function notice(text,kind=''){return `<div class="notice ${kind}">${text}</div>`}
function heading(title,desc,buttons=''){return `<div class="heading"><div><h2>${esc(title)}</h2><p class="sub">${esc(desc)}</p></div>${buttons}</div>`}
function welcome(){const u=S.user;const icon=has('principal')?'👋':frontDesk()?'💳':'🌼';const name=esc(u.name.split(' ')[0]);return `<div class="hero"><span class="eyebrow" style="color:#dbeafe">${esc(school().name.toUpperCase())} · STAFF PORTAL</span><h2>${icon} Good morning, ${name}!</h2><p class="sub">${has('principal')?'Here is what needs attention across the school.':frontDesk()?'Your daily payment collection workspace.':'Your students and teaching tasks are here.'}</p></div>`}
function login(){return `<div class="login-page"><section class="login-card"><div class="brand-icon">🏫</div><h1>Staff sign in</h1><p class="sub">Sign in with your school staff email</p>${S.error?notice(esc(S.error),'error'):''}<form data-form="login">
 ${field('Email address','email','','email','required autocomplete="username" placeholder="staff@school.org"')}${field('Password','password','','password','required autocomplete="current-password"')}
 <button class="btn primary full" type="submit">Sign in →</button></form>
 <p class="help login-help">Use the login your principal created for you. Forgot your password? Ask the principal.</p></section></div>`}
function topbar(){const current=school();
 const schoolName=current.name;
 const switcher=S.user.is_platform_admin?`<label class="school-switch-label">School <select id="school-switch" aria-label="Select school">${S.schools.map(x=>`<option value="${esc(x.id)}" ${x.id===S.selectedSchoolId?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>`:'';
 const logo=current?.logo_path?`<img class="school-logo" src="${esc(current.logo_path)}" alt="${esc(schoolName)} logo">`:'<div class="brand-icon">🏫</div>';
 return `<header class="topbar"><div class="brand">${logo}<div><div class="eyebrow">${esc(schoolName)}</div><h1>Staff Workspace</h1></div></div>${switcher}<button class="userchip" data-act="navigate" data-page="profile">👤 ${esc(S.user.name)} <span class="sub">⌄</span></button></header>`}
function dashboard(){const d=S.dashboard||{absent_today:0,escalations:[]};if(has('principal')){
const rows=d.attendance_by_class||[], total=rows.reduce((n,r)=>n+Number(r.total),0), marked=rows.reduce((n,r)=>n+Number(r.marked),0), present=rows.reduce((n,r)=>n+Number(r.present),0), absent=rows.reduce((n,r)=>n+Number(r.absent),0), pct=marked?Math.round(present/marked*100):0;
const metric=(icon,label,value,tone,detail)=>`<div class="card metric ${tone}"><span class="icon">${icon}</span><div><strong>${value}</strong><p class="label">${label}</p><p class="tiny">${detail}</p></div></div>`;
return `<div class="dashboard-intro"><div><p class="eyebrow">A little care, every day ☀️</p><h2>Welcome, ${esc(S.user.name.split(' ')[0])}</h2><p class="sub">Here is what needs your attention at ${esc(schoolShort())} today.</p></div><span class="date-chip">📅 ${new Date().toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'})}</span></div>
${S.dashboard?'':notice('Dashboard data could not be loaded. Refresh to try again.','error')}
<div class="cards dashboard-stats">${metric('🙋','Present today',marked?present:'—','mint','Includes late and half-day entries')}${metric('🎒','Absent today',marked?absent:'—','peach',`${Math.max(0,total-marked)} students not yet marked`)}${metric('🗓️','Absent 3+ school days',(d.long_absent||[]).length,'butter','Counts only days attendance was taken')}${metric('📚','Pending approvals','—','lavender','Lesson review not connected')}</div>
<div class="dashboard-grid">
<section class="panel attendance-panel"><div class="panel-heading"><h3>Attendance today</h3><span class="status ${marked===total&&total?'good':'warn'}">${marked} / ${total} marked</span></div><div class="attendance-overview"><div class="attendance-ring" style="--attendance:${pct}%" role="img" aria-label="${pct}% present among marked students"><div><strong>${marked?pct+'%':'—'}</strong><span>of marked</span></div></div><div class="attendance-legend"><p><i class="dot green"></i>Present <b>${present}</b></p><p><i class="dot coral"></i>Absent <b>${absent}</b></p><p><i class="dot grey"></i>Unmarked <b>${Math.max(0,total-marked)}</b></p></div></div><p class="tiny">Present includes late and half-day records. Unmarked students are excluded from the percentage.</p><h4 class="mt">Attendance by class</h4>${rows.map(r=>`<div class="class-progress"><div><strong>${esc(r.name)}</strong><span>${r.marked?Math.round(Number(r.present)/Number(r.marked)*100)+'%':'Not marked'}</span></div><progress max="${Math.max(1,Number(r.total))}" value="${Number(r.present)}" aria-label="${esc(r.name)} present out of total"></progress><p class="tiny">${Number(r.present)} present · ${Number(r.absent)} absent · ${Number(r.total)-Number(r.marked)} unmarked</p></div>`).join('')||'<div class="empty">No class attendance available yet.</div>'}</section>
<section class="panel attention-panel"><div class="panel-heading"><h3>Needs attention</h3><span class="status warn">${d.escalations?.length||0} recent</span></div>${d.escalations?.length?d.escalations.map(e=>`<div class="row"><div><div class="name">${esc(e.title)}</div><div class="meta">${esc(e.student_name)}</div></div><span class="status ${e.urgency==='high'?'bad':'warn'}">${esc(e.urgency)}</span></div>`).join(''):'<div class="empty"><span class="empty-icon">🌿</span><strong>No open escalations</strong>Teacher concerns will appear here.</div>'}<p class="tiny mt">Latest 10 unresolved teacher escalations.</p></section>
<section class="panel quick-panel"><h3>Quick actions</h3><div class="stack"><button class="btn primary full" data-act="navigate" data-page="fees">💳 Record daily fee payment</button><button class="btn full" data-act="navigate" data-page="students">🎒 Student directory</button><button class="btn full" data-act="navigate" data-page="staff">👩‍🏫 Manage teachers</button></div><div class="announcement-note"><span>📣</span><h4>School announcements</h4><p class="sub">Tell parents about events, holidays and meetings on WhatsApp.</p><button class="btn full mt" data-act="navigate" data-page="messages">💬 Message parents</button></div></section>
<section class="panel lessons-panel"><div class="panel-heading"><h3>Absent 3+ school days</h3><span class="status ${(d.long_absent||[]).length?'bad':'good'}">${(d.long_absent||[]).length}</span></div>${(d.long_absent||[]).length?d.long_absent.map(s=>`<div class="row"><div><div class="name">${esc(s.name)}</div><div class="meta">${esc(s.class_name)} · absent since ${esc(String(s.since).slice(0,10))}${s.guardian_phone?' · '+esc(s.guardian_phone):''}</div></div></div>`).join(''):'<div class="empty"><span class="empty-icon">🌿</span><strong>No long absences</strong>Students absent 3 school days in a row appear here.</div>'}<button class="btn full mt" data-act="navigate" data-page="attendance">📋 View attendance registers</button></section>
<section class="panel updates-panel"><h3>Today’s updates</h3><div class="row"><div><div class="name">Attendance progress</div><div class="meta">${marked} of ${total} students have a recorded status today.</div></div><span>📋</span></div><div class="row"><div><div class="name">Parent attendance updates</div><div class="meta">Prepare absence alerts and daily updates under <strong>Parents</strong>.</div></div><span>💬</span></div></section>
</div>`;
}
if(frontDesk()&&!has('teacher'))return welcome()+heading('Fee collection','Record received payments and review balances.')+financeSummary()+panel('Quick actions',`<button class="btn primary" data-act="navigate" data-page="fees">💳 Open fee register</button>`);
return welcome()+heading('Teacher workspace','Only students from your assigned classes appear here.')+`<div class="mini-grid">${`<div class="card"><div class="icon">👧</div><p class="label">My students</p><strong>${S.students.length}</strong></div>`}<div class="card"><div class="icon">🌱</div><p class="label">Student care</p><strong>My class</strong></div></div><div class="mt">${panel('What you can do',`<div class="stack"><button class="btn primary full" data-act="navigate" data-page="attendance">📋 Take today's attendance</button><button class="btn full" data-act="navigate" data-page="teacher">Daily & weekly student observations</button><button class="btn full" data-act="navigate" data-page="students">View my class register</button></div>`)}</div>`;
}
const ATT=[['present','P','Present'],['absent','A','Absent'],['late','L','Late'],['half','H','Half day']];
const todayIST=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});
function attShown(id){return attStatus(id)||(S.att.data?.can_mark?'present':'')}
function attStatus(id){return S.att.draft[id]??S.att.data?.students.find(x=>x.id===id)?.status??''}
function attendancePage(){const A=S.att,d=A.data;
 const classes=S.classes;
 const ro=d&&!d.can_mark;
 const top=heading(ro||(!has('teacher'))?'Attendance registers':'Daily attendance',ro||(!has('teacher'))?'View-only. Class teachers take attendance; you can check any class here.':'Mark each student, then save. You can come back and correct today\'s register at any time.')+
 `<div class="bar mb att-controls"><div class="field"><label class="label" for="att-class">Class</label><select id="att-class">${classes.length?'':'<option value="">No classes assigned</option>'}${classes.map(c=>`<option value="${esc(c.id)}" ${c.id===A.classId?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div><div class="field"><label class="label" for="att-date">Date</label><input id="att-date" type="date" value="${esc(A.date||todayIST())}" max="${todayIST()}"/></div></div>`;
 if(!d)return top+panel('Register',classes.length?'<p class="sub">Loading the class register…</p>':'<div class="empty">No classes are assigned to you yet. Ask the principal to assign your class.</div>');
 const counts={present:0,absent:0,late:0,half:0,'':0};d.students.forEach(s=>counts[attShown(s.id)]++);const saved=d.students.some(s=>s.status);
 const unsaved=Object.keys(A.draft).length;
 return top+`<div class="cards att-summary">${[['🙋','Present',counts.present,'mint'],['🎒','Absent',counts.absent,'peach'],['⏰','Late / half day',counts.late+counts.half,'butter'],['❔','Not marked',counts[''],'lavender']].map(([i,l,v,t])=>`<div class="card metric ${t}"><span class="icon">${i}</span><div><strong>${v}</strong><p class="label">${l}</p></div></div>`).join('')}</div>`+
 panel(`${d.class.name} · ${new Date(d.date+'T00:00:00').toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'short'})}`,
 d.students.length?`${ro?`<p class="tiny mb">${counts['']===d.students.length?'The class teacher has not taken attendance for this day yet.':'Marked by the class teacher.'}</p>`:`<p class="tiny mb att-hint">${saved?(unsaved?`<strong>${unsaved} unsaved change${unsaved>1?'s':''}</strong>`:'✓ Saved. Tap a letter to correct it.'):'Everyone starts as present. Tap only the students who are absent, late or here for half a day.'}</p>`}
 <div class="att-list">${d.students.map(s=>{const st=attShown(s.id),implicit=!attStatus(s.id);return `<div class="row att-row ${st?'att-'+st:''} ${implicit?'implicit':''}"><div><div class="name">${esc(s.name)}</div><div class="meta">${esc(s.admission_number)}${s.marked_by&&!A.draft[s.id]?' · marked by '+esc(s.marked_by):''}</div></div><div class="att-buttons" role="group" aria-label="Attendance for ${esc(s.name)}">${ATT.map(([v,k,l])=>`<button type="button" class="att-btn ${st===v?'on att-'+v:''}" data-act="att-set" data-id="${esc(s.id)}" data-status="${v}" title="${l}" aria-pressed="${st===v}" ${ro?'disabled':''}>${k}</button>`).join('')}</div></div>`}).join('')}</div>
 ${ro?'':`<div class="action-bar"><button class="btn primary full" data-act="att-save" ${saved&&!unsaved?'disabled':''}>${saved&&!unsaved?'✓ Attendance saved':`Save: ${counts.present} present${counts.absent?`, ${counts.absent} absent`:''}${counts.late+counts.half?`, ${counts.late+counts.half} late/half`:''}`}</button></div>`}`:'<div class="empty">No active students in this class yet.</div>');
}
async function loadAttendance(){const A=S.att;if(!A.classId||!S.classes.some(c=>c.id===A.classId))A.classId=(S.classes.find(c=>c.class_teacher_id===S.user.id)||S.classes[0])?.id||'';A.date=A.date||todayIST();A.draft={};A.data=null;
 if(A.classId)A.data=await api(`attendance?class_id=${encodeURIComponent(A.classId)}&date=${encodeURIComponent(A.date)}`);}
const MSG_TYPE={daily_update:['🧼','Daily update'],absence:['🎒','Absence'],announcement:['📢','Event']};
function waLink(m){return `https://wa.me/${m.wa}?text=${encodeURIComponent(m.rendered_message)}`}
function messagesPage(){const M=S.msg,list=M.list,staffAll=has('principal')||has('office');
 const tabs=`<div class="page-tabs">${[['draft','Ready to send'],['sent','Sent'],['skipped','Skipped']].map(([k,l])=>`<button class="btn small ${M.tab===k?'active':''}" data-act="msg-tab" data-tab="${k}">${l}${k==='draft'&&M.tab==='draft'?` (${list.length})`:''}</button>`).join('')}</div>`;
 const prep=panel('Prepare messages',`<p class="sub">The app writes each parent's message. Tap <strong>Send on WhatsApp</strong>, check it, and press Send in WhatsApp. Works with any WhatsApp account.</p>
 <div class="field"><label class="label" for="msg-date">For date</label><input id="msg-date" type="date" value="${esc(M.date||todayIST())}" max="${todayIST()}"/></div>
 <div class="stack"><button class="btn primary full" data-act="msg-prepare" data-kind="all">Prepare today's messages</button><p class="tiny">Absence alerts, plus hygiene, punctuality and homework updates from teachers' notes.</p>
 <details><summary class="tiny">Prepare only one kind</summary><div class="stack mt"><button class="btn full" data-act="msg-prepare" data-kind="daily">🧼 Teachers' notes only</button><button class="btn full" data-act="msg-prepare" data-kind="absence">🎒 Absence alerts only</button></div></details>
 ${staffAll?`<button class="btn yellow full" data-act="modal" data-modal="announce">📢 New event announcement</button><p class="tiny">School events, holidays and meetings — to all parents or selected classes.</p>`:''}</div>
 ${M.groupText?`<div class="notice mt">For a class WhatsApp group, copy this once:<pre class="msg-text">${esc(M.groupText)}</pre><button class="btn small" data-act="msg-copy-group">📋 Copy message</button></div>`:''}`);
 const rows=list.length?list.map(m=>{const [ic,label]=MSG_TYPE[m.message_type]||['💬',m.message_type];return `<div class="msg-card"><div class="msg-head"><div><div class="name">${ic} ${esc(m.student_name)} <span class="tiny">· ${esc(m.class_name||'')}</span></div><div class="meta">${esc(label)} · to ${esc(m.guardian_name||'Parent')} · ${esc(m.phone)}${m.sent_at?` · sent ${new Date(m.sent_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})}${m.sent_by_name?' by '+esc(m.sent_by_name):''}`:''}</div></div></div>
 <details><summary class="tiny">Show message</summary><pre class="msg-text">${esc(m.rendered_message)}</pre></details>
 <div class="bar mt">${M.tab==='draft'?(m.wa?`<a class="btn primary send" href="${esc(waLink(m))}" target="_blank" rel="noopener" data-act="msg-send" data-id="${esc(m.id)}">💬 Send on WhatsApp</a>`:'<span class="status bad">Phone number looks invalid</span>')+`<button class="btn small" data-act="msg-status" data-id="${esc(m.id)}" data-status="skipped">Skip</button>`:`<button class="btn small" data-act="msg-status" data-id="${esc(m.id)}" data-status="draft">↩ Move back to Ready</button>`}</div></div>`}).join(''):`<div class="empty"><span class="empty-icon">💬</span><strong>${M.tab==='draft'?'Nothing waiting':'Nothing here yet'}</strong>${M.tab==='draft'?'Use <em>Prepare messages</em> to create today\'s parent updates.':''}</div>`;
 return heading('Parent messages','Keep parents informed about hygiene, punctuality, absences and school events.')+`<div class="split msg-split ${M.tab==='draft'&&list.length?'has-drafts':''}">${prep}${panel(M.tab==='draft'?'Ready to send':M.tab==='sent'?'Sent messages':'Skipped messages',tabs+rows)}</div>`;
}
async function loadMessages(){S.msg.list=(await api('messages?status='+S.msg.tab)).messages}
function studentsPage(){const options=S.classes.map(c=>[c.name,c.name]);
 return heading('Students',has('principal')?'Add a single student or import a complete class roster.':has('teacher')?(S.classes.length?'Add students to your classes one by one, or import your class list.':'No class is assigned to you yet. Ask the principal to assign your class.'):'Student directory.',canAddStudents()?`<button class="btn primary" data-act="modal" data-modal="student">+ Add student</button>`:'')+`<div class="bar mb">${canAddStudents()?`<button class="btn" data-act="modal" data-modal="import">📄 Import CSV</button><button class="btn" data-act="template">⬇ CSV template</button>`:''}<label class="grow screen-reader" for="student-search">Search students</label><input id="student-search" placeholder="🔍 Search by name or admission…" style="flex:1;min-width:170px;border:1px solid var(--line);border-radius:12px;padding:11px"/></div>
 ${panel('Student directory',`<div id="student-list">${studentList(S.students)}</div>`)}`;
}
function canEditStudent(s){return has('principal')||(has('teacher')&&S.classes.some(c=>c.id===s.class_id))}
function studentList(students){const cur=students.filter(s=>s.status!=='left'),left=students.filter(s=>s.status==='left');
 const row=s=>`<div class="row student-row ${s.status==='left'?'left':''}">${canEditStudent(s)?`<button class="row-tap" data-act="student-edit" data-id="${esc(s.id)}" aria-label="Edit ${esc(s.name)}">`:'<div class="row-tap">'}<div class="name">${esc(s.name)}${s.status==='left'?' <span class="pill">Left</span>':''}</div><div class="meta">${esc(s.admission_number)}, ${esc(s.class_name)}</div>${canEditStudent(s)?'</button>':'</div>'}${feeRole()?`<button class="btn small" data-act="ledger" data-id="${esc(s.id)}">Ledger</button>`:canEditStudent(s)?'<span class="chev" aria-hidden="true">›</span>':''}</div>`;
 if(!students.length)return '<div class="empty">No students found yet. Teachers add students to their classes from this page.</div>';
 return cur.map(row).join('')+(left.length?`<details class="mt"><summary class="tiny">Students who have left (${left.length})</summary>${left.map(row).join('')}</details>`:'')}
function studentEditSheet(){const s=S.students.find(x=>x.id===S.editId);if(!s)return 'Student not found';const classes=has('principal')?S.classes:S.classes;
 return `<form data-form="student-edit"><div class="form-grid">${field('Student full name','name',s.name,'text','required')}${field('Admission number','admission_number',s.admission_number,'text','required')}${select('Class','class',classes.map(c=>[c.name,c.name]),s.class_name)}${field('Parent/guardian name','guardian_name',s.guardian_name||'')}${has('principal')?field('Guardian WhatsApp number','guardian_phone',s.guardian_phone||'','tel','placeholder="+9198..."'):''}${select('Parent language','preferred_language',[['en','English'],['ml','Malayalam']],s.preferred_language)}</div>
 <div class="action-bar in-sheet"><button class="btn primary full">Save changes</button></div></form>
 <div class="danger-zone">${s.status==='left'?`<button class="btn full" data-act="student-status" data-status="active">Bring back to current students</button>`:`<button class="btn danger full" data-act="student-status" data-status="left">Mark as left the school</button><p class="tiny">Their attendance and fee records stay. They disappear from registers, fee search and parent messages.</p>`}</div>
 <div class="form-footer"><button class="btn" type="button" data-act="close">Cancel</button></div>`}

function feeData(){return S.feeSummary?.summary||{charges:'0',discounts:'0',collected:'0',collected_today:'0'}}
function financeSummary(){const f=feeData();const due=BigInt(f.charges)-BigInt(f.discounts),collected=BigInt(f.collected);return `<div class="cards"><div class="card highlight"><span class="icon">💳</span><p class="label">Collected today</p><strong>${INR(f.collected_today)}</strong></div><div class="card"><span class="icon">📊</span><p class="label">Collected overall</p><strong>${INR(f.collected)}</strong></div><div class="card"><span class="icon">🧾</span><p class="label">Fees charged</p><strong>${INR(due)}</strong></div><div class="card"><span class="icon">🟡</span><p class="label">Outstanding</p><strong>${INR(due-collected)}</strong></div></div>`}
function feeMatches(){const q=S.feeQuery.toLowerCase().trim();if(!q)return [];return S.students.filter(s=>s.status!=='left'&&(s.name+' '+s.admission_number+' '+(s.class_name||'')).toLowerCase().includes(q)).slice(0,8)}
function feeResults(){const q=S.feeQuery.trim();if(!q)return '<p class="tiny">Type a few letters of the name or the admission number.</p>';const m=feeMatches();
 return m.length?m.map(s=>`<button class="care-row" data-act="pay-open" data-id="${esc(s.id)}"><span class="avatar" aria-hidden="true">${esc(s.name.trim()[0]||'?')}</span><span class="grow"><b>${esc(s.name)}</b><span class="tiny">${esc(s.class_name||'')}, ${esc(s.admission_number)}</span></span><span class="chev" aria-hidden="true">›</span></button>`).join(''):'<p class="tiny">No student matches. Check the spelling or try the admission number.</p>'}
function feesPage(){const f=feeData();
 return heading('Fee collection','Record payments already received. Search for the student, tap them, then record.')+
 `<section class="panel pay-search"><label class="label" for="fee-q">Find student</label><input id="fee-q" type="search" inputmode="search" autocomplete="off" placeholder="Name or admission number" value="${esc(S.feeQuery)}"><div id="fee-results" class="care-list mt">${feeResults()}</div></section>`+
 `<div class="today-line"><span>Collected today</span><strong>${INR(f.collected_today)}</strong></div>`+
 `<details class="more-figures"><summary>All fee figures</summary>${financeSummary()}</details>`+
 `<button class="btn full mb" data-act="modal" data-modal="class-charge">🧾 Charge a fee to a whole class</button>`+
 panel('Student ledger',`<div class="field"><label class="label" for="ledger-select">Select student</label><select id="ledger-select"><option value="">Select a student</option>${S.students.map(s=>`<option value="${esc(s.id)}" ${S.selectedStudent===s.id?'selected':''}>${esc(s.name)}, ${esc(s.admission_number)}</option>`).join('')}</select></div><div id="ledger">${ledgerView()}</div>`)}
function ledgerTotals(v){const due=v.charges.reduce((s,x)=>s+Number(x.amount_paise),0)-v.discounts.reduce((s,x)=>s+Number(x.amount_paise),0),paid=v.payments.filter(x=>x.status==='posted').reduce((s,x)=>s+Number(x.amount_paise),0);return {due,paid,balance:due-paid}}
function classChargeSheet(){const n=id=>S.students.filter(s=>s.class_id===id&&s.status!=='left').length;
 return `<form data-form="class-charge">${select('Class','class_id',S.classes.map(c=>[c.id,`${c.name} (${n(c.id)} students)`]))}
 <p class="label">Fee</p><div class="seg wide mb" role="radiogroup" aria-label="Fee name">${['Tuition','Term fee','Exam fee','Transport'].map((f,i)=>`<label><input type="radio" name="category" value="${f}" ${i===0?'checked':''}><span>${f}</span></label>`).join('')}</div>
 <div class="form-grid">${field('Amount per student (₹)','amount_rupees','','number','required min="0.01" step="0.01" inputmode="decimal"')}${field('Due date','due_on','','date','required')}</div>
 <p class="help">Students who already have this fee with the same due date are skipped, so it is safe to press twice.</p>
 <div class="action-bar in-sheet"><button class="btn primary full">Charge the class</button></div></form>`}
function paySheet(){const s=S.students.find(x=>x.id===S.payId);if(!s)return 'Student not found';const v=S.payLedger;
 if(!v)return '<p class="sub">Loading balance…</p>';const t=ledgerTotals(v);const pre=t.balance>0?(t.balance/100).toFixed(2):'';
 return `<p class="sub" style="margin-top:-8px">${esc(s.class_name||'')}, ${esc(s.admission_number)}</p>
 <div class="pay-balance ${t.balance>0?'owed':''}"><span>${t.balance>0?'Balance due':t.due?'Fully paid':'No fees charged yet'}</span><strong>${INR(Math.max(t.balance,0))}</strong></div>
 <form data-form="payment"><input type="hidden" name="student_id" value="${esc(s.id)}">
 <div class="field"><label class="label" for="pay-amt">Amount received (₹)</label><input id="pay-amt" class="big-input" name="amount_rupees" type="number" inputmode="decimal" min="0.01" step="0.01" required value="${pre}"></div>
 <p class="label">Paid by</p><div class="seg wide" role="radiogroup" aria-label="Payment method">${['Cash','UPI','Bank transfer','Cheque'].map((m,i)=>`<label><input type="radio" name="payment_method" value="${m}" ${i===0?'checked':''}><span>${m==='Bank transfer'?'Bank':m}</span></label>`).join('')}</div>
 <details class="mt"><summary class="tiny">Date, reference or note</summary><div class="form-grid mt">${field('Payment date','paid_on',todayIST(),'date','required')}${field('Reference','reference','','text','placeholder="UPI or cheque number"')}</div>${field('Note','note')}</details>
 <div class="action-bar in-sheet"><button class="btn primary full">Record payment</button></div></form>`}
function ledgerView(){const v=S.ledger;if(!v)return '<p class="sub">Choose a student to view individual fee charges, payments and outstanding balance.</p>';
 const due=v.charges.reduce((s,x)=>s+Number(x.amount_paise),0)-v.discounts.reduce((s,x)=>s+Number(x.amount_paise),0),paid=v.payments.filter(x=>x.status==='posted').reduce((s,x)=>s+Number(x.amount_paise),0);
 return `<div class="cards" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div class="card"><div class="label">Total due</div><strong>${INR(due)}</strong></div><div class="card"><div class="label">Balance</div><strong>${INR(due-paid)}</strong></div></div><h4 class="mt">Charges</h4>${v.charges.map(x=>`<div class="row"><span>${esc(x.category)}</span><strong>${INR(x.amount_paise)}</strong></div>`).join('')||'<p class="help">No charges created</p>'}
 <h4 class="mt">Payments</h4>${v.payments.map(x=>`<div class="row"><div><span>${esc(x.payment_method)} · ${esc(x.paid_on)}</span><p class="tiny">${esc(x.status)}</p></div><strong>${INR(x.amount_paise)}</strong></div>`).join('')||'<p class="help">No payments</p>'}
 <button class="btn full mt" data-act="modal" data-modal="charge">+ Add fee charge</button>`;
}
function staffEditSheet(){const u=S.staff.find(x=>x.id===S.editId);if(!u)return 'Staff not found';const ids=new Set(u.class_ids||[]);
 return `<form data-form="staff-edit"><p class="sub" style="margin-top:-8px">${esc(u.email)}</p><p class="label">Roles</p><div class="chip-box mb">${['teacher','accountant','store','office','canteen','sports'].map(r=>`<label><input type="checkbox" name="role" value="${r}" ${u.roles.includes(r)?'checked':''}>${roleLabel[r]}</label>`).join('')}</div>
 <p class="label">Classes they can access</p><div class="chip-box mb">${S.classes.map(c=>`<label><input type="checkbox" name="class_id" value="${esc(c.id)}" ${ids.has(c.id)?'checked':''}>${esc(c.name)}</label>`).join('')}</div>
 ${select('Class teacher of','class_teacher_id',[['','Not a class teacher'],...S.classes.map(c=>[c.id,c.name+(c.class_teacher&&c.class_teacher_id!==u.id?' (now '+c.class_teacher+')':'')])],u.class_teacher_of||'')}
 <p class="help">Choosing a class here makes them its class teacher and replaces anyone who was. Changes apply the next time they open the app.</p>
 <div class="form-footer"><button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary">Save access</button></div></form>`}
function staffPage(){return heading('Staff access & invitations','Create staff logins and revoke access. Email is the primary identifier.',`<button class="btn primary" data-act="modal" data-modal="invite">+ Invite staff</button>`)+panel('Staff accounts',S.staff.length?S.staff.map(s=>`<div class="row"><div><div class="name">${esc(s.name)}</div><div class="meta">${esc(s.email)} · ${esc(s.roles.join(', '))}</div></div><div class="bar"><span class="status ${s.status==='disabled'?'bad':s.status==='invited'?'warn':'good'}">${esc(s.status)}</span>${s.status!=='disabled'&&!s.roles.includes('principal')?`<button class="btn small" data-act="staff-edit" data-id="${esc(s.id)}">Edit</button><button class="btn danger small" data-act="disable" data-id="${esc(s.id)}">Remove</button>`:''}</div></div>`).join(''):'<div class="empty">No staff accounts loaded.</div>')+`<p class="help mt">Removing access disables login immediately. Historical teaching and payment records remain intact.</p>`;
}
function profilePage(){const u=S.user;return heading('My profile','Update your details; only the principal manages role and login email.')+panel('Staff details',notice(`Login: <strong>${esc(u.email)}</strong><br>Roles: <strong>${esc(u.roles.join(', '))}</strong>`)+`<form data-form="profile"><div class="form-grid">${field('Full name','name',u.name,'text','required')}${field('Phone number','phone',u.phone||'','tel')}${field('Qualification','qualification',u.qualification||'')}${field('Teaching experience (years)','years_experience',u.years_experience??0,'number','min="0" max="60"')}${field('Subjects taught','subjects',u.subjects||'')}${field('Address','address',u.address||'')}</div><button class="btn primary">Save profile</button></form>`);
}
const CARE=[['uniform','👕','Uniform',[['good','Neat'],['needs_improvement','Needs work']]],['cleanliness','🧼','Hygiene',[['good','Clean'],['needs_improvement','Needs work']]],['homework','📓','Homework',[['good','Done'],['missing','Missing']]],['books','📚','Books',[['good','Brought'],['missing','Forgot']]],['punctuality','⏰','Punctuality',[['good','On time'],['late','Late']]]];
const BAD=new Set(['needs_improvement','missing','late','incomplete']);
function careSummary(id){const n=S.notes[id]||{};const bad=CARE.filter(([k])=>BAD.has(n[k])).map(([,,l])=>l);const any=CARE.some(([k])=>n[k]&&n[k]!=='not_observed');return bad.length?`<span class="pill warn">Needs work: ${esc(bad.join(', '))}</span>`:any?'<span class="pill good">All good today</span>':'<span class="pill">No notes yet</span>'}
function teacherPage(){const mine=S.students.filter(s=>S.classes.some(c=>c.id===s.class_id&&c.class_teacher_id===S.user.id));
 return heading('My class','Tap a student, then tap a note. Each tap saves on its own; the principal turns today\'s notes into WhatsApp updates for parents.')+
 (mine.length?`<div class="care-list">${mine.map(s=>`<button class="care-row" data-act="care-open" data-id="${esc(s.id)}"><span class="avatar" aria-hidden="true">${esc(s.name.trim()[0]||'?')}</span><span class="grow"><b>${esc(s.name)}</b>${careSummary(s.id)}</span><span class="chev" aria-hidden="true">›</span></button>`).join('')}</div>`
 :`<div class="empty">You're not class teacher of any class yet. Ask the principal to set you as class teacher.</div>`)}
function careSheet(){const s=S.students.find(x=>x.id===S.careId);if(!s)return 'Student not found';const n=S.notes[s.id]||{};
 return `<p class="sub" style="margin-top:-8px">${esc(s.class_name||'')}</p><div class="care-grid">${CARE.map(([k,ic,label,opts])=>`<div class="care-item"><span class="care-label"><span aria-hidden="true">${ic}</span> ${label}</span><div class="seg" role="group" aria-label="${label}">${opts.map(([v,t])=>`<button type="button" class="${n[k]===v?'on '+(BAD.has(v)?'bad':'good'):''}" data-act="care-note" data-kind="${k}" data-outcome="${v}" aria-pressed="${n[k]===v}">${t}</button>`).join('')}</div></div>`).join('')}</div>
 <form data-form="care-comment" class="mt"><div class="field"><label class="label" for="care-c">Note for parents (optional)</label><textarea id="care-c" name="comments" maxlength="500" rows="2" placeholder="e.g. Please send a clean handkerchief"></textarea></div><button class="btn full">Save note</button></form>
 <details class="mt"><summary class="tiny">Escalate a concern to the principal</summary><form data-form="escalation" class="mt"><input type="hidden" name="student_id" value="${esc(s.id)}">${field('Concern','title','','text','required maxlength="160"')}${select('Urgency','urgency',[['normal','Normal'],['high','High']])}<div class="field"><label class="label">Details</label><textarea name="details" maxlength="2000"></textarea></div><button class="btn yellow full">Notify principal</button></form></details>
 <div class="form-footer"><button class="btn primary full" type="button" data-act="close">Done</button></div>`}
function modalContent(){const M=S.modal;if(!M)return '';
 let content='';if(M==='student')content=`<form data-form="student"><div class="form-grid">${field('Admission number','admission_number','','text','required')}${field('Student full name','name','','text','required')}${select('Class','class',S.classes.map(c=>[c.name,c.name]))}${field('Parent/guardian name','guardian_name')}${field('Guardian WhatsApp number','guardian_phone','','tel','placeholder="+9198..."')}${select('Parent language','preferred_language',[['en','English'],['ml','Malayalam']])}</div>${notice('Parent messaging consent is OFF by default and requires separate confirmation.')}<div class="form-footer"><button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary">Add student</button></div></form>`;
 if(M==='import')content=`<div class="stack"><p class="help">Upload a UTF-8 CSV file with admission number, student name and class. Optional guardian contact and language columns are supported. Preview errors before importing.</p><input type="file" id="csv-file" accept=".csv,text/csv"/><button class="btn" data-act="template">⬇ Download sample template</button>${S.pendingImport.length?`<p class="help">${S.pendingImport.length} rows loaded.</p><button class="btn primary" data-act="csv-preview">Check rows against Neon</button>`:''}${S.importPreview?`<div class="notice">${S.importPreview.valid} valid · ${S.importPreview.invalid} rejected</div><div class="table-scroll"><table class="simple-table"><thead><tr><th>Row</th><th>Student</th><th>Status</th></tr></thead><tbody>${S.importPreview.rows.slice(0,40).map(r=>`<tr><td>${esc(r.row_number)}</td><td>${esc(r.name)}</td><td>${r.valid?'✓ Ready':esc(r.error)}</td></tr>`).join('')}</tbody></table></div><button class="btn primary" data-act="csv-commit" ${S.importPreview.valid?'':'disabled'}>Import ${S.importPreview.valid} valid students</button>`:''}</div>`;
 if(M==='invite')content=`<form data-form="invite">${field('Staff full name','name','','text','required')}${field('Login email','email','','email','required')}<p class="label">Assign roles</p><div class="chip-box mb">${['teacher','accountant','store','office','canteen','sports'].map((r,i)=>`<label><input type="checkbox" name="role" value="${r}" ${i===0?'checked':''}>${roleLabel[r]}</label>`).join('')}</div><p class="label">Classes this staff member can access (optional)</p><div class="chip-box mb">${S.classes.map(c=>`<label><input type="checkbox" name="class_id" value="${esc(c.id)}">${esc(c.name)}</label>`).join('')}</div>${select('Class teacher of','class_teacher_id',[['','Not class teacher'],...S.classes.map(c=>[c.id,c.name])])}<p class="help">A unique temporary password is generated. It is shown once for the principal to share securely. Email is not automatically sent.</p><div class="form-footer"><button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary">Create invitation</button></div></form>`;
 if(M==='invite-result')content=notice(`Invitation created.<br><strong>${esc(S.inviteResult?.staff?.email)}</strong><br>Temporary password: <code>${esc(S.inviteResult?.temporary_password)}</code><br>Share privately with the intended staff member. They must change it on first login.`,'warn')+`<div class="form-footer"><button class="btn" data-act="close">Done</button></div>`;
 if(M==='announce')content=`<form data-form="announce">${field('Title','title','','text','required maxlength="120" placeholder="Annual Day celebration"')}${field('Event date (optional)','event_date','','date')}<div class="field"><label class="label" for="ann-body">Message to parents</label><textarea id="ann-body" name="body" required maxlength="1500" placeholder="Time, place, what to bring…"></textarea></div><p class="label">Send to</p><div class="chip-box mb"><label><input type="checkbox" name="all" value="1" checked> All classes</label>${S.classes.map(c=>`<label><input type="checkbox" name="class_id" value="${esc(c.id)}">${esc(c.name)}</label>`).join('')}</div><p class="help">One message per parent phone number, so families with two children get it once.</p><div class="form-footer"><button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary">Prepare messages</button></div></form>`;
 if(M==='care')content=careSheet();
 if(M==='student-edit')content=studentEditSheet();
 if(M==='staff-edit')content=staffEditSheet();
 if(M==='class-charge')content=classChargeSheet();
 if(M==='pay')content=paySheet();
 if(M==='charge')content=S.selectedStudent?`<form data-form="charge"><p class="help">The selected student is <strong>${esc(S.students.find(x=>x.id===S.selectedStudent)?.name)}</strong></p>${field('Fee category','category','Tuition','text','required')}${field('Amount (₹)','amount_rupees','','number','required min="0.01" step="0.01"')}${field('Due date','due_on','','date')}<div class="form-footer"><button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary">Save charge</button></div></form>`:'Select a student first';
 const sheetTitle=M==='care'?S.students.find(x=>x.id===S.careId)?.name:M==='pay'?S.students.find(x=>x.id===S.payId)?.name:M==='student-edit'?'Edit '+(S.students.find(x=>x.id===S.editId)?.name||'student'):M==='staff-edit'?'Edit '+(S.staff.find(x=>x.id===S.editId)?.name||'staff'):M==='class-charge'?'Charge a whole class':'';
 return `<div class="modal-bg" id="modal-bg"><section class="modal" role="dialog" aria-modal="true" aria-label="Dialog"><h3>${esc(sheetTitle||{student:'Add a student',import:'Import students',invite:'Invite staff', announce:'New event announcement', 'invite-result':'Invitation created',charge:'New fee charge'}[M]||'Details')}</h3>${content}</section></div>`;
}
function onboarding(){const u=S.user;
 if(u.must_change_password)return `<div class="login-page"><section class="login-card"><div class="brand-icon">🔐</div><h1>Set your password</h1><p class="sub">This is your first sign-in. Replace the temporary password before continuing.</p><form data-form="password">${field('Current temporary password','current_password','','password','required')}${field('New password (10+ characters)','new_password','','password','minlength="10" required')}<button class="btn primary full">Change password</button></form></section></div>`;
 if(has('teacher')&&!u.profile_complete)return `<div class="login-page"><section class="login-card"><div class="brand-icon">👩‍🏫</div><h1>Complete your profile</h1><p class="sub">Add teaching details before you access your class workspace.</p><form data-form="profile">${field('Full name','name',u.name,'text','required')}${field('Phone','phone','','tel')}${field('Qualification','qualification','','text')}${field('Experience (years)','years_experience','0','number','min="0" max="60"')}${field('Subjects','subjects')}${field('Address','address')}<button class="btn primary full">Save and continue</button></form></section></div>`;
 return null;
}
function render(){if(!S.user){document.documentElement.style.setProperty('--blue','#2563eb');app.innerHTML=login();return}applyTheme();const onboard=onboarding();if(onboard){app.innerHTML=onboard;return}
 const titles={attendance:'Attendance',dashboard:'Home',students:'Students',fees:'Fees',staff:'Staff',teacher:'Student Care',profile:'Profile'};
 let body=S.view==='dashboard'?dashboard():S.view==='students'?studentsPage():S.view==='fees'?feesPage():S.view==='staff'?staffPage():S.view==='teacher'?teacherPage():S.view==='attendance'?attendancePage():S.view==='messages'?messagesPage():profilePage();
 app.innerHTML=`<div class="app"><div class="shell">${topbar()}${body}</div>
 <nav class="nav" aria-label="Main navigation"><div class="nav-inner" data-brand="✦  ${esc(schoolShort().toUpperCase())}">${navItems().map(([id,icon,label])=>`<button data-act="navigate" data-page="${id}" class="${S.view===id?'active':''}${id==='profile'?' desk-only':''}" ${S.view===id?'aria-current="page"':''}><span aria-hidden="true">${icon}</span>${label}</button>`).join('')}</div></nav>${modalContent()}${S.notice?`<div class="toast" id="toast">${esc(S.notice)}</div>`:''}</div>`;
}
async function loadView(){if(!S.user)return render();if(S.user.must_change_password||(has('teacher')&&!S.user.profile_complete))return render();
 if(S.view==='students'||S.view==='fees'||S.view==='teacher'||S.view==='dashboard'||S.view==='attendance'||S.view==='messages'){
   const r=await Promise.allSettled([api('students'),api('classes')]);
   if(r[0].status==='fulfilled')S.students=r[0].value.students;
   if(r[1].status==='fulfilled')S.classes=r[1].value.classes;
 }
 if(S.view==='dashboard'){
  const a=await Promise.allSettled([api('dashboard'),frontDesk()?api('fees/summary'):Promise.resolve(null)]);
  S.dashboard=a[0].status==='fulfilled'?a[0].value:null;if(a[1].status==='fulfilled'&&a[1].value)S.feeSummary=a[1].value;
 }
 if(S.view==='attendance')await loadAttendance();
 if(S.view==='teacher'){S.notes={};for(const x of (await api('observations/today')).notes)(S.notes[x.student_id]||={})[x.kind]=x.outcome}
 if(S.view==='messages')await loadMessages();
 if(S.view==='fees')S.feeSummary=await api('fees/summary');
 if(S.view==='staff'){const r=await Promise.all([api('staff'),api('classes')]);S.staff=r[0].staff;S.classes=r[1].classes}
 render();
}
async function landing(){if(!has('teacher')||has('principal'))return frontDesk()?'fees':'dashboard';
 try{const c=(await api('classes')).classes;S.classes=c;const own=c.find(x=>x.class_teacher_id===S.user.id)||c[0];if(!own)return 'dashboard';
  const r=await api(`attendance?class_id=${encodeURIComponent(own.id)}&date=${todayIST()}`);return r.can_mark&&r.students.length&&r.students.some(x=>!x.status)?'attendance':'dashboard'}catch{return 'dashboard'}}
async function refreshUser(){try{S.user=(await api('me')).user; if(S.user?.is_platform_admin){const data=await api('schools');S.schools=data.schools;S.selectedSchoolId=data.selected_school_id;}else{S.schools=[];S.selectedSchoolId=null}}catch(e){S.user=null};
 if(S.user){S.view=await landing();await loadView()}else render();}
function download(name,text,type='text/csv'){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),800)}
function template(){download('student_import_template.csv','admission_number,name,class,guardian_name,guardian_phone,preferred_language\nHB2001,"Sample Student",Class 3,"Sample Guardian",,en\nHB2002,"Demo Student",Class 4,"Demo Guardian",,ml\n')}
function obj(form){return Object.fromEntries(new FormData(form))}
app.addEventListener('change',async e=>{if(e.target.id!=='school-switch')return;const id=e.target.value;if(!S.schools.some(x=>x.id===id))return;S.selectedSchoolId=id;S.students=[];S.classes=[];S.staff=[];S.dashboard=null;S.feeSummary=null;S.ledger=null;S.selectedStudent=null;S.importPreview=null;S.pendingImport=[];S.att={classId:'',date:'',data:null,draft:{}};S.msg={tab:'draft',list:[],groupText:''};S.view='dashboard';try{S.user=(await api('me')).user;await loadView()}catch(err){toast(err.message,true)}});
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-act]');if(!b)return;const act=b.dataset.act;
 try{
  if(act==='navigate')return navi(b.dataset.page);
  if(act==='modal'){S.modal=b.dataset.modal;S.importPreview=null;S.pendingImport=[];render();return}
  if(act==='close'){S.modal='';render();return}
  if(act==='template')return template();
  if(act==='msg-tab'){S.msg.tab=b.dataset.tab;await loadMessages();render();return}
  if(act==='msg-prepare'){b.disabled=true;const kinds=b.dataset.kind==='all'?['absence','daily']:[b.dataset.kind],r={created:0,updated:0,kept:0,no_phone:0};
    for(const k of kinds){const x=await api('messages/prepare','POST',{kind:k,date:S.msg.date||todayIST()});for(const f in r)r[f]+=x[f]||0}S.msg.tab='draft';S.msg.groupText='';await loadMessages();render();
    const made=r.created+r.updated;return toast(made?`${made} message${made>1?'s':''} ready to send${r.no_phone?` · ${r.no_phone} without a valid parent number`:''}`:(r.kept?'These messages were already sent':`Nothing to send for this date${r.no_phone?` · ${r.no_phone} students have no valid parent number`:''}`))}
  if(act==='msg-send'){api('messages/'+b.dataset.id+'/status','POST',{status:'sent'}).then(async()=>{S.msg.list=S.msg.list.filter(x=>x.id!==b.dataset.id);render();toast('Marked as sent')}).catch(x=>toast(x.message,true));return}
  if(act==='msg-status'){await api('messages/'+b.dataset.id+'/status','POST',{status:b.dataset.status});await loadMessages();render();return toast(b.dataset.status==='skipped'?'Message skipped':'Moved back to Ready to send')}
  if(act==='msg-copy-group'){await navigator.clipboard.writeText(S.msg.groupText).catch(()=>{});return toast('Copied — paste it into the class WhatsApp group')}
  if(act==='student-edit'){S.editId=b.dataset.id;S.modal='student-edit';render();return}
  if(act==='staff-edit'){S.editId=b.dataset.id;if(!S.classes.length)S.classes=(await api('classes')).classes;S.modal='staff-edit';render();return}
  if(act==='student-status'){const st=b.dataset.status,s=S.students.find(x=>x.id===S.editId);
    if(st==='left'&&!confirm(`Mark ${s?.name||'this student'} as left the school? Their records are kept.`))return;
    await api('students/'+S.editId,'PATCH',{status:st});S.modal='';await loadView();return toast(st==='left'?`${s?.name} marked as left`:`${s?.name} is back in current students`)}
  if(act==='pay-open'){S.payId=b.dataset.id;S.payLedger=null;S.pendingPaymentKey=null;S.modal='pay';render();S.payLedger=await api('fees/students/'+S.payId);render();$('#pay-amt')?.focus();return}
  if(act==='care-open'){S.careId=b.dataset.id;S.modal='care';render();return}
  if(act==='care-note'){const k=b.dataset.kind,cur=(S.notes[S.careId]||{})[k],v=cur===b.dataset.outcome?'not_observed':b.dataset.outcome;
    (S.notes[S.careId]||={})[k]=v;render();
    try{await api('observations','POST',{student_id:S.careId,kind:k,outcome:v})}catch(x){(S.notes[S.careId])[k]=cur;render();throw x}
    return toast(v==='not_observed'?'Note removed':'Saved')}
  if(act==='att-set'){const id=b.dataset.id,v=b.dataset.status,saved=S.att.data?.students.find(x=>x.id===id)?.status;S.att.draft[id]=v;if(saved===v||(!saved&&v==='present'))delete S.att.draft[id];render();return}
  if(act==='att-all'){for(const s of S.att.data?.students||[]){if(s.status!=='present')S.att.draft[s.id]='present';else delete S.att.draft[s.id]}render();return}
  if(act==='att-save'){const d=S.att.data;const entries=d.students.map(s=>({student_id:s.id,status:attShown(s.id)}));
    if(!entries.length)return toast('No students in this class yet',true);
    b.disabled=true;await api('attendance','POST',{class_id:d.class.id,date:d.date,entries});await loadAttendance();render();return toast(`Attendance saved for ${d.class.name}`)}
  if(act==='disable'){
    if(!confirm('Remove staff access? Historical records will stay available to authorized staff.'))return;
    await api('staff/'+b.dataset.id,'PATCH',{status:'disabled'});await loadView();return toast('Staff access revoked');
  }
  if(act==='ledger'){
    S.selectedStudent=b.dataset.id;S.ledger=await api('fees/students/'+b.dataset.id);S.view='fees';await loadView();return;
  }
  if(act==='csv-preview'){
    S.importPreview=await api('students/import/preview','POST',{rows:S.pendingImport});render();return;
  }
  if(act==='csv-commit'){
    if(!confirm('Import these validated students into the live school database?'))return;
    const result=await api('students/import','POST',{rows:S.pendingImport});
    S.modal='';S.pendingImport=[];S.importPreview=null;await loadView();return toast(`${result.accepted} imported; ${result.rejected} rejected. ${result.errors.slice(0,3).map(x=>'Row '+x.row+': '+x.reason).join('; ')}`);
  }
 }catch(err){toast(err.message,true)}
});
app.addEventListener('change',async e=>{
 if(e.target.id==='csv-file'){
  const file=e.target.files?.[0];if(!file)return;
  if(file.size>3_000_000)return toast('CSV must be smaller than 3 MB',true);
  try{S.pendingImport=rowsFromCsv(await file.text());S.importPreview=null;render();toast(`${S.pendingImport.length} rows loaded. Select Check rows against Neon.`)}catch(x){toast(x.message,true)}
 }
 if(e.target.id==='msg-date'){S.msg.date=e.target.value>todayIST()?todayIST():e.target.value;return}
 if(e.target.id==='att-class'||e.target.id==='att-date'){
  if(Object.keys(S.att.draft).length&&!confirm('You have unsaved attendance changes. Discard them?')){render();return}
  if(e.target.id==='att-class')S.att.classId=e.target.value;else S.att.date=e.target.value>todayIST()?todayIST():e.target.value;
  try{await loadAttendance();render()}catch(x){toast(x.message,true)}
 }
 if(e.target.id==='ledger-select'){
  const id=e.target.value;S.selectedStudent=id;S.ledger=id?await api('fees/students/'+id):null;
  const el=$('#ledger');if(el)el.innerHTML=ledgerView();
 }
});
app.addEventListener('input',e=>{if(e.target.id==='fee-q'){S.feeQuery=e.target.value;$('#fee-results').innerHTML=feeResults();return}if(e.target.id==='student-search'){const q=e.target.value.toLowerCase().trim();$('#student-list').innerHTML=studentList(S.students.filter(s=>(s.name+' '+s.admission_number+' '+s.class_name).toLowerCase().includes(q)))}});
app.addEventListener('submit',async e=>{
 const form=e.target.closest('form[data-form]');if(!form)return;e.preventDefault();const type=form.dataset.form,params=obj(form);const btn=form.querySelector('button[type=submit],button:not([type])');if(btn)btn.disabled=true;
 try{
  if(type==='login'){const r=await api('login','POST',params);S.user=r.user;S.error='';if(S.user.is_platform_admin){const data=await api('schools');S.schools=data.schools;S.selectedSchoolId=data.selected_school_id;}S.view=await landing();await loadView();return}
  if(type==='password'){await api('change-password','POST',params);S.user=(await api('me')).user;await loadView();return toast('Password changed successfully')}
  if(type==='profile'){await api('profile','POST',params);S.user=(await api('me')).user;await loadView();return toast('Profile saved')}
  if(type==='student'){await api('students','POST',params);S.modal='';await loadView();return toast('Student added to the school database')}
  if(type==='invite'){const fd=new FormData(form);const roles=fd.getAll('role'),ids=fd.getAll('class_id');let classTeacher=fd.get('class_teacher_id');if(classTeacher&&!ids.includes(classTeacher))ids.push(classTeacher);S.inviteResult=await api('staff/invite','POST',{name:fd.get('name'),email:fd.get('email'),roles,class_ids:ids,class_teacher_id:classTeacher});S.modal='invite-result';render();return}
  if(type==='payment'){S.pendingPaymentKey ||= crypto.randomUUID();const data={...params,idempotency_key:S.pendingPaymentKey};await api('fees/payment','POST',data);S.pendingPaymentKey=null;
    const who=S.students.find(x=>x.id===params.student_id)?.name||'student';S.modal='';S.feeQuery='';S.payLedger=null;await loadView();return toast(`₹${Number(params.amount_rupees).toLocaleString('en-IN',{maximumFractionDigits:2})} recorded for ${who}`)}
  if(type==='charge'){await api('fees/charge','POST',{...params,student_id:S.selectedStudent});S.ledger=await api('fees/students/'+S.selectedStudent);S.modal='';await loadView();return toast('Fee charge added')}
  if(type==='announce'){const fd=new FormData(form);const all=fd.get('all');const ids=all?[]:fd.getAll('class_id');if(!all&&!ids.length)throw Error('Choose All classes or at least one class');
    const r=await api('announcements','POST',{title:fd.get('title'),body:fd.get('body'),event_date:fd.get('event_date')||null,class_ids:ids});S.modal='';S.msg.tab='draft';S.msg.groupText=r.group_text;await loadMessages();render();
    return toast(`${r.created} parent message${r.created===1?'':'s'} ready to send${r.no_phone?` · ${r.no_phone} invalid numbers`:''}`)}
  if(type==='student-edit'){await api('students/'+S.editId,'PATCH',params);S.modal='';await loadView();return toast('Student details saved')}
  if(type==='staff-edit'){const fd=new FormData(form);const roles=fd.getAll('role');if(!roles.length)throw Error('Choose at least one role');
    await api('staff/'+S.editId,'PATCH',{roles,class_ids:fd.getAll('class_id'),class_teacher_id:fd.get('class_teacher_id')||null});S.modal='';await loadView();return toast('Staff access updated')}
  if(type==='class-charge'){const r=await api('fees/charge/class','POST',params);S.modal='';await loadView();
    return toast(r.charged?`${params.category} charged to ${r.charged} student${r.charged>1?'s':''} in ${r.class}${r.skipped?`; ${r.skipped} already had it`:''}`:`Everyone in ${r.class} already has this fee`)}
  if(type==='care-comment'){if(!String(params.comments||'').trim())throw Error('Write a note first');await api('observations','POST',{student_id:S.careId,kind:'outcome',outcome:'good',comments:params.comments});form.reset();return toast('Note saved for parents')}
  if(type==='observation'){await api('observations','POST',params);form.reset();return toast('Observation saved for your class student')}
  if(type==='escalation'){await api('escalations','POST',params);form.reset();return toast('Escalation shared with principal')}
 }catch(err){if(type==='login'){S.error=err.message;render()}else toast(err.message,true)}finally{if(btn)btn.disabled=false}
});
window.addEventListener('unhandledrejection',e=>{console.warn('Network request failed:',e.reason?.message);toast('A request could not be completed. Please check the connection.',true)});
refreshUser();

const check=(ok,message)=>{if(!ok)throw new Error(message);};
const integer=(v,a,b)=>{check(Number.isInteger(v)&&v>=a&&v<=b,'Enter a whole number from '+a+' to '+b+'.');return v;};
function label(v){check(typeof v==='string'&&v.trim().length>0&&v.trim().length<=120,'Enter a name or reason (1–120 characters).');return v.trim();}
function response(value,status=200){return Response.json(value,{status,headers:{'Cache-Control':'no-store'}});}
async function currentPlayer(db,subject,email){
 const bySubject=()=>db.prepare('SELECT id,hcp,admin FROM players WHERE subject=?').bind(subject).first();
 const me=await bySubject();if(me)return me;
 // A rostered player can sign in directly unless an application is awaiting review.
 await db.prepare(`UPDATE players SET subject=? WHERE email=? AND subject IS NULL
  AND NOT EXISTS (SELECT 1 FROM registrations WHERE subject=? OR email=?)`).bind(subject,email,subject,email).run();
 return bySubject();
}
async function approveRegistration(db,id){
 const [,removed]=await db.batch([
  db.prepare(`INSERT INTO players(email,subject,name,hcp,admin)
   SELECT email,subject,name,hcp,0 FROM registrations WHERE id=?
   ON CONFLICT(email) DO UPDATE SET subject=excluded.subject
   WHERE players.subject IS NULL AND players.admin=0`).bind(id),
  db.prepare(`DELETE FROM registrations WHERE id=? AND EXISTS
   (SELECT 1 FROM players WHERE players.subject=registrations.subject AND players.email=registrations.email)
   RETURNING id`).bind(id)
 ]);
 check(removed.results.length,'Request unavailable or the email belongs to another linked account. Refresh the list.');
}
async function getRecord(db,kind,id){
 const obj=await db.prepare('SELECT id,body,revision FROM records WHERE kind=? AND id=?').bind(kind,id).first();
 check(obj,'Item unavailable.');return {...JSON.parse(obj.body),id:obj.id,revision:obj.revision};
}
async function create(db,kind,obj){
 const result=await db.prepare('INSERT INTO records(kind,body) VALUES(?,?)').bind(kind,JSON.stringify(obj)).run();
 return result.meta.last_row_id;
}
async function preloadCourses(db){
 const key='geelong-courses-1';
 if(await db.prepare('SELECT value FROM settings WHERE k=?').bind(key).first())return;
 // D1 executes the batch atomically. Concurrent first visits check the same marker.
 const insert=db.prepare(`INSERT INTO records(kind,body) SELECT 'course',?
  WHERE NOT EXISTS (SELECT 1 FROM settings WHERE k=?)
  AND NOT EXISTS (SELECT 1 FROM records WHERE kind='course'
   AND lower(trim(json_extract(body,'$.name')))=lower(trim(?)))`);
 const writes=regionalCourses.map(course=>insert.bind(JSON.stringify(course),key,course.name));
 writes.push(db.prepare('INSERT OR IGNORE INTO settings(k,value) VALUES(?,1)').bind(key));
 await db.batch(writes);
}
function activateStartingCards(round){
 if(round.closed)return;
 for(const card of Object.values(round.cards)){
  if(card.status==='invited')card.status='playing';
 }
}
async function getState(db,me){
 await preloadCourses(db);
 const [p,records,settings]=await db.batch([db.prepare('SELECT id,name,hcp,admin FROM players ORDER BY name'),db.prepare('SELECT id,kind,body,revision FROM records ORDER BY id DESC'),db.prepare("SELECT value FROM settings WHERE k='season'")]);
 const types={course:[],season:[],round:[]};
 for(const rec of records.results)types[rec.kind].push({...JSON.parse(rec.body),id:rec.id,revision:rec.revision});
 const def=settings.results[0]?.value??types.season.at(-1)?.id;
 for(const s of types.season)s.default=s.id===def;
 // Correction reasons are retained for administration and never needed on the board.
 for(const r of types.round){activateStartingCards(r);delete r.corrections;}
 const queue=me.admin?{registrations:(await db.prepare('SELECT id,email,name,hcp,submitted FROM registrations ORDER BY submitted,id').all()).results}:{};
 return {...queue,me:me.id,players:p.results,courses:types.course,seasons:types.season,rounds:types.round};
}
function updateCard(r,me,d){
 const target=d.player,manager=me.admin||me.id===r.creator,own=me.id===target;
 if(d.action==='join'){
  check(own&&!r.closed,'You can only join an open round for yourself.');
  if(!r.cards[target])r.cards[target]={hcp:me.hcp,status:'invited',scores:{},version:0};
  if(r.cards[target].status==='playing')return;
 }
 const c=r.cards[target];
 check(c,'Player is not in this round.');
 check(c.version===d.version,'This card changed. Review the latest scores and try again.');
 if(d.action==='score'){
  const finished=c.status==='finished';
  const participant=['playing','finished'].includes(r.cards[me.id]?.status);
  check(finished?manager:!r.closed&&participant&&c.status==='playing','Score entry is unavailable.');
  const n=integer(d.hole,1,18),before=c.scores[n]??null,s=d.score;
  if(s===null)delete c.scores[n];
  else{
   if(s.raw!=='P')integer(s.raw,1,99);
   check(Array.isArray(s.flags)&&s.flags.every(f=>['A','D','L'].includes(f))&&new Set(s.flags).size===s.flags.length,'Invalid novelty.');
   check(s.raw!=='P'||!s.flags.length,'A pick-up cannot use a novelty.');
   check(!s.flags.includes('D')||r.course.holes[n-1].par===3,'Driver is only available on a par 3.');
   for(const [other,entry] of Object.entries(c.scores)){
    if(+other===n)continue;
    for(const flag of s.flags)if(flag!=='A'||(+other<=9)===(n<=9))check(!entry.flags.includes(flag),'This novelty has already been used.');
   }
   c.scores[n]={raw:s.raw,flags:s.flags};
  }
  if(finished)(r.corrections??=[]).push({player:target,editor:me.id,hole:n,reason:label(d.reason),before,after:c.scores[n]??null,time:Date.now()});
 }else if(d.action==='join'){
  check(own&&c.status==='invited','Cannot join this card.');c.status='playing';
 }else if(d.action==='finish'){
  check(own&&c.status==='playing'&&Object.keys(c.scores).length,'Score at least one hole before finishing.');c.status='finished';
 }else if(d.action==='absent'){
  check(manager&&c.status==='playing'&&!Object.keys(c.scores).length,'Only an active player with no scores can be marked as a no-show.');c.status='no-show';
 }else if(d.action==='withdraw'){
  check((manager||own)&&['playing','invited'].includes(c.status),'Cannot withdraw this player.');c.status='withdrawn';
 }else throw Error('Unknown action.');
 c.version++;
 r.closed=Object.values(r.cards).every(p=>['finished','withdrawn','no-show'].includes(p.status));
}
async function saveClubRecord(db,d,body){
 if(d.id===undefined)return create(db,d.action,body);
 const result=await db.prepare('UPDATE records SET body=?,revision=revision+1 WHERE id=? AND kind=? AND revision=?')
  .bind(JSON.stringify(body),d.id,d.action,d.revision).run();
 check(result.meta.changes,'This entry has changed. Reopen it before saving.');
 return d.id;
}
async function action(db,me,d){
 if(['course','season','default','player'].includes(d.action))check(me.admin,'Administrator access required.');
 switch(d.action){
 case 'approveRegistration':
  check(me.admin,'Administrator access required.');await approveRegistration(db,d.id);return;
 case 'player':{
  const email=label(d.email).toLowerCase();check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter the player’s login email.');
  const result=await db.prepare('INSERT OR IGNORE INTO players(email,name,hcp,admin) VALUES(?,?,?,0)').bind(email,label(d.name),integer(d.hcp,-18,54)).run();
  check(result.meta.changes,'A player already has that email.');return;
 }
 case 'profile':{
  check(me.admin||me.id===d.player,'Only a club administrator can edit another player.');
  check(typeof d.grantAdmin==='boolean','Invalid access setting.');
  if(d.grantAdmin)check(me.admin&&me.id!==d.player,'Only a club administrator can grant access to another player.');
  const name=label(d.name),hcp=integer(d.hcp,-18,54);
  const updated=await db.prepare(`UPDATE players SET name=?,hcp=?,admin=CASE WHEN ? THEN 1 ELSE admin END
   WHERE id=? AND name=? AND hcp=?`).bind(name,hcp,Number(d.grantAdmin),d.player,d.originalName,d.originalHcp).run();
  check(updated.meta.changes,'This profile has changed. Review the latest details and save again.');
  return;
 }
 case 'displayName':
  await db.prepare('UPDATE players SET name=? WHERE id=?').bind(label(d.name),me.id).run();return;
 case 'handicap':
  check(me.admin||me.id===d.player,'Only your own handicap can be changed.');
  await db.prepare('UPDATE players SET hcp=? WHERE id=?').bind(integer(d.hcp,-18,54),d.player).run();return;
 case 'course':{
  check(Array.isArray(d.holes)&&d.holes.length===18,'Enter all 18 holes.');
  const holes=d.holes.map(h=>({par:integer(h.par,2,7),metres:integer(h.metres,1,1500),si:integer(h.si,1,18)}));
  check(new Set(holes.map(h=>h.si)).size===18,'Use each stroke index once.');
  return saveClubRecord(db,d,{name:label(d.name),holes});
 }
 case 'season':
  return saveClubRecord(db,d,{name:label(d.name),minimum:integer(d.minimum,1,999),holes:integer(d.holes,1,18)});
 case 'default':
  await getRecord(db,'season',d.id);await db.prepare("INSERT OR REPLACE INTO settings(k,value) VALUES('season',?)").bind(d.id).run();return;
 case 'round':{
  const course=await getRecord(db,'course',d.course);delete course.revision;
  await getRecord(db,'season',d.season);
  const ids=new Set((await db.prepare('SELECT id FROM players').all()).results.map(x=>x.id));
  check(Array.isArray(d.players)&&d.players.length,'Choose at least one player.');
  const cards={};for(const p of d.players){check(ids.has(p.id),'Unknown player.');cards[p.id]={hcp:integer(p.hcp,-18,54),status:'playing',scores:{},version:0};}
  return create(db,'round',{creator:me.id,stamp:Math.floor(Date.now()/1000),closed:false,course,season:d.season,start:integer(d.start,1,18),cards});
 }
 default:
  // A collision on another player's card can be safely retried.
  for(let attempt=0;attempt<5;attempt++){
   const r=await getRecord(db,'round',d.id),revision=r.revision;delete r.revision;delete r.id;
   activateStartingCards(r);
   updateCard(r,me,d);
   const result=await db.prepare('UPDATE records SET body=?,revision=revision+1 WHERE id=? AND revision=?').bind(JSON.stringify(r),d.id,revision).run();
   if(result.meta.changes)return;
  }
  throw Error('Round updated concurrently. Review and retry.');
 }
}
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(request.method==='GET'&&Object.hasOwn(assets,path)){
  const [type,content]=assets[path];return new Response(content,{headers:{'Content-Type':type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
 }
 try{
  const db=env.DB,subject=request.headers.get('oai-authenticated-user-id'),email=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  if(!subject||!email)return response({error:'Sign in to continue.'},401);
  const me=await currentPlayer(db,subject,email);
  if(request.method==='GET'&&path==='/state'){
   if(me)return response(await getState(db,me));
   const existing=await db.prepare('SELECT id FROM registrations WHERE subject=?').bind(subject).first();
   return response({registration:existing?'pending':'unregistered',email});
  }
  if(request.method==='POST'&&path==='/action'){
   check(request.headers.get('Content-Type')?.startsWith('application/json'),'Expected JSON.');
   const origin=request.headers.get('Origin');check(!origin||origin===new URL(request.url).origin,'Invalid origin.');
   const body=await request.text();check(body.length<65536,'Request is too large.');
   const d=JSON.parse(body);
   if(d.action==='register'){
    if(me)return response({});
    const name=label(d.name),hcp=integer(d.hcp,-18,54);
    await db.prepare(`INSERT INTO registrations(subject,email,name,hcp,submitted)
     SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM players WHERE subject=?)
     ON CONFLICT(subject) DO NOTHING`).bind(subject,email,name,hcp,Math.floor(Date.now()/1000),subject).run();
    return response({});
   }
   if(!me)return response({error:'Club membership required.'},403);
   return response({id:await action(db,me,d)});
  }
  return response({error:'Not found.'},404);
 }catch(error){return response({error:error.message?.includes('D1_')?'Database request failed. Reload and try again.':error.message},400);}
}};

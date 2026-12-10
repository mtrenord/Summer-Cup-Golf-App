// Cloudflare Worker for state, mutations and registration-alert MCP tools.
// build.mjs prepends the course seed and HTTP assets. The hosting manifest binds D1 as env.DB.
// Throw a user-facing validation error so the request boundary can translate it into a response.
const check=(ok,message)=>{if(!ok)throw new Error(message);};
// Validate a whole number in the caller’s inclusive range and return it unchanged.
const integer=(v,a,b)=>{check(Number.isInteger(v)&&v>=a&&v<=b,'Enter a whole number from '+a+' to '+b+'.');return v;};
// Trim required names and correction reasons and enforce the shared length limit.
function label(v){check(typeof v==='string'&&v.trim().length>0&&v.trim().length<=120,'Enter a name or reason (1–120 characters).');return v.trim();}
// Normalize roster email addresses and reject values outside the supported format and length.
function loginEmail(value){
 const email=typeof value==='string'?value.trim().toLowerCase():'';
 check(email.length<=120&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter the player’s login email.');
 return email;
}
// Return JSON with caching disabled so identity-specific responses are never reused.
function response(value,status=200){return Response.json(value,{status,headers:{'Cache-Control':'no-store'}});}
// Resolve the platform subject first. Match by verified email only when linking an active unlinked roster entry.
// Return an inactive sentinel for a matching disabled email without linking it.
async function currentPlayer(db,subject,email){
 // Look up the stable per-Site identity. An already linked account keeps its link if its roster email changes.
 const bySubject=()=>db.prepare('SELECT id,hcp,admin,active FROM players WHERE subject=?').bind(subject).first();
 const me=await bySubject();if(me)return me;
 // A rostered player can sign in directly unless an application is awaiting review.
 await db.prepare(`UPDATE players SET subject=? WHERE email=? AND subject IS NULL AND active=1
  AND NOT EXISTS (SELECT 1 FROM registrations WHERE subject=? OR email=?)`).bind(subject,email,subject,email).run();
 const linked=await bySubject();
 return linked??await db.prepare('SELECT active FROM players WHERE email=? AND active=0').bind(email).first();
}
// Apply approval in one D1 batch. Create a member or link an eligible existing profile, then remove the request only after a verified match.
async function approveRegistration(db,id){
 const [,removed]=await db.batch([
  db.prepare(`INSERT INTO players(email,subject,name,hcp,admin)
   SELECT email,subject,name,hcp,0 FROM registrations WHERE id=?
   ON CONFLICT(email) DO UPDATE SET subject=excluded.subject
   WHERE players.subject IS NULL AND players.admin=0 AND players.active=1`).bind(id),
  db.prepare(`DELETE FROM registrations WHERE id=? AND EXISTS
   (SELECT 1 FROM players WHERE players.subject=registrations.subject AND players.email=registrations.email AND players.active=1)
   RETURNING id`).bind(id)
 ]);
 check(removed.results.length,'Request unavailable or the email belongs to an inactive or linked player. Refresh the list.');
}
// Load a specific record kind, deserialize its body, and return the row’s authoritative ID and revision.
async function getRecord(db,kind,id){
 const obj=await db.prepare('SELECT id,body,revision FROM records WHERE kind=? AND id=?').bind(kind,id).first();
 check(obj,'Item unavailable.');return {...JSON.parse(obj.body),id:obj.id,revision:obj.revision};
}
// Insert a JSON-backed record and return its assigned database ID.
async function create(db,kind,obj){
 const result=await db.prepare('INSERT INTO records(kind,body) VALUES(?,?)').bind(kind,JSON.stringify(obj)).run();
 return result.meta.last_row_id;
}
// Seed regional courses on the first member state request. Preserve existing same-name courses and older seed installs.
async function preloadCourses(db){
 const key='geelong-courses-2';
 if(await db.prepare('SELECT value FROM settings WHERE k=?').bind(key).first())return;
 // D1 executes the batch atomically. Concurrent first visits check the same marker.
 const insert=db.prepare(`INSERT INTO records(kind,body) SELECT 'course',?
  WHERE NOT EXISTS (SELECT 1 FROM settings WHERE k=?)
  AND NOT EXISTS (SELECT 1 FROM records WHERE kind='course'
   AND lower(trim(json_extract(body,'$.name')))=lower(trim(?)))`);
 const seeded=await db.prepare("SELECT value FROM settings WHERE k='geelong-courses-1'").first();
 const courses=seeded?regionalCourses.filter(course=>course.name==='Barwon Valley Golf Club — Blue'):regionalCourses;
 const writes=courses.map(course=>insert.bind(JSON.stringify(course),key,course.name));
 writes.push(db.prepare('INSERT OR IGNORE INTO settings(k,value) VALUES(?,1)').bind(key));
 await db.batch(writes);
}
// Treat legacy invited cards in open rounds as playing. Closed rounds retain their stored historical statuses.
function activateStartingCards(round){
 if(round.closed)return;
 for(const card of Object.values(round.cards)){
  if(card.status==='invited')card.status='playing';
 }
}
// Return the roster, courses, seasons and rounds for rendering. Include roster email and registration details only for admins.
async function getState(db,me){
 await preloadCourses(db);
 const playerColumns=me.admin?'id,name,hcp,admin,active,email':'id,name,hcp,admin,active';
 const [p,records,settings]=await db.batch([db.prepare('SELECT '+playerColumns+' FROM players ORDER BY name'),db.prepare('SELECT id,kind,body,revision FROM records ORDER BY id DESC'),db.prepare("SELECT k,value FROM settings WHERE k IN ('course','season')")]);
 const types={course:[],season:[],round:[]};
 for(const rec of records.results)types[rec.kind].push({...JSON.parse(rec.body),id:rec.id,revision:rec.revision});
 // The oldest season becomes the default when no explicit season setting exists.
 const def=settings.results.find(x=>x.k==='season')?.value??types.season.at(-1)?.id;
 for(const s of types.season){s.default=s.id===def;s.format=seasonFormat(s);}
 // Correction reasons are retained for administration and never needed on the board.
 for(const r of types.round){
  // Round history distinguishes unjoined legacy invitations from the cards enabled for scoring.
  const unjoined=Object.keys(r.cards).filter(id=>r.cards[id].status==='invited'&&!Object.keys(r.cards[id].scores).length);
  if(unjoined.length)r.unjoinedCards=unjoined;
  activateStartingCards(r);delete r.corrections;delete r.groupChanges;r.format??='individual';
 }
 const queue=me.admin?{registrations:(await db.prepare('SELECT id,email,name,hcp,submitted FROM registrations ORDER BY submitted,id').all()).results}:{};
 return {...queue,defaultCourse:settings.results.find(x=>x.k==='course')?.value,me:me.id,players:p.results,courses:types.course,seasons:types.season,rounds:types.round};
}
// Validate and mutate one card within a round loaded by the caller. Update versions and derive when the round closes.
function updateCard(r,me,d){
 const target=d.player,manager=me.admin||me.id===r.creator;
 const ambrose=r.format==='ambrose';
 const own=ambrose?Object.hasOwn(r.groups[target]?.members??{},me.id):me.id===target;
 if(d.action==='join'){
  check(!ambrose&&own&&!r.closed,'You can only join an open individual round for yourself.');
  if(!r.cards[target])r.cards[target]={hcp:me.hcp,status:'invited',scores:{},version:0};
  if(r.cards[target].status==='playing')return;
 }
 const c=r.cards[target];
 check(c,'Player is not in this round.');
 check(c.version===d.version,'This card changed. Review the latest scores and try again.');
 // Both formats let players with active or finished cards mark another open card in their round.
 const participantCard=ambrose?Object.keys(r.groups).find(id=>Object.hasOwn(r.groups[id].members,me.id)):me.id;
 const participant=['playing','finished'].includes(r.cards[participantCard]?.status);
 const canEnterScore=!r.closed&&participant&&c.status==='playing';
 if(d.action==='selectDrive'){
  check(ambrose&&r.ambrose.minimumDrives!==undefined,'Selected drives are unavailable for this round.');
  const finished=c.status==='finished';
  check(finished?manager&&own:canEnterScore,'Score entry is unavailable.');
  const hole=integer(d.hole,1,18),before=c.drives?.[hole]??null;
  check(d.drive===null||(Number.isInteger(d.drive)&&Object.hasOwn(r.groups[target].members,d.drive)),
   'Choose a player on the selected team.');
  if(d.drive===null){if(c.drives)delete c.drives[hole];}
  else (c.drives??={})[hole]=d.drive;
  c.started=true;
  (c.lastEditors??={})[hole]=me.id;
  if(finished){
   validateDriveQuota(r,target);
   (r.corrections??=[]).push({player:target,editor:me.id,hole,reason:label(d.reason),driveBefore:before,driveAfter:d.drive,time:Date.now()});
  }
 }else if(d.action==='score'){
  const finished=c.status==='finished';
  check(finished?manager&&(!ambrose||own):canEnterScore,'Score entry is unavailable.');
  const n=integer(d.hole,1,18),before=c.scores[n]??null,s=d.score;
  if(ambrose){
   c.started=true;
   (c.lastEditors??={})[n]=me.id;
  }
  const driveBefore=c.drives?.[n]??null;
  if(s===null){
   delete c.scores[n];
   if(c.drives)delete c.drives[n];
  }
  else{
   if(s.raw!=='P')integer(s.raw,1,99);
   check(Array.isArray(s.flags)&&s.flags.every(f=>['A','D','L'].includes(f))&&new Set(s.flags).size===s.flags.length,'Invalid novelty.');
   check(!ambrose||r.ambrose.novelties||s.flags.length===0,'Novelties are off for this round.');
   check(s.raw!=='P'||!s.flags.length,'A pick-up cannot use a novelty.');
   check(!s.flags.includes('D')||r.course.holes[n-1].par===3,'Driver is only available on a par 3.');
   // Enforce novelty limits on the stored card apart from the hole being replaced.
   for(const [other,entry] of Object.entries(c.scores)){
    if(+other===n)continue;
    for(const flag of s.flags)if(flag!=='A'||(+other<=9)===(n<=9))check(!entry.flags.includes(flag),'This novelty has already been used.');
   }
   c.scores[n]={raw:s.raw,flags:s.flags};
  }
  // Keep finished-card changes auditable with the editor, reason, time and before and after values.
  if(finished){
   if(ambrose)validateDriveQuota(r,target);
   (r.corrections??=[]).push({player:target,editor:me.id,hole:n,reason:label(d.reason),before,after:c.scores[n]??null,
    ...(driveBefore&&s===null?{driveBefore,driveAfter:null}:{}),time:Date.now()});
  }
 }else if(d.action==='join'){
  check(own&&c.status==='invited','Cannot join this card.');c.status='playing';
 }else if(d.action==='finish'){
  check(canEnterScore&&(!ambrose||own),'You cannot finish this card.');
  check(Object.keys(c.scores).length,'Score at least one hole before finishing.');
  if(ambrose)validateDriveQuota(r,target);
  c.status='finished';
 }else if(d.action==='absent'){
  check(manager&&c.status==='playing'&&!Object.keys(c.scores).length,'Only an active player with no scores can be marked as a no-show.');c.status='no-show';
 }else if(d.action==='withdraw'){
  check((manager||(!ambrose&&own))&&['playing','invited'].includes(c.status),'Cannot withdraw this player.');c.status='withdrawn';
 }else throw Error('Unknown action.');
 c.version++;
 r.closed=Object.values(r.cards).every(p=>['finished','withdrawn','no-show'].includes(p.status));
}
// Insert a course or season or save an edit only if its submitted record revision still matches.
async function saveClubRecord(db,d,body){
 if(d.id===undefined)return create(db,d.action,body);
 const result=await db.prepare('UPDATE records SET body=?,revision=revision+1 WHERE id=? AND kind=? AND revision=?')
  .bind(JSON.stringify(body),d.id,d.action,d.revision).run();
 check(result.meta.changes,'This entry has changed. Reopen it before saving.');
 return d.id;
}
// Dispatch authenticated member commands. Check administrator requirements before reaching club-management cases.
async function action(db,me,d){
 if(['course','season','default','defaultCourse','player'].includes(d.action))check(me.admin,'Administrator access required.');
 switch(d.action){
 // An administrator reviews the pending request before linking or creating the player.
 case 'approveRegistration':
  check(me.admin,'Administrator access required.');await approveRegistration(db,d.id);return;
 // Create a pre-registered non-admin roster entry. Its verified email can link when the player first signs in.
 case 'player':{
  const email=loginEmail(d.email);
  const result=await db.prepare('INSERT OR IGNORE INTO players(email,name,hcp,admin) VALUES(?,?,?,0)').bind(email,label(d.name),integer(d.hcp,-18,54)).run();
  check(result.meta.changes,'A player already has that email.');return;
 }
 // Save profile changes optimistically. Administrators can edit roster email, active status and grant admin access to others.
 case 'profile':{
  check(me.admin||me.id===d.player,'Only a club administrator can edit another player.');
  check(typeof d.grantAdmin==='boolean','Invalid access setting.');
  if(d.grantAdmin)check(me.admin&&me.id!==d.player,'Only a club administrator can grant access to another player.');
  const name=label(d.name),hcp=integer(d.hcp,-18,54);
  let email=null,originalEmail=null;
  if(d.email!==undefined){
   check(me.admin,'Only a club administrator can change a player’s email.');
   check(typeof d.originalEmail==='string','Reopen the player profile before changing the email.');
   email=loginEmail(d.email);
   originalEmail=d.originalEmail;
  }
  let active=null,originalActive=null;
  if(d.active!==undefined){
   check(me.admin,'Only a club administrator can change a player’s status.');
   check(typeof d.active==='boolean'&&typeof d.originalActive==='boolean','Reopen the player profile before changing its status.');
   active=Number(d.active);
   originalActive=Number(d.originalActive);
  }
  // Check for another active administrator in the update itself so concurrent edits cannot remove the last administrator.
  const otherActiveAdmin='EXISTS (SELECT 1 FROM players AS other WHERE other.id<>players.id AND other.admin=1 AND other.active=1)';
  const updated=await db.prepare(`UPDATE OR IGNORE players
   SET name=?,hcp=?,admin=CASE WHEN ? THEN 1 ELSE admin END,email=COALESCE(?,email),active=COALESCE(?,active)
   WHERE id=? AND name=? AND hcp=? AND email=COALESCE(?,email) AND active=COALESCE(?,active)
   AND (COALESCE(?,1)=1 OR admin=0 OR ${otherActiveAdmin})`)
   .bind(name,hcp,Number(d.grantAdmin),email,active,d.player,d.originalName,d.originalHcp,originalEmail,originalActive,active).run();
  if(!updated.meta.changes&&active===0){
   const lastAdmin=await db.prepare(`SELECT id FROM players WHERE id=? AND admin=1 AND active=1 AND NOT ${otherActiveAdmin}`).bind(d.player).first();
   check(!lastAdmin,'Keep at least one active club administrator.');
  }
  if(!updated.meta.changes&&email){
   const duplicate=await db.prepare('SELECT id FROM players WHERE email=? AND id<>?').bind(email,d.player).first();
   check(!duplicate,'A player already has that email.');
  }
  check(updated.meta.changes,'This profile has changed. Review the latest details and save again.');
  return;
 }
 // Accept the standalone display-name action for older callers, always targeting the authenticated player.
 case 'displayName':
  await db.prepare('UPDATE players SET name=? WHERE id=?').bind(label(d.name),me.id).run();return;
 // Accept the standalone handicap action for the owner of the profile or an administrator.
 case 'handicap':
  check(me.admin||me.id===d.player,'Only your own handicap can be changed.');
  await db.prepare('UPDATE players SET hcp=? WHERE id=?').bind(integer(d.hcp,-18,54),d.player).run();return;
 // Validate 18 holes with distinct stroke indexes. Distances are optional and green coordinates are provided in pairs.
 case 'course':{
  check(Array.isArray(d.holes)&&d.holes.length===18,'Enter all 18 holes.');
  const holes=d.holes.map((h,i)=>{
   const base={par:integer(h.par,2,7),metres:h.metres===null?null:integer(h.metres,1,1500),si:integer(h.si,1,18)};
   if(h.latitude==null && h.longitude==null)return base;
   check(Number.isFinite(h.latitude)&&Math.abs(h.latitude)<=90 && Number.isFinite(h.longitude)&&Math.abs(h.longitude)<=180,'Hole '+(i+1)+' needs both a valid latitude and longitude.');
   return {...base,latitude:h.latitude,longitude:h.longitude};
  });
  check(new Set(holes.map(h=>h.si)).size===18,'Use each stroke index once.');
  const old=d.id===undefined?null:await getRecord(db,'course',d.id);
  const course={name:label(d.name),holes};
  if(old?.provider){
   course.provider=old.provider;
   course.tee=old.tee;
   holes.forEach((h,i)=>{
    const {yardage,providerMetres}=old.holes[i]??{};
    if(yardage!=null)h.yardage=yardage;
    if(providerMetres!=null)h.providerMetres=providerMetres;
   });
  }
  if(d.makeDefault===undefined)return saveClubRecord(db,d,course);
  // When the edit also changes the default, guard both writes with the previous default and record revision.
  const guard="(SELECT value FROM settings WHERE k='course') IS ?";
  const body=JSON.stringify(course);
  const write=d.id===undefined
   ? db.prepare("INSERT INTO records(kind,body) SELECT 'course',? WHERE "+guard+" RETURNING id").bind(body,d.expectedDefault)
   : db.prepare("UPDATE records SET body=?,revision=revision+1 WHERE kind='course' AND id=? AND revision=? AND "+guard+" RETURNING id").bind(body,d.id,d.revision,d.expectedDefault);
  const setting=db.prepare("INSERT OR REPLACE INTO settings(k,value) SELECT 'course',CASE WHEN ? THEN coalesce(?,last_insert_rowid()) END WHERE changes()=1").bind(d.makeDefault?1:0,d.id??null);
  const [saved]=await db.batch([write,setting]);
  check(saved.results.length,'The course or default has changed. Reopen the form and review it before saving.');
  return saved.results[0].id;
 }
 // Save qualification thresholds for a season. Standings apply these to finished cards when rendered.
 case 'season':
  return saveSeason(db,d);
 case 'reassignGroups':
  return reassignAmbroseGroups(db,me,d);
 // Switch the default course only if the stored setting still matches the one the administrator reviewed.
 case 'defaultCourse':{
  await getRecord(db,'course',d.id);
  const change=await db.prepare("INSERT OR REPLACE INTO settings(k,value) SELECT 'course',? WHERE (SELECT value FROM settings WHERE k='course') IS ?").bind(d.id,d.expectedDefault??null).run();
  check(change.meta.changes,'The default course has changed. Review it before saving.');return;
 }
 // Set a verified season record as the default for new rounds and the home leaderboard.
 case 'default':
  await getRecord(db,'season',d.id);await db.prepare("INSERT OR REPLACE INTO settings(k,value) VALUES('season',?)").bind(d.id).run();return;
 // Snapshot the course and starting handicaps. Check the selected roster inside the insert to exclude inactive players atomically.
 case 'round':{
  const course=await getRecord(db,'course',d.course);delete course.revision;
  const season=await getRecord(db,'season',d.season);
  if(d.seasonRevision!==undefined)check(season.revision===d.seasonRevision,'The season changed. Review the round setup again.');
  check(Array.isArray(d.players)&&d.players.length,'Choose at least one player.');
  const players={};
  for(const p of d.players){
   integer(p.id,1,Number.MAX_SAFE_INTEGER);
   check(!Object.hasOwn(players,p.id),'Select each player only once.');
   players[p.id]={hcp:integer(p.hcp,-18,54),status:'playing',scores:{},version:0};
  }
  const format=seasonFormat(season);
  const round={creator:me.id,stamp:Math.floor(Date.now()/1000),closed:false,course,season:d.season,start:integer(d.start,1,18),format,cards:players};
  if(format==='ambrose'){
   round.ambrose={standings:season.standings,novelties:season.novelties,handicapRule:'sum-divided-by-twice-group-size',
    mixedTeams:true,minimumDrives:season.minimumDrives??3,extraPutt:season.extraPutt===true};
   round.groups=createAmbroseGroups({...round.ambrose,teams:season.teams},players,d.groups);
   round.cards=Object.fromEntries(Object.entries(round.groups).map(([id,g])=>
    [id,{hcp:groupHandicap(g.members),status:'playing',scores:{},version:0}]));
  }
  const saved=await db.prepare(`INSERT INTO records(kind,body) SELECT 'round',?
   WHERE EXISTS(SELECT 1 FROM records WHERE kind='season' AND id=? AND revision=?)
   AND NOT EXISTS (SELECT 1 FROM json_each(?) AS selection
   LEFT JOIN players ON players.id=CAST(selection.key AS INTEGER) WHERE players.active IS NOT 1)`)
   .bind(JSON.stringify(round),season.id,season.revision,JSON.stringify(players)).run();
  check(saved.meta.changes,'The season changed. Review it and choose only active players for this round.');
  return saved.meta.last_row_id;
 }
 // Apply card actions using both per-card versions and the entire round’s revision. Retry only while the target card remains current.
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
// Describe the Site MCP tools used by the Gmail task. Discovery provides schemas without returning roster data.
const registrationEmailTools=[
 {
  name:'registration_email_status',
  description:'Check how many registration alerts are queued for active Summer Cup administrators.',
  inputSchema:{type:'object',properties:{},additionalProperties:false}
 },
 {
  name:'claim_registration_email_alerts',
  description:'Reserve up to ten unsent email alerts for 30 minutes. Returns each recipient and the exact message to send, plus the claim token needed to record delivery.',
  inputSchema:{type:'object',properties:{},additionalProperties:false}
 },
 {
  name:'record_registration_email_sent',
  description:'Record confirmed Gmail delivery of one claimed alert. Use only after Gmail sends it or confirms the exact message is already in Sent.',
  inputSchema:{type:'object',properties:{claim:{type:'string'},registrationId:{type:'integer'},adminId:{type:'integer'}},
   required:['claim','registrationId','adminId'],additionalProperties:false}
 }
];
// Select unsent alerts with recipients who still hold an active administrator role.
const pendingEmailAlerts=`registration_email_alerts JOIN players ON players.id=admin_id
 WHERE sent IS NULL AND players.admin=1 AND players.active=1`;
// Count or lease pending alerts and record successful delivery by claim. The separate task handles Gmail access.
async function registrationEmailTool(db,name,args){
 if(name==='registration_email_status'){
  return db.prepare('SELECT count(*) AS pending FROM '+pendingEmailAlerts).first();
 }
 // Reserve a small batch in one update, then return the addresses and message text for that claim only.
 if(name==='claim_registration_email_alerts'){
  const now=Math.floor(Date.now()/1000),claim=crypto.randomUUID();
  await db.prepare(`UPDATE registration_email_alerts SET claim=?,claim_until=?
   WHERE (registration_id,admin_id) IN (
    SELECT registration_id,admin_id FROM ${pendingEmailAlerts}
    AND (claim_until IS NULL OR claim_until<=?)
    ORDER BY registration_id,admin_id LIMIT 10)`).bind(claim,now+1800,now).run();
  const {results:alerts}=await db.prepare(`SELECT registration_id AS registrationId,admin_id AS adminId,players.email
   FROM ${pendingEmailAlerts} AND claim=? ORDER BY registration_id,admin_id`).bind(claim).all();
  return {claim,alerts:alerts.map(alert=>({
   registrationId:alert.registrationId,adminId:alert.adminId,to:alert.email,
   subject:'New Summer Cup registration SC-'+alert.registrationId+'-'+alert.adminId,
   body:'A new player registration was received. To review pending requests, open Summer Cup and go to Admin → Pending registrations.\n\nhttps://social-golf-club-scorecards.stripyroadrunner256.chatgpt.site'
  }))};
 }
 // The first acknowledged delivery timestamp wins. The matching claim prevents another run from marking this alert.
 if(name==='record_registration_email_sent'){
  check(typeof args?.claim==='string'&&args.claim.length===36,'A valid claim token is required.');
  check(Number.isSafeInteger(args.registrationId)&&Number.isSafeInteger(args.adminId),'Enter the claimed registration and admin IDs.');
  const result=await db.prepare(`UPDATE registration_email_alerts SET sent=COALESCE(sent,?)
   WHERE registration_id=? AND admin_id=? AND claim=?`)
   .bind(Math.floor(Date.now()/1000),args.registrationId,args.adminId,args.claim).run();
  check(result.meta.changes,'This claim expired or does not match the alert.');
  return {sent:true};
 }
 throw Error('Unknown tool.');
}
// Serve MCP discovery and tool calls. Verify the active club administrator for each call before accessing alert data.
async function registrationEmailMcp(request,db){
 const rpc=await request.json();
 const {id,method,params}=rpc??{};
 // Echo the JSON-RPC request ID in successful protocol responses and tool results.
 const reply=result=>response({jsonrpc:'2.0',id,result});
 if(method==='server/discover')return reply({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
 if(method==='tools/list')return reply({tools:registrationEmailTools});
 if(method!=='tools/call')return response({jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found.'}});
 try{
  const subject=request.headers.get('oai-authenticated-user-id');
  const email=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  check(subject&&email,'Sign in to Summer Cup to use this tool.');
  const me=await currentPlayer(db,subject,email);
  check(me?.admin&&me.active===1,'Active club administrator access required.');
  const result=await registrationEmailTool(db,params?.name,params?.arguments);
  return reply({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});
 }catch(error){
  return reply({isError:true,content:[{type:'text',text:error.message?.includes('D1_')?'Registration email data is temporarily unavailable.':error.message}]});
 }
}
// Worker entry point. Serve embedded assets, route MCP calls, and enforce Site identity on application state and actions.
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(request.method==='GET'&&Object.hasOwn(assets,path)){
  const [type,content]=assets[path];return new Response(content,{headers:{'Content-Type':type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
 }
 try{
  const db=env.DB,subject=request.headers.get('oai-authenticated-user-id'),email=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  if(path==='/course-api')return await golfRoute(request,env);
  if(path==='/mcp'&&request.method==='POST')return await registrationEmailMcp(request,db);
  if(!subject||!email)return response({error:'Sign in to continue.'},401);
  const me=await currentPlayer(db,subject,email);
  // Return scoped membership or registration status. The inactive response carries no roster or round data.
  if(request.method==='GET'&&path==='/state'){
   if(me?.active===0)return response({registration:'inactive'});
   if(me)return response(await getState(db,me));
   const existing=await db.prepare('SELECT id FROM registrations WHERE subject=?').bind(subject).first();
   return response({registration:existing?'pending':'unregistered',email});
  }
  // Reject inactive accounts, cross-origin submissions, and oversized or non-JSON commands before dispatch.
  if(request.method==='POST'&&path==='/action'){
   if(me?.active===0)return response({error:'Your Summer Cup player account is inactive.'},403);
   check(request.headers.get('Content-Type')?.startsWith('application/json'),'Expected JSON.');
   const origin=request.headers.get('Origin');check(!origin||origin===new URL(request.url).origin,'Invalid origin.');
   const body=await request.text();check(body.length<65536,'Request is too large.');
   const d=JSON.parse(body);
   // Use the authenticated identity rather than form-supplied email. The database trigger queues alerts only on an actual insert.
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

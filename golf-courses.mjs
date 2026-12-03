// GolfCourseAPI integration. The Worker calls this module with D1 and server secrets.
// Public lookups and requests use the same-origin endpoint. Only admins can commit changes.
const golfOrigin='https://api.golfcourseapi.com';
const golfIdPattern=/^[0-9abcdefghjkmnpqrstvwxyz]{8}$/;
const golfGroups=['male','female'];
const golfRatingFields=[
 'course_rating','slope_rating','bogey_rating',
 'front_course_rating','front_slope_rating','front_bogey_rating',
 'back_course_rating','back_slope_rating','back_bogey_rating'
];
const golfClock=()=>Math.floor(Date.now()/1000);
const golfLabel=(v,limit=160)=>typeof v==='string'?v.trim().slice(0,limit):'';
const golfNumber=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const golfWhole=(v,low,high)=>Number.isInteger(v)&&v>=low&&v<=high;
function golfFailure(status,message){
 return Object.assign(new Error(message),{status});
}
function golfId(v){
 const id=golfLabel(v).toLowerCase();
 if(!golfIdPattern.test(id))throw golfFailure(400,'Choose a GolfCourseAPI course from search.');
 return id;
}
// External course coordinates describe the facility, never the centre of a green.
function golfLocation(value={}){
 const location=Object.fromEntries(['address','city','state','country'].map(key=>[key,golfLabel(value?.[key])]).filter(([,v])=>v));
 const latitude=golfNumber(value?.latitude),longitude=golfNumber(value?.longitude);
 if(latitude!==null&&longitude!==null&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180)Object.assign(location,{latitude,longitude});
 return location;
}
function golfScorecardUrl(value){
 try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}
 catch{return '';}
}
function golfSummary(source){
 return {
  id:golfId(source?.id),clubName:golfLabel(source.club_name),courseName:golfLabel(source.course_name),
  location:golfLocation(source.location),scorecardUrl:golfScorecardUrl(source.scorecard_url),
  teeCounts:Object.fromEntries(golfGroups.map(group=>[group,golfWhole(source.tees?.[group],0,200)?source.tees[group]:0])),
  distance:golfNumber(source.distance)
 };
}
// Retain the original yardage and distinguish metres supplied by the provider from a conversion.
function golfHole(hole){
 const yardage=golfWhole(hole?.yardage,1,2000)?hole.yardage:null;
 const supplied=golfWhole(hole?.meters,1,1500)?hole.meters:null;
 const converted=yardage===null?null:Math.round(yardage*0.9144);
 return {
  par:golfWhole(hole?.par,2,7)?hole.par:null,
  si:golfWhole(hole?.handicap,1,18)?hole.handicap:null,
  yardage,metres:supplied??(golfWhole(converted,1,1500)?converted:null),providerMetres:supplied
 };
}
function golfTee(source,group){
 const name=golfLabel(source?.tee_name,120);
 const holes=(Array.isArray(source?.holes)?source.holes:[]).slice(0,19).map(golfHole);
 const holeCount=golfWhole(source?.number_of_holes,1,18)?source.number_of_holes:holes.length;
 const indexes=holes.map(h=>h.si);
 const issues=[];
 if(!name)issues.push('Missing tee name.');
 if(holeCount!==18)issues.push('Round setup supports 18-hole tees.');
 if(holes.length!==holeCount)issues.push('The tee has incomplete hole data.');
 if(holes.some(h=>h.par===null))issues.push('One or more holes are missing a valid par.');
 if(indexes.includes(null)||new Set(indexes).size!==indexes.length)issues.push('Stroke indexes are missing or repeated.');
 const ratings=Object.fromEntries(golfRatingFields.map(key=>[key,golfNumber(source?.[key])]).filter(([,v])=>v!==null));
 return {group,name,key:JSON.stringify([group,name.toLowerCase()]),holeCount,holes,issues,ratings,
  parTotal:golfNumber(source?.par_total),totalYards:golfNumber(source?.total_yards),totalMetres:golfNumber(source?.total_meters)};
}
function golfCourse(source){
 const course=golfSummary(source);
 const tees=golfGroups.flatMap(group=>(Array.isArray(source.tees?.[group])?source.tees[group]:[]).slice(0,100).map(tee=>golfTee(tee,group)));
 for(const tee of tees){
  tee.ambiguous=tees.some(other=>other!==tee&&other.key===tee.key);
  if(tee.ambiguous)tee.issues.push('More than one tee has this name in the same rating group. Review the provider scorecard.');
 }
 return {...course,tees,teeCounts:Object.fromEntries(golfGroups.map(group=>[group,tees.filter(t=>t.group===group).length]))};
}
function golfFindTee(course,key){
 const tee=course.tees.find(t=>t.key===key);
 if(!tee||!tee.name||tee.ambiguous)throw golfFailure(400,'Choose a tee with a distinct name and rating group.');
 return tee;
}
async function golfCacheGet(db,key){
 const row=await db.prepare('SELECT body FROM golf_course_cache WHERE key=? AND expires>?').bind(key,golfClock()).first();
 return row?JSON.parse(row.body):null;
}
async function golfCachePut(db,key,value,seconds){
 const now=golfClock();
 await db.batch([
  db.prepare('DELETE FROM golf_course_cache WHERE expires<=?').bind(now),
  db.prepare('DELETE FROM golf_course_limits WHERE bucket<?').bind(Math.floor(now/60)-1440),
  db.prepare('INSERT OR REPLACE INTO golf_course_cache(key,body,expires) VALUES(?,?,?)').bind(key,JSON.stringify(value),now+seconds)
 ]);
}
// Atomic per-minute budgets are shared across Worker instances.
async function golfBudget(db,scope,maximum){
 const bucket=Math.floor(golfClock()/60);
 const result=await db.prepare(`INSERT INTO golf_course_limits(scope,bucket,count) VALUES(?,?,1)
  ON CONFLICT(scope) DO UPDATE SET bucket=excluded.bucket,count=CASE WHEN bucket=excluded.bucket THEN count+1 ELSE 1 END
  WHERE bucket<>excluded.bucket OR count<? RETURNING count`).bind(scope,bucket,maximum).first();
 if(!result)throw golfFailure(429,'Too many course requests. Try again in a minute.');
}
async function golfPublicBudget(db,request){
 const identity=request.headers.get('oai-authenticated-user-id')||request.headers.get('cf-connecting-ip')||'anonymous';
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity));
 const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
 await golfBudget(db,'visitor:'+hash,30);
}
function golfKey(env){
 const key=env.GOLF_COURSE_API_KEY?.trim();
 if(!key)throw golfFailure(503,'GolfCourseAPI is not configured. Ask a club administrator to connect it.');
 return key;
}
// The caller supplies only a fixed API operation, encoded provider ID and validated parameters.
async function golfUpstream(env,path,{query,method='GET',body}={}){
 const key=golfKey(env);
 await golfBudget(env.DB,'upstream',120);
 const url=new URL(path,golfOrigin);
 for(const [k,v] of Object.entries(query??{}))url.searchParams.set(k,v);
 let result;
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),8000);
 try{
  result=await fetch(url.href,{
   method,redirect:'manual',signal:controller.signal,
   headers:{Authorization:'Bearer '+key,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})
  });
 }catch(error){
  const reason=String(error?.message??'').replaceAll(url.href,golfOrigin).replaceAll(key,'[secret]').slice(0,160);
  console.error('GolfCourseAPI connection failed',error?.name,reason);
  throw golfFailure(503,'GolfCourseAPI is temporarily unreachable. Try again shortly.');
 }finally{
  clearTimeout(timeout);
 }
 if(!result.ok){
  const messages={
   401:'GolfCourseAPI rejected the configured key. Ask a club administrator to check it.',
   403:'The GolfCourseAPI subscription does not allow this operation.',
   404:'This course is no longer available in GolfCourseAPI.',
   409:'The GolfCourseAPI course changed. Review the latest data before retrying.',
   422:'GolfCourseAPI rejected the course data. Check the preview before retrying.',
   429:'GolfCourseAPI is rate limiting requests. Try again shortly.'
  };
  throw golfFailure(messages[result.status]?result.status:502,messages[result.status]||'GolfCourseAPI could not complete the request.');
 }
 try{return await result.json();}
 catch{throw golfFailure(502,'GolfCourseAPI returned an unreadable response.');}
}
async function golfDetail(env,id,fresh=false){
 const key='course:'+id;
 const cached=!fresh&&await golfCacheGet(env.DB,key);
 if(cached)return cached;
 const payload=await golfUpstream(env,'/v1/courses/'+id);
 const result=golfCourse(payload.course??payload);
 if(result.id!==id)throw golfFailure(502,'GolfCourseAPI returned a different course.');
 await golfCachePut(env.DB,key,result,900);
 return result;
}
async function golfSearch(env,query){
 golfKey(env);
 const q=golfLabel(query,100);
 if(q.length<2)throw golfFailure(400,'Enter at least two characters to search.');
 const key='search:'+q.toLowerCase();
 const cached=await golfCacheGet(env.DB,key);
 if(cached)return cached;
 const raw=await golfUpstream(env,'/v1/search',{query:{search_query:q}});
 const courses=(Array.isArray(raw.courses)?raw.courses:[]).filter(v=>golfIdPattern.test(v?.id??'')).slice(0,30).map(golfSummary);
 const found={courses};
 await golfCachePut(env.DB,key,found,600);
 return found;
}
// The API contract exposes entitlement through a 403 on proximity, rather than an account endpoint.
async function golfPaid(env){
 if(!env.GOLF_COURSE_API_KEY?.trim())return false;
 const cacheKey='paid-access';
 const cached=await golfCacheGet(env.DB,cacheKey);
 if(cached)return cached.paid;
 let paid=true;
 try{
  await golfUpstream(env,'/v1/proximity',{query:{latitude:-38.15,longitude:144.36,radius:1,unit:'km',limit:1}});
 }catch(error){
  if(error.status!==403)throw error;
  paid=false;
 }
 await golfCachePut(env.DB,cacheKey,{paid},300);
 return paid;
}
async function golfNearby(env,params){
 const lat=params.get('latitude'),lon=params.get('longitude');
 if(lat===null||lon===null||!lat.trim()||!lon.trim()||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||Math.abs(+lat)>90||Math.abs(+lon)>180)
  throw golfFailure(400,'A valid location is required.');
 if(!await golfPaid(env))throw golfFailure(403,'Nearby search requires GolfCourseAPI Pro or Enterprise. You can still search by name.');
 const raw=await golfUpstream(env,'/v1/proximity',{query:{latitude:+lat,longitude:+lon,radius:25,unit:'km',limit:10}});
 return {courses:(Array.isArray(raw.courses)?raw.courses:[]).filter(v=>golfIdPattern.test(v?.id??'')).map(golfSummary)};
}
async function golfImported(db,id,key){
 return db.prepare(`SELECT id,json_extract(body,'$.name') AS name FROM records
  WHERE kind='course' AND json_extract(body,'$.provider.id')=? AND json_extract(body,'$.provider.teeKey')=?`).bind(id,key).first();
}
async function golfRequest(env,data){
 const course=await golfDetail(env,golfId(data.providerId));
 const tee=golfFindTee(course,data.teeKey);
 const existing=await golfImported(env.DB,course.id,tee.key);
 if(existing)return {status:'already_imported',courseId:existing.id};
 const requested=golfClock();
 const result=await env.DB.prepare(`INSERT OR IGNORE INTO golf_course_requests
  (provider_id,tee_key,course_name,tee_name,rating_group,requested)
  SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM records WHERE kind='course'
    AND json_extract(body,'$.provider.id')=? AND json_extract(body,'$.provider.teeKey')=?)`)
  .bind(course.id,tee.key,course.courseName||course.clubName,tee.name,tee.group,requested,course.id,tee.key).run();
 if(result.meta.changes)return {status:'requested'};
 const saved=await golfImported(env.DB,course.id,tee.key);
 return saved?{status:'already_imported',courseId:saved.id}:{status:'already_requested'};
}
async function golfQueue(db){
 const {results}=await db.prepare(`SELECT id,provider_id AS providerId,tee_key AS teeKey,course_name AS courseName,
  tee_name AS teeName,rating_group AS ratingGroup,requested,status,course_id AS courseId
  FROM golf_course_requests ORDER BY status='pending' DESC,id DESC LIMIT 100`).all();
 return {requests:results};
}
async function golfResolve(db,id,me,courseId=null){
 const result=await db.prepare(`UPDATE golf_course_requests SET status=?,resolved=?,resolved_by=?,course_id=?
  WHERE id=? AND status='pending' AND (? IS NULL OR EXISTS (
   SELECT 1 FROM records WHERE id=? AND kind='course'
   AND json_extract(body,'$.provider.id')=golf_course_requests.provider_id
   AND json_extract(body,'$.provider.teeKey')=golf_course_requests.tee_key))`)
  .bind(courseId===null?'declined':'approved',golfClock(),me.id,courseId,integer(id,1,Number.MAX_SAFE_INTEGER),courseId,courseId).run();
 if(!result.meta.changes)throw golfFailure(409,'This request changed. Reopen the review queue.');
 return {saved:true};
}
function golfBaseline(tee){
 return Array.from({length:18},(_,i)=>{
  const source=tee.holes[i];
  return {par:source?.par??null,metres:source?.metres??null,si:source?.si??null};
 });
}
// The draft retains local overrides by comparing the saved course to its last provider snapshot.
function golfDraft(tee,existing){
 const baseline=golfBaseline(tee);
 const previous=existing?.provider?.baseline;
 return baseline.map((hole,index)=>Object.fromEntries(Object.entries(hole).map(([field,value])=>{
  const prior=existing?.holes?.[index]?.[field]??null;
  const overridden=existing&&(!previous||prior!==(previous[index]?.[field]??null));
  return [field,overridden?prior:value];
 })));
}
function golfCourseName(course,tee){
 const name=course.clubName&&course.clubName.toLowerCase()!==course.courseName.toLowerCase()
  ?[course.clubName,course.courseName].filter(Boolean).join(' · '):course.courseName||course.clubName;
 return [name,tee.name,tee.group==='female'?'Women':'Men'].filter(Boolean).join(' — ').slice(0,120);
}
async function golfPreview(env,data){
 const local=data.courseId==null?null:await getRecord(env.DB,'course',integer(data.courseId,1,Number.MAX_SAFE_INTEGER));
 const id=golfId(data.providerId??local?.provider?.id);
 if(local?.provider&&local.provider.id!==id)throw golfFailure(400,'This course is already linked to a different GolfCourseAPI course.');
 const course=await golfDetail(env,id,Boolean(local?.provider));
 const tee=golfFindTee(course,data.teeKey??local?.provider?.teeKey);
 if(local?.provider&&local.provider.teeKey!==tee.key)throw golfFailure(400,'Open the existing linked tee to refresh it.');
 const existing=await golfImported(env.DB,id,tee.key);
 return {course,tee,local,existing,name:local?.name??golfCourseName(course,tee),holes:golfDraft(tee,local)};
}
function golfLocalHoles(input,tee,local){
 if(tee.holeCount!==18)throw golfFailure(422,'Summer Cup round setup currently supports 18-hole tees.');
 if(!Array.isArray(input)||input.length!==18)throw golfFailure(422,'Review all 18 holes before saving.');
 const holes=input.map((h,i)=>{
  const prior=local?.holes?.[i],source=tee.holes[i];
  return {
   par:integer(h?.par,2,7),si:integer(h?.si,1,18),metres:h?.metres==null?null:integer(h.metres,1,1500),
   ...(source?.yardage!=null?{yardage:source.yardage}:{}),
   ...(source?.providerMetres!=null?{providerMetres:source.providerMetres}:{}),
   ...(prior?.latitude!=null&&prior?.longitude!=null?{latitude:prior.latitude,longitude:prior.longitude}:{})
  };
 });
 if(new Set(holes.map(h=>h.si)).size!==18)throw golfFailure(422,'Use each stroke index from 1 to 18 once.');
 return holes;
}
// Import checks both the local revision and the provider snapshot reviewed in the form.
async function golfVersion(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
async function golfSave(env,me,data){
 const db=env.DB;
 const {course,tee,local,existing}=await golfPreview(env,data);
 if(local&&local.revision!==data.revision)throw golfFailure(409,'This course changed. Reopen the preview.');
 if(existing&&existing.id!==local?.id)throw golfFailure(409,'This tee is already linked to '+existing.name+'.');
 if(data.sourceVersion!==await golfVersion(course))throw golfFailure(409,'The provider data changed. Open a new preview before saving.');
 const holes=golfLocalHoles(data.holes,tee,local);
 const now=golfClock();
 const {holes:sourceHoles,issues,ambiguous,...ratings}=tee;
 const body={name:label(data.name),holes,
  provider:{id:course.id,clubName:course.clubName,courseName:course.courseName,teeKey:tee.key,group:tee.group,teeName:tee.name,refreshedAt:now,baseline:golfBaseline(tee)},
  tee:ratings
 };
 const args=data.requestId==null?[]:[integer(data.requestId,1,Number.MAX_SAFE_INTEGER),course.id,tee.key];
 const pending=args.length?' AND EXISTS (SELECT 1 FROM golf_course_requests WHERE id=? AND provider_id=? AND tee_key=? AND status=\'pending\')':'';
 const write=local
  ?db.prepare(`UPDATE OR IGNORE records SET body=?,revision=revision+1 WHERE id=? AND kind='course' AND revision=?${pending} RETURNING id`)
   .bind(JSON.stringify(body),local.id,data.revision,...args)
  :db.prepare(`INSERT OR IGNORE INTO records(kind,body) SELECT 'course',? WHERE 1=1${pending} RETURNING id`)
   .bind(JSON.stringify(body),...args);
 const [saved]=await db.batch([
  write,
  db.prepare(`INSERT INTO golf_course_catalog(provider_id,body,refreshed) SELECT ?,?,? WHERE changes()=1
   ON CONFLICT(provider_id) DO UPDATE SET body=excluded.body,refreshed=excluded.refreshed`).bind(course.id,JSON.stringify(course),now),
  db.prepare(`UPDATE golf_course_requests SET status='approved',resolved=?,resolved_by=?,course_id=
   (SELECT id FROM records WHERE kind='course' AND json_extract(body,'$.provider.id')=? AND json_extract(body,'$.provider.teeKey')=?)
   WHERE provider_id=? AND tee_key=? AND status='pending' AND changes()=1`).bind(now,me.id,course.id,tee.key,course.id,tee.key)
 ]);
 if(!saved.results.length)throw golfFailure(409,'This course or request changed. Open a new preview and try again.');
 return {id:saved.results[0].id};
}

// Only fields writable in the OpenAPI contract are forwarded. The provider owns facility coordinates.
function golfProviderInput(input,createCourse){
 if(!input||typeof input!=='object'||Array.isArray(input))throw golfFailure(422,'Enter a course JSON object.');
 const allowed=['club_name','course_name','scorecard_url','location','tees'];
 if(Object.keys(input).some(key=>!allowed.includes(key)))throw golfFailure(422,'Use only GolfCourseAPI course fields.');
 const out={};
 for(const field of ['club_name','course_name']){
  if(createCourse||input[field]!=null)out[field]=label(input[field]);
 }
 if(input.scorecard_url!=null){
  out.scorecard_url=golfScorecardUrl(input.scorecard_url);
  if(!out.scorecard_url)throw golfFailure(422,'Enter a valid scorecard URL.');
 }
 if(input.location!=null){
  if(typeof input.location!=='object'||Array.isArray(input.location))throw golfFailure(422,'Enter a location object.');
  const addressFields=['address','city','state','country'];
  if(Object.keys(input.location).some(key=>!addressFields.includes(key)))
   throw golfFailure(422,'The provider’s latitude and longitude are read-only.');
  out.location=Object.fromEntries(addressFields.filter(key=>input.location[key]!=null).map(key=>[key,golfLabel(input.location[key])]));
 }
 if(createCourse||input.tees!=null){
  if(!input.tees||typeof input.tees!=='object'||Array.isArray(input.tees)||Object.keys(input.tees).some(key=>!golfGroups.includes(key)))
   throw golfFailure(422,'Supply tee sets under male or female.');
  out.tees={};
  for(const group of golfGroups){
   if(!Object.hasOwn(input.tees,group))continue;
   const groupTees=input.tees[group];
   if(!Array.isArray(groupTees)||groupTees.length>100)throw golfFailure(422,'Supply a list of tees for each rating group.');
   out.tees[group]=groupTees.map(tee=>{
    const name=label(tee?.tee_name);
    if(!Array.isArray(tee.holes)||![9,18].includes(tee.holes.length))throw golfFailure(422,'Each tee needs nine or 18 holes.');
    if(tee.number_of_holes!=null&&tee.number_of_holes!==tee.holes.length)throw golfFailure(422,'Check the number of holes for '+name+'.');
    const numeric=['total_yards','total_meters','par_total',...golfRatingFields];
    if(numeric.some(key=>tee[key]!=null&&golfNumber(tee[key])===null))throw golfFailure(422,'Check the numeric ratings and distances for '+name+'.');
    const holes=tee.holes.map(h=>{
     const par=integer(h?.par,2,7),handicap=integer(h?.handicap,1,tee.holes.length);
     const yardage=integer(h?.yardage,1,2000);
     return {par,handicap,yardage,...(h.meters==null?{}:{meters:integer(h.meters,1,1500)})};
    });
    if(new Set(holes.map(h=>h.handicap)).size!==holes.length)throw golfFailure(422,'Use each stroke index once for '+name+'.');
    return {tee_name:name,number_of_holes:holes.length,holes,
     ...Object.fromEntries(numeric.filter(key=>tee[key]!=null).map(key=>[key,tee[key]]))};
   });
  }
  if(!Object.values(out.tees).some(tees=>tees.length))throw golfFailure(422,'Provide at least one tee.');
 }
 if(!Object.keys(out).length)throw golfFailure(422,'Add a change before previewing.');
 return out;
}
function golfExportTee(tee){
 return {tee_name:tee.name,number_of_holes:tee.holeCount,par_total:tee.parTotal,total_yards:tee.totalYards,total_meters:tee.totalMetres,
  ...tee.ratings,holes:tee.holes.map(h=>({par:h.par,handicap:h.si,yardage:h.yardage,...(h.providerMetres!=null?{meters:h.providerMetres}:{})}))};
}
function golfExportCourse(course){
 const {latitude,longitude,...address}=course.location;
 return {club_name:course.clubName,course_name:course.courseName,
  ...(course.scorecardUrl?{scorecard_url:course.scorecardUrl}:{}),
  ...(Object.keys(address).length?{location:address}:{})};
}
async function golfProviderDraft(env,data){
 if(!await golfPaid(env))throw golfFailure(403,'Provider edits require GolfCourseAPI Pro or Enterprise.');
 if(![undefined,'create','update'].includes(data.operation))throw golfFailure(400,'Choose a provider operation.');
 const local=await getRecord(env.DB,'course',integer(data.courseId,1,Number.MAX_SAFE_INTEGER));
 if(data.operation==='update'){
  if(!local.provider?.id)throw golfFailure(422,'Link this course to GolfCourseAPI before updating the provider.');
  const course=await golfDetail(env,local.provider.id,true);
  const tees=Object.fromEntries(golfGroups.map(group=>[group,course.tees.filter(tee=>tee.group===group).map(golfExportTee)]));
  return {operation:'update',localId:local.id,providerId:course.id,payload:golfExportCourse(course),tees};
 }
 if(local.provider)throw golfFailure(409,'This course is already linked to GolfCourseAPI.');
 const tee={
  tee_name:local.tee?.name??'Club',
  number_of_holes:local.holes.length,
  par_total:local.holes.reduce((sum,h)=>sum+h.par,0),
  holes:local.holes.map(h=>({par:h.par,handicap:h.si,yardage:h.yardage??(h.metres==null?null:Math.round(h.metres/0.9144)),
   ...(h.metres==null?{}:{meters:h.metres})}))
 };
 return {operation:'create',localId:local.id,payload:{club_name:local.name,course_name:local.name,tees:{[local.tee?.group??'male']:[tee]}}};
}
// The short-lived preview is actor-bound, exact and consumed once before an external write.
async function golfProviderReview(env,me,data,latestCourse=null){
 if(!await golfPaid(env))throw golfFailure(403,'Provider edits require GolfCourseAPI Pro or Enterprise.');
 const local=await getRecord(env.DB,'course',integer(data.courseId,1,Number.MAX_SAFE_INTEGER));
 if(data.operation!=='create'&&data.operation!=='update')throw golfFailure(422,'Choose a provider operation.');
 const update=data.operation==='update';
 if(update!==Boolean(local.provider?.id))throw golfFailure(409,'The course linkage changed. Reopen the provider editor.');
 const payload=golfProviderInput(data.payload,!update);
 const providerId=update?golfId(local.provider.id):null;
 const before=update?(latestCourse??await golfDetail(env,providerId,true)):null;
 const preview={operation:data.operation,localId:local.id,admin:me.id,providerId,payload,
  version:before?await golfVersion(before):null};
 const token=crypto.randomUUID();
 await golfCachePut(env.DB,'review:'+token,preview,600);
 return {token,operation:preview.operation,providerId,payload,replaceTees:update&&Boolean(payload.tees),
  before:before?{...golfExportCourse(before),...(payload.tees?{tees:Object.fromEntries(golfGroups.map(group=>[group,before.tees.filter(t=>t.group===group).map(golfExportTee)]))}:{})}:null};
}
async function golfProviderApply(env,me,data){
 if(!await golfPaid(env))throw golfFailure(403,'Provider edits require GolfCourseAPI Pro or Enterprise.');
 if(typeof data.token!=='string'||!/^[0-9a-f-]{36}$/.test(data.token))throw golfFailure(400,'Open a provider preview first.');
 const row=await env.DB.prepare(`DELETE FROM golf_course_cache WHERE key=? AND expires>? AND json_extract(body,'$.admin')=? RETURNING body`)
  .bind('review:'+data.token,golfClock(),me.id).first();
 if(!row)throw golfFailure(409,'This confirmation expired or was already used. Open a fresh preview.');
 const review=JSON.parse(row.body);
 const local=await getRecord(env.DB,'course',review.localId);
 if((local.provider?.id??null)!==review.providerId)throw golfFailure(409,'The course linkage changed. Reopen the provider editor.');
 const update=review.operation==='update';
 const path=update?'/v1/courses/'+golfId(review.providerId):'/v1/courses';
 const conflict=async actual=>({conflict:true,review:await golfProviderReview(env,me,
  {operation:'update',courseId:review.localId,payload:review.payload},actual)});
 if(update){
  const latest=await golfDetail(env,review.providerId,true);
  if(review.version!==await golfVersion(latest))return conflict(latest);
 }
 let result;
 try{result=await golfUpstream(env,path,{method:update?'PATCH':'POST',body:review.payload});}
 catch(error){
  if(update&&error.status===409)return conflict(await golfDetail(env,review.providerId,true));
  if(!update&&(error.status===503||error.status===502))
   throw golfFailure(502,'GolfCourseAPI did not confirm creation. Search for the course before attempting another create.');
  throw error;
 }
 const course=golfCourse(result.course??result);
 return {saved:true,providerId:course.id,course};
}

async function golfAdmin(db,request){
 const subject=request.headers.get('oai-authenticated-user-id');
 const email=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
 const me=subject&&email?await currentPlayer(db,subject,email):null;
 if(me?.active!==1||!me.admin)throw golfFailure(403,'Administrator access required.');
 return me;
}
async function golfRoute(request,env){
 try{
  const url=new URL(request.url),op=url.searchParams.get('op');
  if(request.method==='GET'){
   if(op==='requests'){
    await golfAdmin(env.DB,request);
    return response(await golfQueue(env.DB));
   }
   await golfPublicBudget(env.DB,request);
   if(op==='access')return response({configured:Boolean(env.GOLF_COURSE_API_KEY?.trim()),paid:await golfPaid(env).catch(()=>false)});
   if(op==='search')return response(await golfSearch(env,url.searchParams.get('q')));
   if(op==='nearby')return response(await golfNearby(env,url.searchParams));
   if(op==='details'){
    const course=await golfDetail(env,golfId(url.searchParams.get('id')));
    const duplicate=await env.DB.prepare(`SELECT json_extract(body,'$.provider.teeKey') AS teeKey FROM records
     WHERE kind='course' AND json_extract(body,'$.provider.id')=?`).bind(course.id).all();
    return response({course,imported:duplicate.results.map(x=>x.teeKey)});
   }
  }
  if(request.method==='POST'){
   if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)throw golfFailure(403,'Invalid request origin.');
   if(!request.headers.get('Content-Type')?.startsWith('application/json'))throw golfFailure(400,'Expected JSON.');
   const body=await request.text();
   if(body.length>=160000)throw golfFailure(413,'This course request is too large.');
   const data=JSON.parse(body);
   if(op==='request'){
    await golfPublicBudget(env.DB,request);
    return response(await golfRequest(env,data));
   }
   const me=await golfAdmin(env.DB,request);
   if(op==='decline')return response(await golfResolve(env.DB,data.requestId,me));
   if(op==='approve-existing')return response(await golfResolve(env.DB,data.requestId,me,integer(data.courseId,1,Number.MAX_SAFE_INTEGER)));
   if(op==='preview'){
    const preview=await golfPreview(env,data);
    return response({...preview,sourceVersion:await golfVersion(preview.course)});
   }
   if(op==='save')return response(await golfSave(env,me,data));
   if(op==='provider-draft')return response(await golfProviderDraft(env,data));
   if(op==='provider-review')return response(await golfProviderReview(env,me,data));
   if(op==='provider-apply')return response(await golfProviderApply(env,me,data));
  }
  return response({error:'Course operation not found.'},404);
 }catch(error){
  return response({error:error.message?.includes('D1_')?'Course data is temporarily unavailable.':error.message||'Course request failed.'},error.status??400);
 }
}

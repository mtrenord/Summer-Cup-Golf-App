'use strict';
// Course dialogs work in the public shell and reuse the existing club admin views and browser helpers.
async function courseApi(op,data,query={}){
 const params=new URLSearchParams({op,...query});
 const response=await fetch('/course-api?'+params,data===undefined?{cache:'no-store'}:{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
 });
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Course request failed.');
 return result;
}
function courseCommand(label,command,index='',primary=false){
 return '<button type="button" data-course-command="'+command+'" data-index="'+esc(index)+'"'+
  (primary?' class="primary"':'')+'>'+esc(label)+'</button>';
}
function courseLocation(location){
 return [location.city,location.state,location.country].filter(Boolean).join(', ')||location.address||'Location unavailable';
}
function courseCaption(course){
 return [course.clubName,course.courseName].filter((name,index,names)=>name&&names.indexOf(name)===index).join(' · ');
}
function courseRatings(tee){
 const names={
  course_rating:'Course rating',slope_rating:'Slope',bogey_rating:'Bogey rating',
  front_course_rating:'Front course',front_slope_rating:'Front slope',front_bogey_rating:'Front bogey',
  back_course_rating:'Back course',back_slope_rating:'Back slope',back_bogey_rating:'Back bogey'
 };
 return Object.entries(tee.ratings).map(([key,value])=>names[key]+' '+value).join(' · ');
}
function courseTeePreview(tee){
 const rows=tee.holes.map((h,i)=>row([i+1,h.par??'—',h.si??'—',h.metres??'—',h.yardage??'—'])).join('');
 return '<p>'+esc([tee.holeCount+' holes',tee.parTotal==null?'':'Par '+tee.parTotal,
  tee.totalMetres==null?'':tee.totalMetres+' m',tee.totalYards==null?'':tee.totalYards+' yd'].filter(Boolean).join(' · '))+
  '</p>'+(Object.keys(tee.ratings).length?'<p>'+esc(courseRatings(tee))+'</p>':'')+
  (tee.issues.length?'<p>'+esc(tee.issues.join(' '))+'</p>':'')+
  '<details><summary>Hole data</summary>'+table(['Hole','Par','Index','Metres','Yards'],rows)+'</details>';
}
function courseDraftRows(preview,useProvider=false){
 const source=preview.tee.holes;
 return preview.holes.map((h,i)=>{
  const api=source[i]??{},old=preview.local?.holes[i];
  const field=(key,title,low,high)=>'<input type="number" name="'+key+i+'" aria-label="Hole '+(i+1)+' '+title+
   '" value="'+esc(useProvider?(api[key]??''):(h[key]??''))+'" min="'+low+'" max="'+high+'"'+(key==='metres'?'':' required')+'>';
  const values=entry=>entry?esc([entry.par??'—',entry.si??'—',entry.metres??'—'].join(' / ')):'—';
  return row([i+1,values(old),values(source[i]),field('par','par',2,7),field('si','stroke index',1,18),field('metres','metres',1,1500)]);
 }).join('');
}
function courseJson(value){return esc(JSON.stringify(value,null,2));}

// Own the dialog's temporary navigation, preview and busy state without modifying a scorecard.
function openCourseTools(mode='search',localId=null){
 const managing=Boolean(state&&!state.registration&&admin());
 const dialog=document.createElement('dialog');
 dialog.className='course-dialog';
 dialog.setAttribute('aria-labelledby','course-dialog-title');
 dialog.innerHTML='<div class="course-dialog-head"><h2 id="course-dialog-title"></h2>'+courseCommand('Close','close')+
  '</div><p role="status" class="course-dialog-status"></p><div class="course-dialog-content"></div>';
 const heading=dialog.querySelector('h2'),content=dialog.querySelector('.course-dialog-content'),status=dialog.querySelector('[role=status]');
 let access={configured:false,paid:false},query='',results=[],detail=null,queue=[],request=null,preview=null,selectedTee=null,
  providerDraft=null,providerReview=null,busy=false,useProvider=false;
 const setStatus=message=>{status.textContent=message;};
 const selectCourse=(entry)=>courseCommand('View tees','details',entry);
 const show=next=>{
  mode=next;
  heading.textContent={
   search:localId?'Find a GolfCourseAPI match':'Find or request a course',
   details:'GolfCourseAPI course',queue:'Course requests',preview:'Review course data',
   'provider-draft':'Edit GolfCourseAPI data','provider-review':'Confirm GolfCourseAPI changes'
  }[mode];
  if(mode==='search'){
   content.innerHTML='<form data-course-form="search"><label>Club or course name<input type="search" name="q" minlength="2" maxlength="100" required value="'+esc(query)+'"></label>'+
    '<div class="row"><button class="primary">Search</button>'+(access.paid?courseCommand('Find courses near me','nearby'):'')+'</div></form>'+
    results.map((course,i)=>section(courseCaption(course),'<p>'+esc(courseLocation(course.location))+'</p><p>'+
      esc('Men’s tees '+course.teeCounts.male+' · Women’s tees '+course.teeCounts.female+(course.distance==null?'':' · '+course.distance+' km'))+
      '</p>'+selectCourse(i))).join('');
  }
  if(mode==='details'){
   const {course,imported}=detail;
   content.innerHTML=courseCommand(request?'Back to requests':'Back to search','back')+
    '<h3>'+esc(courseCaption(course))+'</h3><p>'+esc(courseLocation(course.location))+'</p>'+
    (course.scorecardUrl?'<p><a href="'+esc(course.scorecardUrl)+'" target="_blank" rel="noopener noreferrer">Provider scorecard</a></p>':'')+
    (course.tees.length?course.tees.map((tee,index)=>{
     const exists=imported.includes(tee.key);
     return section(tee.name+' · '+(tee.group==='female'?'Women’s rating':'Men’s rating'),
      courseTeePreview(tee)+(exists?'<p>Already in Summer Cup.</p>':'')+
      '<div class="row">'+
      (exists&&request?courseCommand('Review existing course','import',index,true):'')+
      (!exists&&!tee.ambiguous&&tee.name?
       (!localId?courseCommand('Request this tee','request',index):'')+
       (managing?courseCommand(localId?'Review link':'Review import','import',index,true):''):'')+'</div>');
    }).join(''):'<p>No tees are available for this course.</p>');
  }
  if(mode==='queue'){
   content.innerHTML=courseCommand('Search and import','new-search','',true)+(queue.length?queue.map((item,index)=>
    section(item.courseName, '<p>'+esc(item.teeName+' · '+item.ratingGroup+' · '+item.status)+'</p>'+
     (item.status==='pending'?'<div class="row">'+courseCommand('Review request','review-request',index,true)+courseCommand('Decline','decline',index)+'</div>':''))).join('')
    :'<p>No course requests yet.</p>');
  }
  if(mode==='preview'){
   const {course,tee,local,existing}=preview;
   const duplicate=existing&&existing.id!==local?.id;
   const linkTargets=request&&!existing&&tee.holeCount===18?state.courses.filter(entry=>!entry.provider):[];
   const chooseTarget=linkTargets.length?'<form data-course-form="link-request">'+
    '<label>Link to an existing manual course<select name="courseId">'+
    '<option value="">Import as a new course</option>'+
    linkTargets.map(entry=>'<option value="'+entry.id+'"'+(entry.id===local?.id?' selected':'')+'>'+esc(entry.name)+'</option>').join('')+
    '</select></label><button>Review selected course</button></form>':'';
   content.innerHTML=courseCommand('Back','preview-back')+'<h3>'+esc(courseCaption(course)+' · '+tee.name)+'</h3>'+
    courseTeePreview(tee)+chooseTarget+
    (duplicate?'<p>Already linked to '+esc(existing.name)+'.</p>'+(request?courseCommand('Approve using existing course','approve-existing','',true):''):
    tee.holeCount!==18?'<p>This tee can be previewed. Round setup currently supports 18-hole tees.</p>':
    '<form data-course-form="save"><label>Summer Cup course name<input name="name" maxlength="120" required value="'+esc(preview.name)+'"></label>'+
    '<p>Current and API values are shown as par / stroke index / metres. Review the editable values before saving. Existing green coordinates are kept.</p>'+
    (local?courseCommand('Use API values','use-api'):'')+
    table(['Hole','Current','API','Par','Index','Metres'],courseDraftRows(preview,useProvider))+
    '<button class="primary">'+(request?'Approve and save':local?'Save course':'Import tee')+'</button></form>');
  }
  if(mode==='provider-draft'){
   content.innerHTML='<p>Edit the GolfCourseAPI fields and review the exact request before sending.</p>'+
    (providerDraft.tees?courseCommand('Include full tee set','include-tees'):'')+
    '<form data-course-form="provider-review"><label>Course JSON<textarea name="payload" rows="16" required spellcheck="false">'+
    courseJson(providerDraft.payload)+'</textarea></label><button class="primary">Preview provider request</button></form>';
  }
  if(mode==='provider-review'){
   content.innerHTML='<p>'+esc(providerReview.operation==='create'?'Create a new course in GolfCourseAPI.':'Update course '+providerReview.providerId+' in GolfCourseAPI.')+'</p>'+
    (providerReview.replaceTees?'<p><strong>This replaces the provider’s full tee set.</strong></p>':'')+
    (providerReview.before?'<details><summary>Current provider data</summary><pre>'+courseJson(providerReview.before)+'</pre></details>':'')+
    '<h3>Exact request</h3><pre>'+courseJson(providerReview.payload)+'</pre><div class="row">'+courseCommand('Back to edit','provider-back')+
    courseCommand('Confirm and send','provider-confirm','',true)+'</div>';
  }
 };
 const run=async work=>{
  if(busy||!dialog.open)return;
  busy=true;setStatus('Loading…');
  try{await work();}
  catch(error){if(dialog.open)setStatus(error.message);}
  finally{busy=false;}
 };
 const loadQueue=async()=>{
  queue=(await courseApi('requests')).requests;request=null;selectedTee=null;setStatus('');show('queue');
 };
 const loadDetail=async(id)=>{
  detail=await courseApi('details',undefined,{id});setStatus('');show('details');
 };
 const loadPreview=async(id,key,targetId=localId)=>{
  preview=await courseApi('preview',{providerId:id,teeKey:key,courseId:targetId});useProvider=false;setStatus('');show('preview');
 };
 async function runSearch(q){
  query=q.trim();
  results=(await courseApi('search',undefined,{q:query})).courses;
  setStatus(results.length?'':'No courses found. Try a different club or course name.');show('search');
 }
 async function near(){
  if(!navigator.geolocation)throw Error('Location is unavailable. You can still search by name.');
  const position=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,
   ()=>reject(Error('Location is unavailable. You can still search by name.')),{timeout:10000,maximumAge:60000}));
  results=(await courseApi('nearby',undefined,{latitude:position.coords.latitude,longitude:position.coords.longitude})).courses;
  setStatus(results.length?'':'No nearby courses found. You can still search by name.');show('search');
 }
 dialog.addEventListener('click',event=>{
  const button=event.target.closest('[data-course-command]');
  if(!button||!dialog.contains(button))return;
  const command=button.dataset.courseCommand,index=Number(button.dataset.index);
  if(command==='close'){dialog.close();return;}
  if(busy)return;
  if(command==='back'){if(request)run(loadQueue);else{setStatus('');show('search');}return;}
  if(command==='new-search'){request=null;setStatus('');show('search');return;}
  if(command==='preview-back'){if(request)run(loadQueue);else{setStatus('');show(detail?'details':'search');}return;}
  if(command==='use-api'){
   const name=content.querySelector('[name=name]')?.value;
   if(name!==undefined)preview.name=name;
   useProvider=true;show('preview');return;
  }
  if(command==='include-tees'){
   const field=content.querySelector('textarea');
   try{const payload=JSON.parse(field.value);payload.tees=providerDraft.tees;field.value=JSON.stringify(payload,null,2);}
   catch{setStatus('Correct the course JSON before including tees.');}
   return;
  }
  if(command==='provider-back'){
   providerDraft.payload=providerReview.payload;setStatus('');show('provider-draft');return;
  }
  if(command==='details')run(()=>loadDetail(results[index].id));
  if(command==='nearby')run(near);
  if(command==='review-request')run(async()=>{
   request=queue[index];selectedTee=request.teeKey;
   await loadPreview(request.providerId,request.teeKey);
  });
  if(command==='decline')run(async()=>{
   await courseApi('decline',{requestId:queue[index].id});await loadQueue();setStatus('Course request declined.');
  });
  if(command==='request')run(async()=>{
   const result=await courseApi('request',{providerId:detail.course.id,teeKey:detail.course.tees[index].key});
   setStatus({requested:'Course requested. A club administrator will review it.',already_requested:'This tee has already been requested.',
    already_imported:'This tee is already available in Summer Cup.'}[result.status]);
  });
  if(command==='import')run(async()=>{
   selectedTee=detail.course.tees[index].key;await loadPreview(detail.course.id,selectedTee);
  });
  if(command==='approve-existing')run(async()=>{
   await courseApi('approve-existing',{requestId:request.id,courseId:preview.existing.id});
   await loadQueue();setStatus('Approved using the existing course.');
  });
  if(command==='provider-confirm')run(async()=>{
   const result=await courseApi('provider-apply',{token:providerReview.token});
   if(result.conflict){providerReview=result.review;show('provider-review');setStatus('The provider course changed. Review the updated comparison before sending.');return;}
   setStatus('GolfCourseAPI saved course '+result.providerId+'.');
   content.innerHTML=courseCommand('Close','close','',true);
  });
 });
 dialog.addEventListener('submit',event=>{
  event.preventDefault();event.stopPropagation();
  const fields=new FormData(event.target);
  const which=event.target.dataset.courseForm;
  if(which==='search')run(()=>runSearch(fields.get('q')));
  if(which==='link-request')run(()=>loadPreview(request.providerId,request.teeKey,Number(fields.get('courseId'))||null));
  if(which==='save')run(async()=>{
   const holes=Array.from({length:18},(_,i)=>({
    par:Number(fields.get('par'+i)),si:Number(fields.get('si'+i)),
    metres:fields.get('metres'+i)===''?null:Number(fields.get('metres'+i))
   }));
   await courseApi('save',{providerId:preview.course.id,teeKey:preview.tee.key,courseId:preview.local?.id,
    revision:preview.local?.revision,requestId:request?.id,sourceVersion:preview.sourceVersion,name:fields.get('name'),holes});
   await refresh(true);
   if(request){await loadQueue();setStatus('Request approved and course saved.');}
   else if(localId){
    if(editing?.record?.id===localId)editing.record=state.courses.find(c=>c.id===localId);
    draw();setStatus('Course saved.');content.innerHTML=courseCommand('Close','close','',true);
   }else{await loadDetail(preview.course.id);setStatus('Course imported.');}
  });
  if(which==='provider-review')run(async()=>{
   let payload;
   try{payload=JSON.parse(fields.get('payload'));}
   catch{throw Error('Enter valid JSON before previewing.');}
   providerReview=await courseApi('provider-review',{operation:providerDraft.operation,courseId:localId,payload});
   setStatus('');show('provider-review');
  });
 });
 dialog.onclose=()=>dialog.remove();
 document.body.append(dialog);
 const initial=mode;
 show(['search','queue'].includes(mode)?mode:'search');
 dialog.showModal();
 courseApi('access').then(result=>{
  access=result;
  if(!dialog.open||mode!=='search')return;
  if(access.paid&&!content.querySelector('[data-course-command="nearby"]')){
   content.querySelector('[data-course-form="search"] .row').insertAdjacentHTML('beforeend',courseCommand('Find courses near me','nearby'));
  }
  if(!access.configured&&!busy&&!status.textContent)setStatus('GolfCourseAPI is not configured. Ask a club administrator to connect it.');
 }).catch(()=>{});
 if(initial==='search')return;
 run(async()=>{
  if(initial==='queue'){await loadQueue();return;}
  if(initial==='refresh'){await loadPreview(null,null);return;}
  if(initial==='provider-create'||initial==='provider-update'){
   providerDraft=await courseApi('provider-draft',{courseId:localId,operation:initial==='provider-create'?'create':'update'});
   setStatus('');show('provider-draft');return;
  }
 });
}

// Discover paid controls after the editor renders. The server also checks every upstream write.
async function showCourseProviderActions(id,linked){
 try{
  const access=await courseApi('access');
  const actions=$('course-provider-'+id);
  if(actions&&access.paid){
   actions.innerHTML=button(linked?'Update in GolfCourseAPI':'Create in GolfCourseAPI',
    'openCourseTools("provider-'+(linked?'update':'create')+'",'+id+')');
  }
 }catch{}
}

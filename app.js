'use strict';
const $ = id => document.getElementById(id);
const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let statusReview, editing, profilePlayer, cardFromScoring=false;
let state, page='Rounds', rid, pid, hole=1, sid, selectedHistory, pending=false, online=true, serial=0;
const nameOf = id => state.players.find(p=>p.id==id)?.name || '';
const round = () => state.rounds.find(r=>r.id===rid);
const card = () => round().cards[pid];
const today = r => new Date(r.stamp*1000).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'});
const button = (text,action,cls='',disabled=false) => '<button type="button" class="'+cls+'" onclick="'+esc(action)+'" '+(disabled?'disabled':'')+'>'+esc(text)+'</button>';
const section = (heading,content) => '<section><h2>'+esc(heading)+'</h2>'+content+'</section>';
const options = (list,chosen) => list.map(x=>'<option value="'+x.id+'" '+(x.id==chosen?'selected':'')+'>'+esc(x.name)+'</option>').join('');
function note(msg){
 $('alert-message').textContent=msg;
 $('alert-dismiss').hidden=!msg;
}
function dismissMessage(){
 if(document.activeElement===$('alert-dismiss'))$('app').focus({preventScroll:true});
 note('');
}
const admin = () => state.players.find(x=>x.id===state.me).admin;
const manager = r => admin() || r.creator===state.me;
function input(text,key,type='text',value='',extra='') {
 return '<label>'+esc(text)+'<input name="'+key+'" type="'+type+'" value="'+esc(value)+'" '+extra+' required></label>';
}
function form(id,body,submit) {return '<form id="'+id+'">'+body+'<button class="primary">'+esc(submit)+'</button></form>';}
function table(head,rows){return '<div class="scroll"><table><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>';}
function row(cells,cls=''){return '<tr class="'+cls+'">'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>';}
async function api(path,body){
 const res=await fetch(path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await res.json();
 if(res.status===401){state=null;loginView();throw Error('Sign in to continue.');}
 if(!res.ok)throw Error(data.error||'Request failed.');
 return data;
}
function loginView(){
 $('menu').hidden=true; $('menu').open=false;
 $('who').textContent='';$('nav').innerHTML='';
 $('app').innerHTML='<h1>Club sign in</h1>'+section('Player access','<p>Sign in to access your player profile or request club registration.</p><a href="/signin-with-chatgpt?return_to=%2F" target="_top">Sign in with ChatGPT</a>');
}
function registrationView(){
 $('menu').hidden=true;$('menu').open=false;$('nav').innerHTML='';$('who').textContent='';
 if(state.registration==='inactive')return '<h1>Player account inactive</h1>'+section('Player access',
  '<p>Ask a club administrator to reactivate your account.</p>'+button('Sign out','logout()'));
 const email=esc(state.email);
 const registerButton=button('Register now',"go('Register')");
 if(state.registration==='pending')return '<h1>Registration pending approval</h1>'+section('Request received',`<p>A club administrator will review your request for ${email}. Once approved, open or refresh the app to see your rounds.</p>`);
 if(page==='Register')return '<h1>Player registration</h1>'+section('Your details',form('register',
  '<label>ChatGPT email<input type="email" readonly value="'+email+'"></label>'+
  input('Display name','name','text','','maxlength="120"')+input('Social playing handicap','hcp','number','','min="-18" max="54" step="1"'),
  'Submit registration request'))+button('Cancel',"go('Rounds')");
 if(page==='Registration dismissed')return '<h1>Summer Cup</h1>'+section('Player access','<p>You can request registration whenever you’re ready.</p>'+registerButton);
 return '<h1>Would you like to register for the Summer Cup?</h1>'+section('Player access',`<p>You’re signed in as ${email}, but you’re not registered as a Summer Cup player. Would you like to enter your details and request access? A club administrator will review your request.</p>`+
  '<div class="row">'+registerButton+button('Not now',"go('Registration dismissed')")+'</div>');
}
function registrationsView(){
 if(!admin())return roundsView();
 const items=state.registrations.map(r=>section(r.name,`<p>${esc(r.email)}</p><p>Social handicap ${r.hcp} · Submitted ${today({stamp:r.submitted})}</p>`+
  button('Approve',"send({action:'approveRegistration',id:"+r.id+"},()=>note('Registration approved.'))",'primary'))).join('');
 return '<h1>Pending registrations</h1>'+(items||section('Requests','<p>No registrations awaiting approval.</p>'))+button('Back to administration',"go('Admin')");
}
async function refresh(force=false){
 const req=++serial, next=await api('/state');
 if(req!==serial)return;
 const changed=JSON.stringify(next)!==JSON.stringify(state), recovered=!online;
 if(state?.registration && !next.registration){page='Rounds';note('');}
 if(state&&!state.registration&&next.registration==='inactive')document.querySelector('dialog[open]')?.close();
 online=true;state=next;
 if(recovered)note('Connected. Latest saved scores loaded.');
 if(force||recovered||changed && (next.registration||['Pending registrations','Rounds','Score','Card','Round board','Season','History'].includes(page))) draw();
}
async function send(d,done){
 if(pending){note('Saving the previous change. Please try again in a moment.');return;}
 pending=true; ++serial;
 try{const out=await api('/action',d);note('');if(done)done(out);await refresh(true);}
 catch(e){note(e.message);try{await refresh(true);}catch{offline();}}
 finally{pending=false;}
}
function offline(){
 if(!online)return;
 online=false;
 note('Connection unavailable. Scoring is paused until saved scores can be checked.');
 if(state && ['Score','Confirm status'].includes(page))draw();
}
function closeMenu(){
 const menu=$('menu');
 if(menu.open){menu.open=false;menu.querySelector('summary').focus();}
}
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeMenu();});
document.addEventListener('click',event=>{
 const menu=$('menu');
 if(menu.open&&!menu.contains(event.target))menu.open=false;
});
function go(next){
 closeMenu();
 cardFromScoring=page==='Score'&&next==='Card';
 page=next;draw();window.scrollTo(0,0);
 if(cardFromScoring)$('scorecard-heading').focus();
}
function openRound(id,player,view){rid=id;pid=player;hole=round().start;go(view);}
function moveHole(amount){hole=(hole-1+amount+18)%18+1;draw();}
function shots(hcp,si){return hcp>=0?Math.floor(hcp/18)+(si<=hcp%18?1:0):-(Math.floor(-hcp/18)+(si>18-(-hcp%18)?1:0));}
function result(r,c,n){
 const s=c.scores[n], h=r.course.holes[n-1];if(!s)return null;
 if(s.raw==='P')return {raw:'P',adj:'P',points:0};
 const adj=Math.max(1,s.raw-s.flags.length);
 return {raw:s.raw,adj,points:Math.max(0,2+h.par+shots(c.hcp,h.si)-adj)};
}
function holePointsDisplay(value){
 if(value?.points===0)return '<span role="img" aria-label="0 Stableford points">💩</span>';
 return value?.points??'—';
}
function totals(r,c,lo=1,hi=18){
 const t={raw:0,adj:0,points:0,played:0,pick:false};
 for(let n=lo;n<=hi;n++){const v=result(r,c,n);if(!v)continue;t.played++;t.points+=v.points;if(v.raw==='P')t.pick=true;else{t.raw+=v.raw;t.adj+=v.adj;}}
 return t;
}
const strokes=(t,key)=>t[key]+(t.pick?' (partial)':'');
function draw(){
 if(!state)return loginView();
 if(state.registration){$('app').innerHTML=registrationView();return;}
 $('menu').hidden=false;
 $('who').textContent=nameOf(state.me);
 const tabs=['Rounds','Season','History','Profile',...(admin()?['Admin']:[]),'Help'];
 $('nav').innerHTML=tabs.map(t=>button(t,"go('"+t+"')",page===t?'current':'')).join('');
 const views={'Pending registrations':registrationsView,'Help':helpView,'Rounds':roundsView,'Confirm status':statusView,'Edit record':editView,'New round':setupView,'Score':scoreView,'Card':cardView,'Round board':boardView,'Season':seasonView,'History':historyView,'Admin':adminView,'Profile':profileView,'Edit player profile':profileView};
 if(page!=='History')historyPanels.clear();
 else for(const panel of document.querySelectorAll('.history-panel')){
  const list=panel.querySelector('.history-list');
  historyPanels.set(panel.id,{open:panel.open,top:list.scrollTop,left:list.scrollLeft});
 }
 $('app').innerHTML=views[page]();
 if(page==='History')sizeHistoryLists();
 if(page==='History')for(const [id,saved] of historyPanels){
  const list=$(id)?.querySelector('.history-list');
  if(list){list.scrollTop=saved.top;list.scrollLeft=saved.left;}
 }
}
function helpView(){
 const topic=(title,body)=>`<details><summary>${title}</summary>${body}</details>`;
 const playerHelp=[
  topic('Sign in and update your profile', `<p>Sign in with your ChatGPT account. If prompted, select <b>Register now</b>, enter your display name and social playing handicap, and submit your request. <b>Not now</b> lets you return later. Once a club administrator approves your request, reopen the app to see Rounds.</p>
   <p>Open <b>☰ → Profile</b>, edit your display name and social playing handicap, then tap <b>Save profile</b>. The handicap is used when setting up future rounds. Existing cards keep their round handicap.</p>`),
  topic('Start, join or resume a round', `<p>Tap <b>Summer Cup</b> in the top-left to open <b>Rounds</b>.</p>
   <ul><li><b>Start a group.</b> Select <b>Create round</b>. The app preselects the club’s default course and season. Barwon Valley Blue and White are separate courses, so check the tee colour before starting. If no default course is set, choose one. You can change the course or season for this round. Choose the starting hole, then tick the players and check their round handicaps. Select <b>Start round</b>.</li>
   <li><b>Join the group.</b> Players selected during setup join automatically with their assigned round handicap. Other registered players can tap <b>Join round</b> under <b>Rounds → Active rounds</b> while the round is open and use their current profile handicap.</li>
   <li><b>Return to scoring.</b> Choose <b>Resume scoring</b> from the round list. The arrows move between holes. Tap the hole number or <b>Total points</b> to open the selected player’s scorecard. Choose <b>Back to scoring</b> to return to the same player and hole, or tap a hole in an editable scorecard to jump there.</li></ul>`),
  topic('Enter strokes and read hole points', `<p>Check the hole number, then tap the <b>Par</b> button to record the par shown on it or use <b>−</b> and <b>+</b> to set your actual strokes. On a blank hole, the first tap on + records one over par and − records one under. Each change saves automatically. If you lose your connection, scoring pauses until the app can check the saved card.</p>
   <p><b>Shots</b> is your handicap allowance for this hole. Tap <b>ⓘ</b> beside it to see the hole’s stroke index, then tap <b>Close</b> to return to scoring. Matching par after novelty and handicap adjustments earns 2 Stableford points. Each stroke better earns one more point, and each stroke worse earns one fewer, down to zero.</p>
   <ul><li><b>💩</b> means a scored hole worth zero points. It counts as a hole played.</li><li><b>Pick up</b> records a P and zero points. Stroke totals are shown as partial.</li><li><b>Clear score</b> returns the hole to a dash (—). An unscored hole contributes neither points nor a hole played.</li></ul>`),
  topic('Measure distance to the green', `<p>When the selected hole has green coordinates, tap <b>Distance</b> beside <b>Pick up</b> and allow location access. The overlay shows the distance to the centre of the green in metres and updates as your device reports a new location. Tap <b>×</b> or press <b>Escape</b> to stop updates and return to scoring. If the app can’t get a reading, the overlay shows a message.</p>`),
  topic('Apply a novelty', `<p>Enter your actual strokes first, then tap the novelty on the scoring screen. A selected novelty has a filled button with an inset outline. Tap it again to remove it. A lock means the novelty was already used on another hole. The adjusted score is your actual strokes minus one for each selected novelty, with a minimum of one.</p>
   <ul><li><b>Asterisk</b> may be used once on holes 1–9 and once on holes 10–18.</li><li><b>Par 3 Driver</b> may be used once per round on a par 3.</li><li><b>Lefty/Righty</b> may be used once per round.</li></ul><p>Novelties are unavailable on a pick-up.</p>`),
  topic('Score for another player and finish their card', `<ol>
   <li>On <b>Rounds → Active rounds</b>, join the group if needed, then tap <b>Resume scoring</b>.</li>
   <li>Tap the player’s name on the scoring screen to select a player in your group. Switching players keeps the current hole selected. Each card keeps its own round handicap, scores and points.</li>
   <li>Tap <b>Par</b> or adjust the strokes with <b>+</b> and <b>−</b>. Use <b>Pick up</b> if they picked up. Each change saves to the selected card. Use the arrows to move to another hole.</li>
   <li>Once the selected player has at least one scored hole, tap their finish button, for example <b>Finish Benny’s card</b>. Review the player, points and unscored holes, then tap <b>Finish card</b> to confirm.</li>
   </ol><p>While the round is open, you can still score for players with active cards after finishing your own. Open the round leaderboard and choose <b>Open scoring</b>.</p>`),
  topic('Finish, withdraw or correct a card', `<p>Tap the hole number or <b>Total points</b> to review your scorecard. From the scoring screen, choose <b>Finish my card</b>, check the points and any unscored holes, then confirm <b>Finish card</b>. You can finish after at least one scored hole.</p>
   <p>To withdraw your active card, open the round leaderboard and choose <b>Manage participation</b>, then <b>Withdraw</b> beside your name. Withdrawn cards contribute no points or holes to the season standings.</p>
   <p>For a correction after finishing, ask the round creator or a club admin. They can open your card from the leaderboard, select the hole, change its score and enter the reason.</p>`),
  topic('Read leaderboards and find past rounds', `<p><b>Live leaderboard</b> ranks players by total round points. Tap a player’s name to see their card. A finished card counts towards the season as soon as it’s confirmed, even while the round is still open.</p>
   <p>The leaderboard below <b>Active rounds</b> shows the default season. Select <b>View full standings</b> for details or open <b>☰ → Season</b> to choose another season.</p>
   <p><b>☰ → Season</b> ranks players by points per scored hole across their finished cards. For example, 12 points across 6 scored holes gives 2.00 points per hole. A zero-point hole counts in the six. The eligibility rule above the table tells you how many qualifying rounds you need and the minimum holes per qualifying round.</p>
   <p>Under <b>☰ → History</b>, open <b>My finished rounds</b> to see your own finished cards, or <b>Final round leaderboards</b> to see closed rounds.</p>`),
  topic('Dismiss messages', `<p>Tap <b>×</b> beside a message to dismiss it and stay on the same screen. You can also focus <b>Dismiss message</b> with the keyboard and press <b>Enter</b> or <b>Space</b>. If the app is offline, scoring resumes when it reconnects and loads the latest saved scores.</p>`)
 ];
 const adminHelp=admin()? '<h2>Club administration</h2>'+
  topic('Set up courses, seasons and club defaults', `<p>Under <b>Admin → Create course</b>, enter each hole’s par and stroke index. Use each stroke index from 1 to 18 once. The hole length in metres is optional. For live distance readings, enter both <b>Latitude</b> and <b>Longitude</b> for the centre of the green under that hole, in decimal degrees, or leave both blank. Tap <b>Save course</b> to finish.</p>
   <p>To revise a course, open <b>Edit a course</b>, choose the course, make your changes and tap <b>Save changes</b>. Existing scorecards keep the par and stroke index from when the round was created. Live distance uses the current green coordinates.</p>
   <p>To set the starting course for everyone, open <b>☰ → Admin → Default course</b>, choose the course and tee colour, then tap <b>Save default</b>. You can also tick <b>Set as default course</b> when creating or editing a course. Confirm the change if another course is currently the default. To clear the default, edit the current default course and untick the box. Cancelling the confirmation keeps your form open.</p>
   <p>Under <b>Create season</b>, set the qualifying round and hole requirements. <b>Edit a season</b> updates eligibility for finished cards in that season. To preselect a season for new rounds, open <b>Default season</b>, choose it and tap <b>Save default</b>.</p>`)+
  topic('Register players and grant admin access', `<p>Open <b>☰ → Admin → Pending registrations</b> to review a request. Check the name, email and handicap, then select <b>Approve</b> to grant player access. A matching unlinked player profile keeps its existing details and cards.</p><p>To register someone directly, open <b>☰ → Admin → Create player</b>. Enter the player’s display name, ChatGPT sign-in email and social handicap.</p>
   <p>For an existing player, choose <b>Update player profile</b>, select the player and tap <b>Edit profile</b>. Update their name, email address or handicap. Use <b>Active player</b> to control app access and availability for new rounds. Existing scorecards and history are kept. If the player already has a linked ChatGPT account, changing their email address keeps that account linked. To give them club administration rights, tick <b>Grant club administrator access</b> and tap <b>Save profile</b>.</p>`)+
  topic('Manage round participation', `<p>On the round leaderboard, expand <b>Manage participation</b>. Admins and the round creator can mark an active player with no scores as a <b>No-show</b> or withdraw an active player. Review the player’s name before confirming. The leaderboard becomes final when every card is finished, withdrawn or marked as a no-show.</p>`):'';
 return '<h1>Help</h1>'+playerHelp.join('')+adminHelp;
}
function roundsView(){
 const active=state.rounds.filter(r=>!r.closed);
 const setup=admin()&&(!state.courses.length||!state.seasons.length)?section('Set up your competition','<p>Add your course and season, then register your players to start the first round.</p>'+button('Open club administration',"go('Admin')",'primary')):'';
 return '<h1>Rounds</h1>'+setup+button('Create round',"go('New round')",'primary')+section('Active rounds',active.map(r=>{
 const c=r.cards[state.me];let a=button('Leaderboard','openRound('+r.id+','+state.me+",'Round board')");
 if(!c||c.status==='invited')a+=button('Join round','join('+r.id+')','primary');
 if(c?.status==='playing')a+=button('Resume scoring','openRound('+r.id+','+state.me+",'Score')",'primary');
 if(c?.status==='finished')a+=button('My card','openRound('+r.id+','+state.me+",'Card')");
 return '<section><h3>'+esc(r.course.name)+'</h3><p>'+today(r)+' · Started by '+esc(nameOf(r.creator))+' · Start on '+r.start+'</p><div class="row">'+a+'</div></section>';
 }).join('')||'<p>No active rounds.</p>')+homeSeasonBoard();
}
function playerPicker(){
 const rows=state.players.filter(p=>p.active!==0).map(p=>{
  const selected=p.id===state.me;
  return `<div class="invite-row"><label class="invite-choice"><input type="checkbox" name="p" value="${p.id}" ${selected?'checked':''} onchange="updatePicker(this.form)"><span>${esc(p.name)}</span></label>
   <label class="invite-hcp" ${selected?'':'hidden'}>Round HC<input aria-label="Round handicap for ${esc(p.name)}" type="number" name="h${p.id}" value="${p.hcp}" min="-18" max="54" required ${selected?'':'disabled'}></label></div>`;
 }).join('');
 return `<fieldset class="invite-list"><legend>Starting players</legend><p>Selected players join immediately and can be scored for. Other players can join while the round is open.</p>
 <label>Find a player<input type="search" name="playerSearch" oninput="updatePicker(this.form)" placeholder="Search by name"></label>
 <p class="invite-count" aria-live="polite">1 selected</p>${rows}<p class="no-players" hidden>No matching players.</p></fieldset>`;
}
function updatePicker(f){
 const query=f.elements.playerSearch.value.trim().toLowerCase();
 let selected=0,matches=0;
 for(const row of f.querySelectorAll('.invite-row')){
  const choice=row.querySelector('.invite-choice');
  const checked=choice.querySelector('input').checked;
  const match=choice.textContent.toLowerCase().includes(query);
  if(checked)selected++;
  if(match)matches++;
  row.hidden=!checked&&!match;
  const hcp=row.querySelector('.invite-hcp');
  hcp.hidden=!checked;
  hcp.querySelector('input').disabled=!checked;
 }
 f.querySelector('.invite-count').textContent=selected+' selected';
 f.querySelector('.no-players').hidden=matches>0;
}
function setupView(){
 if(!state.courses.length||!state.seasons.length)return '<h1>Create round</h1>'+section('Course and season required','Ask an administrator to add a course and season before starting.');
 return '<h1>Create round</h1>'+section('Round details',form('newRound','<label>Course<select name="course" required>'+(!state.defaultCourse?'<option value="">Choose a course</option>':'')+options(state.courses,state.defaultCourse)+'</select></label><label>Season<select name="season">'+options(state.seasons,state.seasons.find(s=>s.default)?.id)+'</select></label>'+input('Starting hole','start','number',1,'min="1" max="18"')+playerPicker(),'Start round'));
}
function join(id){rid=id;pid=state.me;const r=round();send({action:'join',id,player:pid,version:card()?.version??0},()=>{page='Score';hole=r.start;});}
const nNames={A:'Asterisk',D:'Par 3 Driver',L:'Lefty/Righty'};
const participates = r => ['playing','finished'].includes(r.cards[state.me]?.status);
const canScore = (r,c) => c.status==='finished'?manager(r):!r.closed&&participates(r)&&c.status==='playing';
function selectScoringPlayer(player){pid=player;draw();}
function selectedGreen(){
 const course=state.courses.find(c=>c.id===round().course.id) || round().course;
 const green=course.holes[hole-1];
 return green && Number.isFinite(green.latitude) && Math.abs(green.latitude)<=90 && Number.isFinite(green.longitude) && Math.abs(green.longitude)<=180 ? green : null;
}
function greenDistance(from,to){
 const rad=Math.PI/180;
 const a=Math.sin((to.latitude-from.latitude)*rad/2)**2+
  Math.cos(from.latitude*rad)*Math.cos(to.latitude*rad)*Math.sin((to.longitude-from.longitude)*rad/2)**2;
 return Math.round(12742000*Math.asin(Math.sqrt(Math.min(1,a))));
}
function showGreenDistance(){
 const green=selectedGreen();
 if(!green)return;
 const dialog=document.createElement('dialog');
 dialog.className='green-distance';
 dialog.setAttribute('aria-label','Distance to centre of green');
 dialog.innerHTML='<p role="status">Getting your location…</p><button class="distance-close" type="button" aria-label="Close" autofocus><span aria-hidden="true">×</span></button>';
 document.body.append(dialog);
 const status=dialog.querySelector('p');
 const geolocation=navigator.geolocation;
 let watchId;
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.onclose=()=>{
  if(watchId!==undefined)geolocation.clearWatch(watchId);
  dialog.remove();
 };
 dialog.showModal();
 try{
  watchId=geolocation.watchPosition(position=>{
   if(!dialog.open)return;
   const reading=greenDistance(position.coords,green)+' m';
   status.classList.add('distance-reading');
   if(status.textContent!==reading)status.textContent=reading;
  },error=>{
   if(!dialog.open)return;
   status.classList.remove('distance-reading');
   status.textContent=({
    1:'Location access was denied. Allow location for this site to take a reading.',
    3:'The location reading timed out. Waiting for a new reading…'
   })[error.code] || 'Your device could not determine its location.';
  },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
 }catch{status.textContent='Location is unavailable in this browser.';}
}
function showStrokeIndex(){
 const {si}=round().course.holes[hole-1];
 const dialog=document.createElement('dialog');
 dialog.className='stroke-index';
 dialog.setAttribute('aria-labelledby','stroke-index-title');
 dialog.innerHTML=`<h2 id="stroke-index-title">Hole ${hole} · Stroke index ${si}</h2>
  <button type="button" autofocus>Close</button>`;
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.onclose=()=>dialog.remove();
 document.body.append(dialog);
 dialog.showModal();
}
function scoreView(){
 const r=round(),c=card(),h=r.course.holes[hole-1],v=result(r,c,hole),s=c.scores[hole],editable=canScore(r,c),locked=!online||!editable;
 const novelty=Object.keys(nNames).map(f=>{
 const used=Object.entries(c.scores).some(([n,entry])=>+n!==hole && entry.flags.includes(f) && (f!=='A'||(+n<=9)===(hole<=9)));
 const active=s?.flags.includes(f)??false;
 const disabled=locked||used||!s||s.raw==='P'||f==='D'&&h.par!==3;
 const description=f==='A'?'novelty-used-nine':'novelty-used-round';
 return `<button type="button" aria-pressed="${active}" onclick="editScore('flag','${f}')" ${disabled?'disabled':''} ${used?'aria-describedby="'+description+'"':''}>${esc(nNames[f])}${used?'<span class="novelty-lock" aria-hidden="true"></span>':''}</button>`;
 }).join('');
 const totalPoints=totals(r,c).points;
 const step=(label,mode,symbol)=>`<button type="button" aria-label="${label}" onclick="editScore('${mode}')" ${locked?'disabled':''}>${symbol}</button>`;
 return `<div class="score-page">
   <div class="hole-head">
     <p class="course">${esc(r.course.name)}</p>
     <div class="hole-switch"><button aria-label="Previous hole" onclick="moveHole(-1)">←</button>
       <h1><button class="hole-number" type="button" aria-label="Hole ${hole}, open scorecard" title="Open scorecard" onclick="go('Card')"><small>Hole</small>${hole}</button></h1><button aria-label="Next hole" onclick="moveHole(1)">→</button></div>
   </div>
   <section id="scoring">
     ${editable?'':'<p>Score entry is unavailable for this card.</p>'}
     <div class="player-line"><label class="player-picker"><span aria-hidden="true">${esc(nameOf(pid))}</span><select aria-label="Scoring for" onchange="selectScoringPlayer(+this.value)">${options(Object.keys(r.cards).map(id=>({id,name:nameOf(id)})),pid)}</select></label><strong aria-label="Round handicap ${c.hcp}">HC ${c.hcp}</strong></div>
     <div class="stepper">${step('Decrease strokes','minus','−')}<div><b>${v?v.raw:'—'}</b><small>Actual strokes</small></div>${step('Increase strokes','plus','+')}</div>
     <div class="score-stats"><div><span class="shots-label">Shots<button class="stroke-info" type="button" aria-label="Hole stroke index" aria-haspopup="dialog" onclick="showStrokeIndex()">ⓘ</button></span><b>${shots(c.hcp,h.si)}</b></div><div>Hole points<b>${holePointsDisplay(v)}</b></div><button class="total-points" type="button" aria-label="Total points ${totalPoints}, open scorecard" title="Open scorecard" onclick="go('Card')">Total points<b>${totalPoints}</b></button></div>
     <div class="quick-score"><button class="par-button" type="button" onclick="editScore('par')" ${locked?'disabled':''}>Par <strong>${h.par}</strong></button>${button('Pick up',"editScore('pickup')",'',locked)}${selectedGreen()?button('Distance','showGreenDistance()'):''}</div>
     <div class="adjusted"><span>Adjusted strokes <b>${v?v.adj:'—'}</b></span>${button('Clear score',"editScore('clear')",'link',locked||!s)}</div>
     <h3>Novelties</h3><div class="row novelties">${novelty}</div>
     <span id="novelty-used-nine" hidden>Already used on this nine</span>
     <span id="novelty-used-round" hidden>Already used this round</span>
   </section>
   <div class="round-links">${button('Live leaderboard',"go('Round board')")}${editable&&c.status==='playing'?button(pid===state.me?'Finish my card':'Finish '+nameOf(pid)+'’s card',"changeStatus('finish',"+pid+")",'',locked):''}</div>
 </div>`;
}
function editScore(mode,flag){
 if(!online||pending)return;
 const r=round(),c=card();
 if(!canScore(r,c))return;
 const old=c.scores[hole],par=r.course.holes[hole-1].par;
 let s=old?{raw:old.raw,flags:[...old.flags]}:{raw:par,flags:[]};
 if(mode==='clear')s=null;
 else if(mode==='pickup')s={raw:'P',flags:[]};
 else if(mode==='par')s.raw=par;
 else if(mode==='plus'||mode==='minus')s.raw=Math.max(1,Math.min(99,(typeof s.raw==='number'?s.raw:par)+(mode==='plus'?1:-1)));
 else if(mode==='flag')s.flags=s.flags.includes(flag)?s.flags.filter(f=>f!==flag):[...s.flags,flag];
 let reason='';if(c.status==='finished'){reason=prompt('Reason for correcting this finished card (1–120 characters)');if(!reason?.trim())return;}
 return send({action:'score',id:rid,player:pid,version:c.version,hole,score:s,reason});
}
function changeStatus(action,player){
 const r=round(),c=r.cards[player],t=totals(r,c);
 if(action==='finish'&&!t.played){note('Score at least one hole or use Withdraw on the round leaderboard.');return;}
 statusReview={action,player,id:rid,version:c.version,from:page};
 go('Confirm status');
}
function statusView(){
 const {action,player,from}=statusReview;
 const c=round().cards[player],t=totals(round(),c);
 const blank=Array.from({length:18},(_,i)=>i+1).filter(n=>!c.scores[n]);
 const verb={finish:'Finish card',withdraw:'Withdraw player',absent:'Mark no-show'}[action];
 const summary=action==='finish'?t.points+' points from '+t.played+' scored holes. Unscored holes: '+(blank.join(', ')||'none')+'. This card will count towards the season now.':
 action==='withdraw'?'This card will be marked withdrawn and excluded from the season standings.':'This player will be recorded as a no-show.';
 return '<h1>'+verb+'</h1>'+section(nameOf(player),'<p>'+esc(summary)+'</p><div class="row">'+button('Cancel','go('+JSON.stringify(from)+')')+button(verb,'confirmStatus()','primary',!online)+'</div>');
}
async function confirmStatus(){
 const {action,player,id,version}=statusReview;
 if(round().cards[player].version!==version){go('Round board');note('This card has changed. Review it before trying again.');return;}
 await send({action,player,id,version},()=>{page='Round board';note({finish:'Card finished. Season standings updated.',withdraw:'Player withdrawn.',absent:'Player marked as a no-show.'}[action]);});
}
function cardView(){
 const r=round(),c=card(),canEdit=canScore(r,c);
 let rows='';
 for(let n=1;n<=18;n++){
 const v=result(r,c,n),flags=c.scores[n]?.flags.map(f=>nNames[f]).join(', ');
 rows+=row([canEdit?button('Hole '+n,'hole='+n+";go('Score')",'link'):n,r.course.holes[n-1].par,v?.raw??'—',v?.adj??'—',holePointsDisplay(v),esc(flags)]);
 if(n===9||n===18){const t=totals(r,c,n-8,n);rows+=row([n===9?'Front nine':'Back nine','',strokes(t,'raw'),strokes(t,'adj'),t.points,''],'total');}
 }
 const t=totals(r,c);rows+=row(['Total','',strokes(t,'raw'),strokes(t,'adj'),t.points,''],'total');
 const back=cardFromScoring?'<p>'+button('Back to scoring',"go('Score')")+'</p>':'';
 return '<h1 id="scorecard-heading" tabindex="-1">Scorecard</h1>'+back+'<p>'+esc(nameOf(pid))+' · '+esc(r.course.name)+' · Handicap '+c.hcp+'</p>'+section(today(r),table(['Hole','Par','Actual','Adjusted','Points','Novelty'],rows))+'<div class="row">'+button('Round leaderboard',"go('Round board')")+(canEdit&&!cardFromScoring?button(c.status==='finished'?'Correct a hole':'Resume scoring',"go('Score')"):'')+'</div>';
}
function boardView(){
 const r=round(),entries=Object.entries(r.cards).map(([id,c])=>({id:+id,c,t:totals(r,c)})).sort((a,b)=>b.t.points-a.t.points);
 const rows=entries.map(({id,c,t})=>row([button(nameOf(id),'pid='+id+";go('Card')",'link'),esc(c.status),t.played,strokes(t,'raw'),strokes(t,'adj'),t.points])).join('');
 let actions='';
 for(const {id,c,t} of entries){
 if(manager(r)&&c.status==='playing'&&!t.played)actions+=button('No-show · '+nameOf(id),"changeStatus('absent',"+id+")");
 if((manager(r)||id===state.me)&&['invited','playing'].includes(c.status))actions+=button('Withdraw · '+nameOf(id),"changeStatus('withdraw',"+id+")");
 }
 const own=r.cards[state.me];let resume='';
 if(participates(r)&&!r.closed&&Object.values(r.cards).some(c=>c.status==='playing'))resume=button('Open scoring','pid=state.me;go("Score")','primary');
 if(!r.closed&&(!own||own.status==='invited'))resume=button('Join round','join('+rid+')','primary');
 return '<h1>Round leaderboard</h1><p>'+esc(r.course.name)+' · '+today(r)+' · '+(r.closed?'Final':'Live')+'</p>'+section('Standings',table(['Player','Status','Holes','Actual','Adjusted','Points'],rows))+resume+(actions?'<details><summary>Manage participation</summary><div class="row">'+actions+'</div></details>':'');
}
function seasonView(){
 if(!state.seasons.length)return '<h1>Season standings</h1><p>No seasons yet.</p>';
 const s=state.seasons.find(x=>x.id==sid)||state.seasons.find(x=>x.default)||state.seasons[0];sid=s.id;
 return '<h1>Season standings</h1><label>Season<select onchange="sid=+this.value;draw()">'+options(state.seasons,sid)+'</select></label>'+section(s.name,'<p>Title eligibility: '+s.minimum+' qualifying rounds of at least '+s.holes+' scored holes each.</p>'+seasonTable(s)) ;
}
function homeSeasonBoard(){
 const season=state.seasons.find(s=>s.default);
 if(!season)return section('Season leaderboard','<p>No default season set.</p>');
 return section('Season leaderboard','<h3>'+esc(season.name)+'</h3>'+seasonTable(season,true)+
  button('View full standings','sid='+season.id+";go('Season')"));
}
function seasonTable(s,compact=false){
 const participants={};
 for(const r of state.rounds.filter(x=>x.season===s.id))for(const [id,c] of Object.entries(r.cards)){
 if(c.status==='no-show'||c.status==='invited'||c.status==='withdrawn'&&!Object.keys(c.scores).length)continue;
 const p=participants[id]??={id,points:0,holes:0,finished:0,qual:0};
 if(c.status==='finished'){const t=totals(r,c);p.points+=t.points;p.holes+=t.played;p.finished++;if(t.played>=s.holes)p.qual++;}
 }
 const list=Object.values(participants).sort((a,b)=>Number(b.holes>0)-Number(a.holes>0)||b.points*a.holes-a.points*b.holes);
 let rank=0,previous=null;
 const rows=list.map((p,i)=>{if(!previous||p.points*previous.holes!==previous.points*p.holes)rank=i+1;previous=p;
 const cells=[p.holes?rank:'—',esc(nameOf(p.id))];
 if(!compact)cells.push(p.finished,p.qual,p.holes);
 cells.push(p.holes?(p.points/p.holes).toFixed(2):'—');
 if(!compact)cells.push(p.qual>=s.minimum?'Eligible':'Provisional');
 return row(cells);}).join('');
 if(!rows)return '<p>No standings yet for this season.</p>';
 const columns=compact?['Rank','Player','Pts/hole']:['Rank','Player','Rounds','Qualifying','Holes','Pts/hole','Eligibility'];
 return table(columns,rows);
}
const historyPanels = new Map();
function sizeHistoryLists(){
 for(const panel of document.querySelectorAll('.history-panel[open]')){
  const list=panel.querySelector('.history-list');
  const records=list.querySelectorAll('tbody tr, :scope > p');
  if(records.length<=6){list.style.maxHeight='';continue;}
  const height=records[5].getBoundingClientRect().bottom-list.getBoundingClientRect().top+list.scrollTop;
  list.style.maxHeight=Math.ceil(height+list.offsetHeight-list.clientHeight)+'px';
 }
}
window.addEventListener('resize',sizeHistoryLists);
function historyPanel(id, heading, content){
 const expanded = historyPanels.get(id)?.open ?? true;
 return `<details class="history-panel" ontoggle="if(this.open)sizeHistoryLists()" id="${id}" ${expanded?'open':''}><summary>${heading}</summary><div class="history-list" role="region" aria-label="${heading}" tabindex="0">${content}</div></details>`;
}
function historyView(){
 const mine=state.rounds.filter(r=>r.cards[state.me]?.status==='finished');
 const rows=mine.map(r=>{const t=totals(r,r.cards[state.me]);return row([button(r.course.name,'openRound('+r.id+','+state.me+",'Card')",'link'),today(r),t.played,strokes(t,'raw'),strokes(t,'adj'),t.points]);}).join('');
 return '<h1>History</h1>'+historyPanel('finished-cards','My finished rounds',rows?table(['Course','Date','Holes','Actual','Adjusted','Points'],rows):'No finished cards yet.')+historyPanel('final-boards','Final round leaderboards',state.rounds.filter(r=>r.closed).map(r=>'<p>'+button(r.course.name+' · '+today(r),'openRound('+r.id+','+state.me+",'Round board')",'link')+'</p>').join('')||'No closed rounds yet.');
}
function profileView(){
 const managing=page==='Edit player profile' && admin();
 const p=state.players.find(player=>player.id===(managing?profilePlayer:state.me));
 const access=p.admin?'<p>Club access: Administrator</p>':
   managing && p.id!==state.me?'<label class="inline"><input type="checkbox" name="grantAdmin">Grant club administrator access</label>':'';
 const emailFields=managing?input('Email address','email','email',p.email,'maxlength="120"')+
   '<input type="hidden" name="originalEmail" value="'+esc(p.email)+'"><p>Any linked ChatGPT account stays linked when you change this address.</p>':'';
 const active=p.active!==0;
 const statusFields=managing?`<label class="player-status"><input type="checkbox" role="switch" name="active" ${active?'checked':''}>
   <span>Active player</span><span class="player-status-value" aria-hidden="true"><span>Active</span><span>Inactive</span></span></label>
   <input type="hidden" name="originalActive" value="${active}">
   <p>Inactive players can’t access the app or be added to new rounds. Their existing scorecards and history are kept.</p>`:'';
 const fields=input('Display name','name','text',p.name,'maxlength="120"')+emailFields+
   input('Social playing handicap','hcp','number',p.hcp,'min="-18" max="54"')+
   `<input type="hidden" name="player" value="${p.id}"><input type="hidden" name="originalName" value="${esc(p.name)}"><input type="hidden" name="originalHcp" value="${p.hcp}">`+access+statusFields;
 return '<h1>'+(managing?'Edit player profile':'My profile')+'</h1>'+section(p.name,form('profile',fields,'Save profile'))+
   (managing?button('Back to administration',"go('Admin')"):button('Sign out','logout()'));
}
function defaultSnapshot(){
 return '<input type="hidden" name="previousDefault" value="'+(state.defaultCourse??'')+'">';
}
async function confirmCourseChange(previous,name){
 if(!previous)return true;
 const current=state.courses.find(c=>c.id===previous)?.name||'the current course';
 const dialog=document.createElement('dialog');
 dialog.setAttribute('aria-label','Change default course');
 dialog.innerHTML='<p>'+esc(name?'Change the default course from '+current+' to '+name+'?':'Clear '+current+' as the default course?')+'</p><button type="button">Cancel</button> <button type="button" class="primary">Confirm change</button>';
 document.body.append(dialog);
 const [cancel,confirm]=dialog.querySelectorAll('button');
 cancel.onclick=()=>dialog.close();
 confirm.onclick=()=>dialog.close('confirm');
 const answer=new Promise(resolve=>dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='confirm');});
 dialog.showModal();
 return answer;
}
function recordFields(kind,record={}){
 if(kind==='season')return input('Season name','name','text',record.name)+input('Qualifying rounds required','minimum','number',record.minimum??1,'min="1" max="999"')+input('Minimum holes per qualifying round','holes','number',record.holes??9,'min="1" max="18"');
 const fields=[['metres','m','Distance',1,1500],['par','p','Par',2,7],['si','s','Stroke index',1,18]];
 let html=input('Course name','name','text',record.name)+defaultSnapshot()+'<label class="inline"><input type="checkbox" name="makeDefault" '+(record.id && record.id===state.defaultCourse?'checked':'')+'> Set as default course</label><div class="holegrid"><b>Hole</b><b>Metres (optional)</b><b>Par</b><b>Index</b></div>';
 for(let i=0;i<18;i++){
  html+='<div class="holegrid"><b>'+(i+1)+'</b>'+fields.map(([key,prefix,title,min,max])=>'<input aria-label="'+title+' for hole '+(i+1)+'" type="number" name="'+prefix+(i+1)+'" value="'+esc(record.holes?.[i]?.[key])+'" min="'+min+'" max="'+max+'"'+(key==='metres'?'':' required')+'>').join('')+'</div>';
  html+='<div class="green-coordinates">'+[['latitude',90],['longitude',180]].map(([key,max])=>
   '<label>'+key[0].toUpperCase()+key.slice(1)+'<input aria-label="'+key+' for hole '+(i+1)+'" type="number" step="any" min="-'+max+'" max="'+max+'" name="'+key+(i+1)+'" value="'+esc(record.holes?.[i]?.[key])+'"></label>').join('')+'</div>';
 }
 return html;
}
function editRecord(kind,id){
 const list=kind==='season'?state.seasons:state.courses;
 editing={kind,record:list.find(x=>x.id===id)};
 go('Edit record');
}
function editView(){
 const {kind,record}=editing;
 const help=kind==='course'?'Changes apply to newly created rounds. Existing scorecards keep their course details.':'Eligibility changes apply to all finished cards in this season.';
 return '<h1>Edit '+kind+'</h1><p>'+help+'</p>'+section(record.name,form('editRecord',recordFields(kind,record),'Save changes'))+button('Cancel',"go('Admin')");
}
function adminView(){
 const detail=(title,contents)=>'<details><summary>'+title+'</summary>'+contents+'</details>';
 return '<h1>Club administration</h1>'+button('Pending registrations',"go('Pending registrations')")+detail('Create player',form('player',input('Display name','name')+input('Player’s ChatGPT email','email','email')+input('Social handicap','hcp','number',0,'min="-18" max="54"'),'Create player'))+
 detail('Update player profile',form('chooseProfile','<label>Player<select name="player">'+options(state.players,state.me)+'</select></label>','Edit profile'))+
 detail('Create course',form('course',recordFields('course'),'Save course'))+
 (state.courses.length?detail('Edit a course',state.courses.map(x=>button(x.name,"editRecord('course',"+x.id+")")).join(' ')):'')+
 (state.courses.length?detail('Default course',form('defaultCourse',defaultSnapshot()+'<label>Default course<select name="courseId">'+options(state.courses,state.defaultCourse)+'</select></label>','Save default')):'')+
 detail('Create season',form('season',recordFields('season'),'Create season'))+
 (state.seasons.length?detail('Edit a season',state.seasons.map(x=>button(x.name,"editRecord('season',"+x.id+")")).join(' ')):'')+
 (state.seasons.length?detail('Default season',form('default','<label>Default season<select name="seasonId">'+options(state.seasons,state.seasons.find(s=>s.default)?.id)+'</select></label>','Save default')):'');
}
function logout(){window.top.location.href='/signout-with-chatgpt?return_to=%2F';}
document.addEventListener('submit',async e=>{
 e.preventDefault();const f=e.target,data=new FormData(f),d=Object.fromEntries(data);
 const formId=f.getAttribute('id');
 try{
 
 if(formId==='register'){await send({action:'register',name:d.name,hcp:d.hcp.trim()===''?null:Number(d.hcp)});return;}
 if(formId==='newRound'){await send({action:'round',season:+d.season,course:+d.course,start:+d.start,players:data.getAll('p').map(id=>({id:+id,hcp:+d['h'+id]}))},out=>{rid=out.id;pid=state.me;hole=+d.start;page='Round board';});return;}
 if(['editRecord','course','season'].includes(formId)){
  const edit=formId==='editRecord',kind=edit?editing.kind:formId;
  const payload={name:d.name,action:kind};
  if(edit)Object.assign(payload,{id:editing.record.id,revision:editing.record.revision});
  if(kind==='course')payload.holes=Array.from({length:18},(_,i)=>({par:+d['p'+(i+1)],metres:d['m'+(i+1)]?+d['m'+(i+1)]:null,latitude:d['latitude'+(i+1)]?Number(d['latitude'+(i+1)]):null,longitude:d['longitude'+(i+1)]?Number(d['longitude'+(i+1)]):null,si:+d['s'+(i+1)]}));
  else Object.assign(payload,{minimum:+d.minimum,holes:+d.holes});
  if(kind==='course'){
   const previous=Number(d.previousDefault)||null, selected=data.has('makeDefault');
   if(selected!==Boolean(edit && previous===payload.id)){
    if(!await confirmCourseChange(previous,selected?d.name:null))return;
    Object.assign(payload,{makeDefault:selected,expectedDefault:previous});
   }
  }
  await send(payload,()=>{page='Admin';note(kind==='course'?'Course saved.':'Season saved.');});return;
 }
 if(formId==='chooseProfile'){profilePlayer=Number(d.player);go('Edit player profile');return;}
 if(formId==='profile'){
  const emailChange=d.email!==undefined&&d.email.trim().toLowerCase()!==d.originalEmail
   ?{email:d.email,originalEmail:d.originalEmail}:{};
  const active=data.has('active'), originalActive=d.originalActive==='true';
  const statusChange=d.originalActive!==undefined&&active!==originalActive?{active,originalActive}:{};
  await send({action:'profile',player:Number(d.player),name:d.name,hcp:Number(d.hcp),
   originalName:d.originalName,originalHcp:Number(d.originalHcp),grantAdmin:data.has('grantAdmin'),...emailChange,...statusChange},
   ()=>note('Player profile saved.'));
  return;
 }
 if(formId==='player'){await send({...d,action:'player',hcp:+d.hcp});return;}
 if(formId==='defaultCourse'){
  const previous=Number(d.previousDefault)||null;
  if(previous!==+d.courseId && !await confirmCourseChange(previous,state.courses.find(c=>c.id===+d.courseId).name))return;
  await send({action:'defaultCourse',id:+d.courseId,expectedDefault:previous},()=>note('Default course saved.'));return;}
 if(formId==='default'){await send({action:'default',id:+d.seasonId},()=>note('Default season saved.'));return;}
 }catch(err){note(err.message);}
});
window.addEventListener('offline',offline);
window.addEventListener('online',()=>refresh(true).catch(offline));
setInterval(()=>{if(state&&!pending&&document.visibilityState==='visible')refresh().catch(e=>{if(state)offline();});},2500);
refresh(true).catch(e=>{if(!state){loginView();if(e.message!=='Sign in to continue.')note(e.message);}});

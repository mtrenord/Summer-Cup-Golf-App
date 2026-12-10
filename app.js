// Browser entry point. Renders the club workflow from server snapshots and sends commands to the Worker.
'use strict';
// Find a permanent shell element or an element in the currently rendered view by ID.
const $ = id => document.getElementById(id);
// Escape data inserted into HTML text, quoted attribute values, or generated button actions.
const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Confirmation and edit snapshots survive view redraws. cardFromScoring controls the return link and focus.
let statusReview, editing, profilePlayer, cardFromScoring=false;
// state holds the last server response. rid, pid, hole and sid select a round, card, hole and season.
// The pending, online and serial flags coordinate saves, connectivity and response order.
let state, page='Rounds', rid, pid, hole=1, sid, selectedHistory, pending=false, online=true, serial=0;
let seasonRoundReturn;
const roundViews=['Round board','Card','Score','Confirm status','Edit groups','Review groups'];
// Resolve roster IDs as numbers or string keys from round cards. Use an empty label for missing entries.
const nameOf = id => state.players.find(p=>p.id==id)?.name || '';
// Read the selected round from the latest server snapshot using rid.
const round = () => state.rounds.find(r=>r.id===rid);
// Read pid’s card in the selected round. Scoring and scorecard views require a valid selection.
const card = () => round().cards[pid];
// Format a stored epoch timestamp in the Australian date format using the browser’s timezone.
const today = r => new Date(r.stamp*1000).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'});
// Build a native button from a trusted inline action, with an escaped label and optional disabled state.
const button = (text,action,cls='',disabled=false) => '<button type="button" class="'+cls+'" onclick="'+esc(action)+'" '+(disabled?'disabled':'')+'>'+esc(text)+'</button>';
// Wrap prepared HTML in a titled panel and escape the heading.
const section = (heading,content) => '<section><h2>'+esc(heading)+'</h2>'+content+'</section>';
// Build options from records with id and name fields. Match string and numeric IDs for forms.
const options = (list,chosen) => list.map(x=>'<option value="'+x.id+'" '+(x.id==chosen?'selected':'')+'>'+esc(x.name)+'</option>').join('');
// Update the persistent screen-reader status region and show its dismiss button only while a message is present.
function note(msg){
 $('alert-message').textContent=msg;
 $('alert-dismiss').hidden=!msg;
}
// Clear the banner. Move focus from its disappearing button to the main region without scrolling.
function dismissMessage(){
 if(document.activeElement===$('alert-dismiss'))$('app').focus({preventScroll:true});
 note('');
}
// Read the current player’s administrator flag for presentation. The Worker also enforces permissions.
const admin = () => state.players.find(x=>x.id===state.me).admin;
// Determine whether the viewer has round-management controls as the creator or a club administrator.
const manager = r => admin() || r.creator===state.me;
// Render a required labelled field. The caller supplies the field name, type and trusted extra attributes.
function input(text,key,type='text',value='',extra='') {
 return '<label>'+esc(text)+'<input name="'+key+'" type="'+type+'" value="'+esc(value)+'" '+extra+' required></label>';
}
// Render a form with a stable ID for the central submit handler and its primary submit button.
function form(id,body,submit) {return '<form id="'+id+'">'+body+'<button class="primary">'+esc(submit)+'</button></form>';}
// Wrap prepared rows in a horizontally scrollable table with escaped column headings.
function table(head,rows){return '<div class="scroll"><table><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>';}
// Wrap prepared cell HTML in a table row. Callers escape data-bearing values before passing them here.
function row(cells,cls=''){return '<tr class="'+cls+'">'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>';}
// Use GET for state and JSON POST for commands. A 401 clears the cached player state and shows sign-in.
async function api(path,body){
 const res=await fetch(path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await res.json();
 if(res.status===401){state=null;loginView();throw Error('Sign in to continue.');}
 if(!res.ok)throw Error(data.error||'Request failed.');
 return data;
}
// Replace member navigation and content with the Sites sign-in link when identity is missing.
function loginView(){
 $('menu').hidden=true; $('menu').open=false;
 $('who').textContent='';$('nav').innerHTML='';
 $('app').innerHTML='<h1>Club sign in</h1>'+section('Player access','<p>Sign in to access your player profile or request club registration.</p><a href="/signin-with-chatgpt?return_to=%2F" target="_top">Sign in with ChatGPT</a>');
}
// Render the inactive, pending, dismissed, or new-registration screen for a non-member state response.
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
// List pending requests for club administrators and route approvals through the normal save flow.
function registrationsView(){
 if(!admin())return roundsView();
 const items=state.registrations.map(r=>section(r.name,`<p>${esc(r.email)}</p><p>Social handicap ${r.hcp} · Submitted ${today({stamp:r.submitted})}</p>`+
  button('Approve',"send({action:'approveRegistration',id:"+r.id+"},()=>note('Registration approved.'))",'primary'))).join('');
 return '<h1>Pending registrations</h1>'+(items||section('Requests','<p>No registrations awaiting approval.</p>'))+button('Back to administration',"go('Admin')");
}
// Fetch the canonical state, reject superseded responses, and redraw live views when their data changes.
// Keep form screens stable during passive polling. A forced refresh reconciles changes after a save.
async function refresh(force=false){
 // Compare generation numbers after awaiting the request so a slow response cannot overwrite a newer one.
 const req=++serial, next=await api('/state');
 if(req!==serial)return;
 const changed=JSON.stringify(next)!==JSON.stringify(state), recovered=!online;
 if(state?.registration && !next.registration){page='Rounds';note('');}
 if(state&&!state.registration&&next.registration==='inactive')document.querySelector('dialog[open]')?.close();
 online=true;state=next;
 if(recovered)note('Connected. Latest saved scores loaded.');
 if(force||recovered||changed && (next.registration||['Pending registrations','Rounds','Score','Card','Round board','Season','History'].includes(page))) draw();
}
// Run one mutation at a time and supersede any earlier read. Fetch authoritative data after success or failure.
async function send(d,done){
 if(pending){note('Saving the previous change. Please try again in a moment.');return;}
 pending=true; ++serial;
 try{const out=await api('/action',d);note('');if(done)done(out);await refresh(true);}
 catch(e){note(e.message);try{await refresh(true);}catch{offline();}}
 finally{pending=false;}
}
// Pause scoring when the connection fails. Show the warning once per outage so dismissal persists.
function offline(){
 if(!online)return;
 online=false;
 note('Connection unavailable. Scoring is paused until saved scores can be checked.');
 if(state && ['Score','Confirm status'].includes(page))draw();
}
// Close the native menu disclosure and return focus to its summary when it was open.
function closeMenu(){
 const menu=$('menu');
 if(menu.open){menu.open=false;menu.querySelector('summary').focus();}
}
// Dismiss the navigation menu via Escape or a click outside it.
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeMenu();});
document.addEventListener('click',event=>{
 const menu=$('menu');
 if(menu.open&&!menu.contains(event.target))menu.open=false;
});
// Switch between in-app views without a page reload. Record when the selected scorecard came from scoring.
function go(next){
 closeMenu();
 const returning=next==='Season'?seasonRoundReturn:null;
 if(!roundViews.includes(next))seasonRoundReturn=null;
 if(returning)sid=returning.season;
 cardFromScoring=page==='Score'&&next==='Card';
 page=next;draw();
 if(returning){
  const list=$('season-round-list');
  if(list?.dataset.season===String(returning.season)){
   list.scrollTop=returning.listTop;
   $('season-round-'+returning.round)?.querySelector('button')?.focus({preventScroll:true});
  }
 }
 window.scrollTo(0,returning?.pageTop??0);
 if(cardFromScoring)$('scorecard-heading').focus();
}
// Select a round and player, reset the hole to that round’s start, and open the requested view.
function openRound(id,player,view){
 seasonRoundReturn=page==='Season'?{season:sid,round:id,listTop:$('season-round-list').scrollTop,pageTop:window.scrollY}:null;
 rid=id;pid=player;hole=round().start;go(view);
}
// Show a return action only when the selected round was opened from its season.
function backToSeasonRounds(){
 return seasonRoundReturn?.round===rid?button('Back to season rounds',"go('Season')"):'';
}
// Move around the 18-hole sequence with wraparound at holes 1 and 18.
function moveHole(amount){hole=(hole-1+amount+18)%18+1;draw();}
// Allocate full handicap cycles across 18 holes, then distribute positive extras to low indexes.
// Apply negative handicap extras to the highest indexes, returning a signed adjustment.
function shots(hcp,si){return hcp>=0?Math.floor(hcp/18)+(si<=hcp%18?1:0):-(Math.floor(-hcp/18)+(si>18-(-hcp%18)?1:0));}
// Derive adjusted strokes and Stableford points from the round snapshot and card.
// Distinguish an absent score from a pickup, which is a scored hole worth zero points.
function result(r,c,n){
 const s=c.scores[n], h=r.course.holes[n-1];if(!s)return null;
 if(s.raw==='P')return {raw:'P',adj:'P',points:0};
 const adj=Math.max(1,s.raw-s.flags.length);
 return {raw:s.raw,adj,points:Math.max(0,2+h.par+shots(c.hcp,h.si)-adj)};
}
// Give zero points an accessible icon and use a dash for an unscored hole.
function holePointsDisplay(value){
 if(value?.points===0)return '<span role="img" aria-label="0 Stableford points">💩</span>';
 return value?.points??'—';
}
// Sum an inclusive hole range. Count pickups as played and keep partial numeric stroke totals.
function totals(r,c,lo=1,hi=18){
 const t={raw:0,adj:0,points:0,played:0,pick:false};
 for(let n=lo;n<=hi;n++){const v=result(r,c,n);if(!v)continue;t.played++;t.points+=v.points;if(v.raw==='P')t.pick=true;else{t.raw+=v.raw;t.adj+=v.adj;}}
 return t;
}
// Format a stroke total and mark the sum as partial if any hole was picked up.
const strokes=(t,key)=>t[key]+(t.pick?' (partial)':'');
// Render the active view from the current state snapshot. Preserve History disclosure and scroll state across redraws.
function draw(){
 if(!state)return loginView();
 if(state.registration){$('app').innerHTML=registrationView();return;}
 $('menu').hidden=false;
 $('who').textContent=nameOf(state.me);
 const tabs=['Rounds','Season','History','Profile',...(admin()?['Admin']:[]),'Help'];
 $('nav').innerHTML=tabs.map(t=>button(t,"go('"+t+"')",page===t?'current':'')).join('');
 const views={'Pending registrations':registrationsView,'Help':helpView,'Rounds':roundsView,'Confirm status':statusView,'Edit record':editView,'New round':setupView,'Set up groups':groupSetupView,'Edit groups':groupEditView,'Review groups':groupReviewView,'Score':scoreView,'Card':cardView,'Round board':boardView,'Season':seasonView,'History':historyView,'Admin':adminView,'Profile':profileView,'Edit player profile':profileView};
 const seasonList=page==='Season'?$('season-round-list'):null;
 const seasonPosition=seasonList?.dataset?.season===String(sid)?{
  top:seasonList.scrollTop,focus:document.activeElement===seasonList?seasonList.id:
   document.activeElement?.closest('[id^="season-round-"]')?.id
 }:null;
 const seasonPickerFocused=page==='Season'&&document.activeElement?.id==='season-picker';
 if(page!=='History')historyPanels.clear();
 else for(const panel of document.querySelectorAll('.history-panel')){
  const list=panel.querySelector('.history-list');
  historyPanels.set(panel.id,{open:panel.open,top:list.scrollTop,left:list.scrollLeft});
 }
 $('app').innerHTML=views[page]();
 if(seasonPosition&&$('season-round-list')?.dataset.season===String(sid)){
  $('season-round-list').scrollTop=seasonPosition.top;
  const focused=$(seasonPosition.focus??'');
  (focused?.id==='season-round-list'?focused:focused?.querySelector('button'))?.focus({preventScroll:true});
 }
 if(seasonPickerFocused)$('season-picker')?.focus({preventScroll:true});
 if(page==='Edit record'&&editing?.kind==='course'&&typeof showCourseProviderActions==='function')
  showCourseProviderActions(editing.record.id,Boolean(editing.record.provider));
 if(page==='History')sizeHistoryLists();
 if(page==='History')for(const [id,saved] of historyPanels){
  const list=$(id)?.querySelector('.history-list');
  if(list){list.scrollTop=saved.top;list.scrollLeft=saved.left;}
 }
}
// Build the player Help topics and append club-management topics for administrators.
function helpView(){
 // Turn a Help topic into a native expandable disclosure.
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
  topic('Apply a novelty', `<p>Enter your actual strokes first, then tap the novelty on the scoring screen. A selected novelty has a filled button with an inset outline. Tap it again to remove it. Tap a locked novelty to see the hole where it was used. Choose <b>Go to hole</b> to jump there or <b>Close</b> to keep scoring this hole. The adjusted score is your actual strokes minus one for each selected novelty, with a minimum of one.</p>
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
   <p>From <b>☰ → Season</b>, choose a season and open a round under <b>Round history</b>. The list shows the players or groups and their members. Tap a player or group on the round leaderboard to see their scorecard. <b>Back to season rounds</b> takes you back to the same place in the list.</p>
   <p>Under <b>☰ → History</b>, open <b>My finished rounds</b> to see your own finished cards, or <b>Final round leaderboards</b> to see closed rounds.</p>`),
  topic('Score and view an Ambrose round', `<p>Each group shares one card. Use <b>Scoring for</b> to enter gross strokes or a pickup for any playing group in your round. The current hole stays selected when you switch. You can finish your own group’s card. The scoring screen shows the group handicap, points and who last edited the current hole. Use <b>Finish group card</b> to submit the card for season standings.</p><p>The round leaderboard lists each group and its members. Open a group scorecard to see gross strokes, handicap shots, net strokes and Stableford points. <b>History</b> lists your finished group cards.</p>`),
  topic('Play Ambrose and track selected drives', `<p>Everyone tees off. Choose the best shot and place the other balls within one handspan of the selected ball. Repeat until holed. Play from the same hazard when the selected ball is in a hazard. On the green, mark the selected ball and play from its marked position.</p><p>Use <b>Selected drive</b> to record whose tee shot the team used. A drive counts once the hole has a gross score or a pickup. The drive tally shows how many each player still needs before finishing. The round leaderboard shows which teams may take a fourth putt. Any member of an eligible team may take it.</p>`),
  topic('Dismiss messages', `<p>Tap <b>×</b> beside a message to dismiss it and stay on the same screen. You can also focus <b>Dismiss message</b> with the keyboard and press <b>Enter</b> or <b>Space</b>. If the app is offline, scoring resumes when it reconnects and loads the latest saved scores.</p>`)
 ];
 const adminHelp=admin()? '<h2>Club administration</h2>'+
  topic('Set up Ambrose Stableford', `<p>Choose <b>Ambrose Stableford</b> when creating a season. Use <b>Fixed teams</b> to count each finished team card once or <b>Rotating groups</b> to credit each player with their group’s finished result. Choose whether a group shares one set of novelties. Set the minimum selected drives per player and whether a three-player team may take a fourth putt when a four-player team is also in the round. Groups can have two, three or four players.</p><p>When starting an Ambrose round, select the players and their round handicaps, then choose <b>Set up groups</b>. Assign every selected player to a group. Add the players’ round handicaps, then divide by 4 for two players, 6 for three, or 8 for four. The result is rounded to the nearest whole stroke with halves away from zero.</p><p>The round creator can change group assignments before scoring. After scoring starts in an affected group, a club administrator must review the effects on handicap, points and season credit and supply a reason.</p>`)+
  topic('Set up courses, seasons and club defaults', `<p>Under <b>Admin → Create course</b>, enter each hole’s par and stroke index. Use each stroke index from 1 to 18 once. The hole length in metres is optional. For live distance readings, enter both <b>Latitude</b> and <b>Longitude</b> for the centre of the green under that hole, in decimal degrees, or leave both blank. Tap <b>Save course</b> to finish.</p>
   <p>To revise a course, open <b>Edit a course</b>, select the course, tap <b>Edit course</b>, make your changes and tap <b>Save changes</b>. Existing scorecards keep the par and stroke index from when the round was created. Live distance uses the current green coordinates.</p>
   <p>To set the starting course for everyone, open <b>☰ → Admin → Default course</b>, choose the course and tee colour, then tap <b>Save default</b>. You can also tick <b>Set as default course</b> when creating or editing a course. Confirm the change if another course is currently the default. To clear the default, edit the current default course and untick the box. Cancelling the confirmation keeps your form open.</p>
   <p>Under <b>Create season</b>, set the qualifying round and hole requirements. To update eligibility for finished cards, open <b>Edit a season</b>, select the season and tap <b>Edit season</b>. To preselect a season for new rounds, open <b>Default season</b>, choose it and tap <b>Save default</b>.</p>`)+
  topic('Import and refresh GolfCourseAPI courses', `<p>Open <b>Admin → Create course → Search and import courses</b> to search by club or course name. Choose a tee and review its ratings, par, stroke index and metres before importing. If the provider omits a stroke index, the preview suggests the hole number and lists the affected holes. You can edit those suggestions and must resolve any duplicates before saving. Open an existing course to link it or use <b>Refresh from GolfCourseAPI</b>. The preview lets you keep local values and preserves green coordinates and existing scorecards.</p>
   <p>With Pro or Enterprise you can find courses nearby and authorise separate changes to GolfCourseAPI. Review the exact provider request before sending, especially when replacing an entire tee set.</p>`)+
  topic('Register players and grant admin access', `<p>Open <b>☰ → Admin → Pending registrations</b> to review a request. Check the name, email and handicap, then select <b>Approve</b> to grant player access. A matching unlinked player profile keeps its existing details and cards.</p><p>To register someone directly, open <b>☰ → Admin → Create player</b>. Enter the player’s display name, ChatGPT sign-in email and social handicap.</p>
   <p>For an existing player, choose <b>Update player profile</b>, select the player and tap <b>Edit profile</b>. Update their name, email address or handicap. Use <b>Active player</b> to control app access and availability for new rounds. Existing scorecards and history are kept. If the player already has a linked ChatGPT account, changing their email address keeps that account linked. To give them club administration rights, tick <b>Grant club administrator access</b> and tap <b>Save profile</b>.</p>`)+
  topic('Manage round participation', `<p>On the round leaderboard, expand <b>Manage participation</b>. Admins and the round creator can mark an active player with no scores as a <b>No-show</b> or withdraw an active player. Review the player’s name before confirming. The leaderboard becomes final when every card is finished, withdrawn or marked as a no-show.</p>`):'';
 return '<h1>Help</h1>'+playerHelp.join('')+adminHelp;
}
// Show open rounds with the appropriate join, resume, or review action and the default season summary.
function roundsView(){
 const active=state.rounds.filter(r=>!r.closed);
 const setup=admin()&&(!state.courses.length||!state.seasons.length)?section('Set up your competition','<p>Add your course and season, then register your players to start the first round.</p>'+button('Open club administration',"go('Admin')",'primary')):'';
 return '<h1>Rounds</h1>'+setup+button('Create round',"roundSetup=null;go('New round')",'primary')+section('Active rounds',active.map(r=>{
 const id=ownCardId(r),c=r.cards[id];let a=button('Leaderboard','openRound('+r.id+','+id+",'Round board')");
 if(!isAmbrose(r)&&(!c||c.status==='invited'))a+=button('Join round','join('+r.id+')','primary');
 if(isAmbrose(r)?canOpenGroupScoring(r):c?.status==='playing')a+=button('Resume scoring','openRound('+r.id+','+id+",'Score')",'primary');
 if(c?.status==='finished')a+=button(isAmbrose(r)?'Group scorecard':'My card','openRound('+r.id+','+id+",'Card')");
 return '<section><h3>'+esc(r.course.name)+'</h3><p>'+today(r)+' · '+modeLabel(r)+' · Started by '+esc(nameOf(r.creator))+' · Start on '+r.start+'</p><div class="row">'+a+'</div></section>';
 }).join('')||'<p>No active rounds.</p>')+homeSeasonBoard();
}
// Show eligible active players and preselect the viewer. Store one editable round handicap per selected player.
function playerPicker(draft,ambrose=false){
 const picked=new Map(draft?.map(p=>[p.id,p.hcp])??[[state.me,state.players.find(p=>p.id===state.me).hcp]]);
 const rows=state.players.filter(p=>p.active!==0).map(p=>{
  const selected=picked.has(p.id);
  return `<div class="invite-row"><label class="invite-choice"><input type="checkbox" name="p" value="${p.id}" ${selected?'checked':''} onchange="updatePicker(this.form)"><span>${esc(p.name)}</span></label>
   <label class="invite-hcp" ${selected?'':'hidden'}>Round HC<input aria-label="Round handicap for ${esc(p.name)}" type="number" name="h${p.id}" value="${picked.get(p.id)??p.hcp}" min="-18" max="54" required ${selected?'':'disabled'}></label></div>`;
 }).join('');
 return `<fieldset class="invite-list"><legend>Starting players</legend><p data-round-participation>${roundParticipationCopy(ambrose)}</p>
 <label>Find a player<input type="search" name="playerSearch" oninput="updatePicker(this.form)" placeholder="Search by name"></label>
 <p class="invite-count" aria-live="polite">${picked.size} selected</p>${rows}<p class="no-players" hidden>No matching players.</p></fieldset>`;
}
// Filter the starting roster in place while keeping selected rows visible and unselected handicap inputs disabled.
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
  // Disabled fields are omitted from FormData, so only selected players contribute handicap inputs.
  const hcp=row.querySelector('.invite-hcp');
  hcp.hidden=!checked;
  hcp.querySelector('input').disabled=!checked;
 }
 f.querySelector('.invite-count').textContent=selected+' selected';
 f.querySelector('.no-players').hidden=matches>0;
}
// Keep existing local course IDs while grouping imported tees in the round picker.
function courseOptions(records,selected){
 const groups=new Map();
 for(const course of records){
  const provider=course.provider;
  if(!provider)continue;
  if(!groups.has(provider.id))groups.set(provider.id,{name:provider.courseName||provider.clubName||course.name,tees:[]});
  groups.get(provider.id).tees.push(course);
 }
 return options(records.filter(c=>!c.provider),selected)+[...groups.values()].map(group=>
  '<optgroup label="'+esc(group.name)+'">'+options(group.tees,selected)+'</optgroup>').join('');
}
// Render the new-round form with round defaults and the starting roster controls.
function setupView(){
 if(!state.courses.length||!state.seasons.length)return '<h1>Create round</h1>'+section('Course and season required','Ask an administrator to add a course and season before starting.');
 const draft=roundSetup?.payload,course=draft?.course??state.defaultCourse;
 const season=state.seasons.find(s=>s.id===draft?.season)??state.seasons.find(s=>s.default)??state.seasons[0];
 const seasons=state.seasons.map(s=>({...s,name:s.name+' · '+modeLabel(s)}));
 return '<h1>Create round</h1>'+section('Round details',form('newRound','<label>Course<select name="course" required>'+(!course?'<option value="">Choose a course</option>':'')+
  courseOptions(state.courses,course)+'</select></label><label>Season<select name="season" onchange="updateRoundSetupLabel(this.form)">'+options(seasons,season.id)+'</select></label>'+
  input('Starting hole','start','number',draft?.start??1,'min="1" max="18"')+playerPicker(draft?.players,isAmbrose(season)),isAmbrose(season)?'Set up groups':'Start round'));
}
function updateRoundSetupLabel(form){
 const season=state.seasons.find(s=>s.id===Number(form.elements.season.value));
 form.querySelector('button.primary').textContent=isAmbrose(season)?'Set up groups':'Start round';
 form.querySelector('[data-round-participation]').textContent=roundParticipationCopy(isAmbrose(season));
}
// Request a card for the current player and open scoring at the round’s configured start after saving.
function join(id){rid=id;pid=state.me;const r=round();send({action:'join',id,player:pid,version:card()?.version??0},()=>{page='Score';hole=r.start;});}
// Map the stored novelty codes to the names shared by scoring and scorecards.
const nNames={A:'Asterisk',D:'Par 3 Driver',L:'Lefty/Righty'};
// A playing or finished card qualifies its player or group members to mark open cards.
const participates = r => ['playing','finished'].includes(r.cards[ownCardId(r)]?.status);
// Match the Worker’s scoring rules for active cards and manager corrections to finished cards.
const canScore = (r,c,id=pid) => c.status==='finished'
 ?manager(r)&&(!isAmbrose(r)||ownCardId(r)===Number(id))
 :!r.closed&&participates(r)&&c.status==='playing';
// Change the active card while leaving the current round and hole selected.
function selectScoringPlayer(player){
 pid=player;draw();
 if(isAmbrose(round()))document.querySelector('#scoring .player-picker select')?.focus();
}
// Prefer the current course’s valid green coordinates, falling back to the snapshot if the course is absent.
function selectedGreen(){
 const course=state.courses.find(c=>c.id===round().course.id) || round().course;
 const green=course.holes[hole-1];
 return green && Number.isFinite(green.latitude) && Math.abs(green.latitude)<=90 && Number.isFinite(green.longitude) && Math.abs(green.longitude)<=180 ? green : null;
}
// Compute the great-circle distance between two coordinates in decimal degrees, rounded to metres.
function greenDistance(from,to){
 const rad=Math.PI/180;
 const a=Math.sin((to.latitude-from.latitude)*rad/2)**2+
  Math.cos(from.latitude*rad)*Math.cos(to.latitude*rad)*Math.sin((to.longitude-from.longitude)*rad/2)**2;
 return Math.round(12742000*Math.asin(Math.sqrt(Math.min(1,a))));
}
// Track device location while the native modal is open, updating its live region with distance or error text.
// Releasing the watch on close stops updates for both the close button and Escape.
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
// Show the current hole’s stored stroke index in a modal with an accessible heading.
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
// Find usage on another hole of this card. Asterisk checks the current nine.
function usedNoveltyHole(c,flag,currentHole){
 const use=Object.entries(c.scores).find(([n,entry])=>
  +n!==currentHole&&entry.flags.includes(flag)&&(flag!=='A'||(+n<=9)===(currentHole<=9)));
 return use?Number(use[0]):null;
}
// Show existing usage without changing the card. Only Go to hole changes the selection.
function showNoveltyUse(flag){
 const usedHole=usedNoveltyHole(card(),flag,hole);
 if(usedHole===null)return;
 const dialog=document.createElement('dialog');
 dialog.className='novelty-use';
 dialog.setAttribute('aria-labelledby','novelty-use-title');
 dialog.innerHTML=`<h2 id="novelty-use-title">${esc(nNames[flag])} was used on hole ${usedHole}</h2>
  <div class="row"><button type="button" autofocus>Close</button><button type="button" class="primary">Go to hole</button></div>`;
 const [close,jump]=dialog.querySelectorAll('button');
 close.onclick=()=>dialog.close();
 jump.onclick=()=>dialog.close('jump');
 dialog.onclose=()=>{
  dialog.remove();
  if(!state||state.registration||page!=='Score')return;
  if(dialog.returnValue==='jump'){
   hole=usedHole;
   draw();
   document.querySelector('.hole-number')?.focus();
  }else{
   // The scoring view might have refreshed while the dialog was open.
   $('novelty-'+flag)?.focus();
  }
 };
 document.body.append(dialog);
 dialog.showModal();
}
// Render the current hole, selected player, calculated metrics and scoring controls.
// Used novelty buttons open the usage dialog instead of sending a score edit.
function scoreView(){
 const r=round(),c=card(),h=r.course.holes[hole-1],v=result(r,c,hole),s=c.scores[hole],editable=canScore(r,c),locked=!online||!editable;
 const novelty=(!isAmbrose(r)||r.ambrose.novelties?Object.keys(nNames):[]).map(f=>{
  if(usedNoveltyHole(c,f,hole)!==null){
   const description=f==='A'?'novelty-used-nine':'novelty-used-round';
   return `<button id="novelty-${f}" type="button" aria-haspopup="dialog" aria-describedby="${description}" onclick="showNoveltyUse('${f}')">${esc(nNames[f])}<span class="novelty-lock" aria-hidden="true"></span></button>`;
  }
  const active=s?.flags.includes(f)??false;
  const disabled=locked||!s||s.raw==='P'||f==='D'&&h.par!==3;
  return `<button type="button" aria-pressed="${active}" onclick="editScore('flag','${f}')" ${disabled?'disabled':''}>${esc(nNames[f])}</button>`;
 }).join('');
 const totalPoints=totals(r,c).points;
 // Give each stroke stepper button an accessible action name.
 const step=(label,mode,symbol)=>`<button type="button" aria-label="${label}" onclick="editScore('${mode}')" ${locked?'disabled':''}>${symbol}</button>`;
 return `<div class="score-page">
   <div class="hole-head">
     <p class="course">${esc(r.course.name)}</p>
     <div class="hole-switch"><button aria-label="Previous hole" onclick="moveHole(-1)">←</button>
       <h1><button class="hole-number" type="button" aria-label="Hole ${hole}, open scorecard" title="Open scorecard" onclick="go('Card')"><small>Hole</small>${hole}</button></h1><button aria-label="Next hole" onclick="moveHole(1)">→</button></div>
   </div>
   <section id="scoring">
     ${editable?'':'<p>Score entry is unavailable for this card.</p>'}
     <div class="player-line"><label class="player-picker${isAmbrose(r)?' group-scoring-name':''}"><span aria-hidden="true">${isAmbrose(r)?'Group: ':''}${esc(cardName(r,pid))}</span><select aria-label="Scoring for" onchange="selectScoringPlayer(+this.value)">${options(Object.keys(r.cards).map(id=>({id,name:cardName(r,id)})),pid)}</select></label><strong aria-label="Round handicap ${c.hcp}">HC ${c.hcp}</strong></div>
     ${isAmbrose(r)&&c.lastEditors?.[hole]?'<p>Last edited by '+esc(nameOf(c.lastEditors[hole]))+'</p>':''}
     <div class="stepper">${step('Decrease strokes','minus','−')}<div><b>${v?v.raw:'—'}</b><small>${isAmbrose(r)?'Gross strokes':'Actual strokes'}</small></div>${step('Increase strokes','plus','+')}</div>
     <div class="score-stats"><div><span class="shots-label">Shots<button class="stroke-info" type="button" aria-label="Hole stroke index" aria-haspopup="dialog" onclick="showStrokeIndex()">ⓘ</button></span><b>${shots(c.hcp,h.si)}</b></div><div>Hole points<b>${holePointsDisplay(v)}</b></div><button class="total-points" type="button" aria-label="Total points ${totalPoints}, open scorecard" title="Open scorecard" onclick="go('Card')">Total points<b>${totalPoints}</b></button></div>
     <div class="quick-score"><button class="par-button" type="button" onclick="editScore('par')" ${locked?'disabled':''}>Par <strong>${h.par}</strong></button>${button('Pick up',"editScore('pickup')",'',locked)}${selectedGreen()?button('Distance','showGreenDistance()'):''}</div>
     ${isAmbrose(r)&&r.ambrose.minimumDrives!==undefined?driveScoringView(r,pid,locked):''}
     <div class="adjusted"><span>${isAmbrose(r)?'Net strokes':'Adjusted strokes'} <b>${v?(isAmbrose(r)&&v.adj!=='P'?v.adj-shots(c.hcp,h.si):v.adj):'—'}</b></span>${button('Clear score',"editScore('clear')",'link',locked||!s)}</div>
     ${novelty?'<h3>Novelties</h3><div class="row novelties">'+novelty+'</div>':''}
     <span id="novelty-used-nine" hidden>Already used on this nine</span>
     <span id="novelty-used-round" hidden>Already used this round</span>
   </section>
   <div class="round-links">${button('Live leaderboard',"go('Round board')")}${editable&&c.status==='playing'&&(!isAmbrose(r)||pid===ownCardId(r))?button(isAmbrose(r)?'Finish group card':pid===state.me?'Finish my card':'Finish '+nameOf(pid)+'’s card',"changeStatus('finish',"+pid+")",'',locked):''}</div>
 </div>`;
}
// Convert a scoring control into a replacement score, pickup, novelty toggle or deletion.
// Send the card version and require a reason when correcting a finished card.
function editScore(mode,flag){
 if(!online||pending)return;
 const r=round(),c=card();
 if(!canScore(r,c))return;
 // Use par as the starting stroke count on a blank hole. Copy flags before editing the proposed score.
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
// Open confirmation for a finish, withdrawal or no-show, remembering the player and reviewed version.
function changeStatus(action,player){
 const r=round(),c=r.cards[player],t=totals(r,c);
 if(action==='finish'&&!t.played){note('Score at least one hole or use Withdraw on the round leaderboard.');return;}
 if(action==='finish'&&isAmbrose(r)&&r.ambrose.minimumDrives!==undefined&&driveProgress(r,player).needed){
  note('Each team member must meet the minimum selected drives. Check the drive tally.');return;
 }
 statusReview={action,player,id:rid,version:c.version,from:page};
 go('Confirm status');
}
// Show the intended transition, relevant card totals and the cancel and confirmation controls.
function statusView(){
 const {action,player,from}=statusReview;
 const c=round().cards[player],t=totals(round(),c);
 const blank=Array.from({length:18},(_,i)=>i+1).filter(n=>!c.scores[n]);
 const group=isAmbrose(round());
 const verb={finish:group?'Finish group card':'Finish card',withdraw:group?'Withdraw group':'Withdraw player',absent:'Mark no-show'}[action];
 const summary=action==='finish'?t.points+' points from '+t.played+' scored holes. Unscored holes: '+(blank.join(', ')||'none')+'. This card will count towards the season now.':
 action==='withdraw'?'This card will be marked withdrawn and excluded from the season standings.':group?'This group will be recorded as a no-show.':'This player will be recorded as a no-show.';
 return '<h1>'+verb+'</h1>'+section(cardName(round(),player),'<p>'+esc(summary)+'</p><div class="row">'+button('Cancel','go('+JSON.stringify(from)+')')+button(verb,'confirmStatus()','primary',!online)+'</div>');
}
// Reject a card that changed since confirmation opened. Save the status change and return to the leaderboard.
async function confirmStatus(){
 const {action,player,id,version}=statusReview;
 if(round().cards[player].version!==version){go('Round board');note('This card has changed. Review it before trying again.');return;}
 await send({action,player,id,version},()=>{page='Round board';note({finish:'Card finished. Season standings updated.',withdraw:isAmbrose(round())?'Group withdrawn.':'Player withdrawn.',absent:isAmbrose(round())?'Group marked as a no-show.':'Player marked as a no-show.'}[action]);});
}
// Render the selected card’s hole rows, half-round subtotals and total. Editable holes link back to scoring.
function cardView(){
 const r=round(),c=card(),canEdit=canScore(r,c);
 if(isAmbrose(r))return ambroseCard(r,c,canEdit);
 let rows='';
 for(let n=1;n<=18;n++){
 const v=result(r,c,n),flags=c.scores[n]?.flags.map(f=>nNames[f]).join(', ');
 rows+=row([canEdit?button('Hole '+n,'hole='+n+";go('Score')",'link'):n,r.course.holes[n-1].par,v?.raw??'—',v?.adj??'—',holePointsDisplay(v),esc(flags)]);
 if(n===9||n===18){const t=totals(r,c,n-8,n);rows+=row([n===9?'Front nine':'Back nine','',strokes(t,'raw'),strokes(t,'adj'),t.points,''],'total');}
 }
 // Add the final totals after the individual holes and both nine-hole subtotals.
 const t=totals(r,c);rows+=row(['Total','',strokes(t,'raw'),strokes(t,'adj'),t.points,''],'total');
 const back=cardFromScoring?'<p>'+button('Back to scoring',"go('Score')")+'</p>':'';
 return '<h1 id="scorecard-heading" tabindex="-1">Scorecard</h1>'+back+'<p>'+esc(nameOf(pid))+' · '+esc(r.course.name)+' · Handicap '+c.hcp+'</p>'+section(today(r),table(['Hole','Par','Actual','Adjusted','Points','Novelty'],rows))+'<div class="row">'+button('Round leaderboard',"go('Round board')")+backToSeasonRounds()+(canEdit&&!cardFromScoring?button(c.status==='finished'?'Correct a hole':'Resume scoring',"go('Score')"):'')+'</div>';
}
// Rank cards by round points. Show participation actions appropriate to the viewer, card status and round closure.
function boardView(){
 const r=round(),entries=Object.entries(r.cards).map(([id,c])=>({id:+id,c,t:totals(r,c)})).sort((a,b)=>b.t.points-a.t.points);
 if(isAmbrose(r))return ambroseBoard(r,entries);
 const rows=entries.map(({id,c,t})=>row([button(nameOf(id),'pid='+id+";go('Card')",'link'),esc(c.status),t.played,strokes(t,'raw'),strokes(t,'adj'),t.points])).join('');
 let actions='';
 for(const {id,c,t} of entries){
 if(manager(r)&&c.status==='playing'&&!t.played)actions+=button('No-show · '+nameOf(id),"changeStatus('absent',"+id+")");
 if((manager(r)||id===state.me)&&['invited','playing'].includes(c.status))actions+=button('Withdraw · '+nameOf(id),"changeStatus('withdraw',"+id+")");
 }
 const own=r.cards[state.me];let resume='';
 if(participates(r)&&!r.closed&&Object.values(r.cards).some(c=>c.status==='playing'))resume=button('Open scoring','pid=state.me;go("Score")','primary');
 if(!r.closed&&(!own||own.status==='invited'))resume=button('Join round','join('+rid+')','primary');
 return '<h1>Round leaderboard</h1><p>'+esc(r.course.name)+' · '+today(r)+' · '+(r.closed?'Final':'Live')+'</p>'+backToSeasonRounds()+section('Standings',table(['Player','Status','Holes','Actual','Adjusted','Points'],rows))+resume+(actions?'<details><summary>Manage participation</summary><div class="row">'+actions+'</div></details>':'');
}
// Select a season by ID, default or fallback and display its qualification thresholds and full table.
function seasonView(){
 if(!state.seasons.length)return '<h1>Season standings</h1><p>No seasons yet.</p>';
 const s=state.seasons.find(x=>x.id==sid)||state.seasons.find(x=>x.default)||state.seasons[0];sid=s.id;
 return '<h1>Season standings</h1><label>Season<select id="season-picker" onchange="sid=+this.value;draw()">'+options(state.seasons,sid)+'</select></label>'+section(s.name,'<p>'+modeLabel(s)+'</p><p>Title eligibility: '+s.minimum+' qualifying rounds of at least '+s.holes+' scored holes each.</p>'+seasonTable(s))+seasonRoundHistory(s);
}
// List every recorded round for the selected season, latest first with ID as a tie-breaker.
function seasonRoundHistory(season){
 const rounds=state.rounds.filter(r=>r.season===season.id).sort((a,b)=>b.stamp-a.stamp||b.id-a.id);
 if(!rounds.length)return section('Round history','<p>No rounds recorded for this season.</p>');
 const rows=rounds.map(r=>'<li id="season-round-'+r.id+'">'+
  button(r.course.name+' · '+today(r),'openRound('+r.id+','+ownCardId(r)+',"Round board")','link')+
  '<p>'+esc(modeLabel(r))+' · '+(r.closed?'Final':'Live')+'</p>'+roundHistoryParticipants(r)+'</li>').join('');
 return section('Round history','<div id="season-round-list" class="season-round-list" data-season="'+season.id+
  '" role="region" aria-label="Season round history" tabindex="0"><ul>'+rows+'</ul></div>');
}
// List playing and finished entries, plus withdrawals with a hole already scored.
function roundHistoryParticipants(r){
 const eligible=Object.entries(r.cards).filter(([id,c])=>!r.unjoinedCards?.includes(id)&&
  (c.status==='playing'||c.status==='finished'||(c.status==='withdrawn'&&Object.keys(c.scores).length)));
 if(isAmbrose(r)&&eligible.length)return eligible.map(([id])=>{
  const group=r.groups[id],members=groupMembers(group);
  return '<p class="round-history-people"><strong>'+esc(group.name)+'</strong>'+
   (members?' · '+esc(members):'')+'</p>';
 }).join('');
 const names=eligible.map(([id])=>nameOf(id)).filter(Boolean);
 return '<p class="round-history-people">'+(names.length?esc(names.join(', ')):'No participants recorded.')+'</p>';
}
// Provide the compact points-per-hole summary for the default season on the Rounds screen.
function homeSeasonBoard(){
 const season=state.seasons.find(s=>s.default);
 if(!season)return section('Season leaderboard','<p>No default season set.</p>');
 return section('Season leaderboard','<h3>'+esc(season.name)+'</h3>'+seasonTable(season,true)+
  button('View full standings','sid='+season.id+";go('Season')"));
}
// Aggregate finished cards for the selected season. Qualifying rounds count towards eligibility separately.
// Rank by the exact points-to-holes ratio, then format the display to two decimal places.
function seasonTable(s,compact=false){
 const participants=new Map();
 const ambrose=isAmbrose(s),fixed=ambrose&&s.standings==='fixed';
 for(const r of state.rounds.filter(x=>x.season===s.id))for(const [id,c] of Object.entries(r.cards)){
  if(c.status==='no-show'||c.status==='invited'||c.status==='withdrawn'&&!Object.keys(c.scores).length)continue;
  if(ambrose&&c.status!=='finished')continue;
  const group=r.groups?.[id];
  const total=c.status==='finished'?totals(r,c):null;
  const recipients=group?(fixed?[group.teamId]:Object.keys(group.members)):[id];
  for(const recipient of recipients){
   const name=fixed?(s.teams?.find(team=>team.id===recipient)?.name??group.name):nameOf(recipient);
   if(!participants.has(recipient))participants.set(recipient,{name,points:0,holes:0,finished:0,qual:0});
   const p=participants.get(recipient);
   if(total){
    p.points+=total.points;p.holes+=total.played;p.finished++;
    if(total.played>=s.holes)p.qual++;
   }
  }
 }
 // Sort by cross multiplication to compare ratios without rounding. Players with scored holes appear first.
 const list=[...participants.values()].sort((a,b)=>Number(b.holes>0)-Number(a.holes>0)||b.points*a.holes-a.points*b.holes);
 let rank=0,previous=null;
 const rows=list.map((p,i)=>{if(!previous||p.points*previous.holes!==previous.points*p.holes)rank=i+1;previous=p;
 const cells=[p.holes?rank:'—',esc(p.name)];
 if(!compact)cells.push(p.finished,p.qual,p.holes);
 cells.push(p.holes?(p.points/p.holes).toFixed(2):'—');
 if(!compact)cells.push(p.qual>=s.minimum?'Eligible':'Provisional');
 return row(cells);}).join('');
 if(!rows)return '<p>No standings yet for this season.</p>';
 const subject=fixed?'Team':'Player';
 const columns=compact?['Rank',subject,'Pts/hole']:['Rank',subject,'Rounds','Qualifying','Holes','Pts/hole','Eligibility'];
 const policy=ambrose?'<p>'+(fixed?'Fixed teams · Each finished team card counts once.':'Rotating groups · Players receive their group’s finished result once per round.')+'</p>':'';
 return policy+(ambrose?ambroseTable('Ambrose season standings',columns,rows):table(columns,rows));
}
// Remember disclosure and scroll positions only while the History screen is active.
const historyPanels = new Map();
// Measure the sixth row to cap tall lists while retaining scrolling. Recalculate after expansion or resize.
function sizeHistoryLists(){
 for(const panel of document.querySelectorAll('.history-panel[open]')){
  const list=panel.querySelector('.history-list');
  const records=list.querySelectorAll('tbody tr, :scope > p');
  if(records.length<=6){list.style.maxHeight='';continue;}
  const height=records[5].getBoundingClientRect().bottom-list.getBoundingClientRect().top+list.scrollTop;
  list.style.maxHeight=Math.ceil(height+list.offsetHeight-list.clientHeight)+'px';
 }
}
// Keep the open History lists sized to the available layout.
window.addEventListener('resize',sizeHistoryLists);
// Render a keyboard-scrollable region inside a disclosure, restoring the open state when available.
function historyPanel(id, heading, content){
 const expanded = historyPanels.get(id)?.open ?? true;
 return `<details class="history-panel" ontoggle="if(this.open)sizeHistoryLists()" id="${id}" ${expanded?'open':''}><summary>${heading}</summary><div class="history-list" role="region" aria-label="${heading}" tabindex="0">${content}</div></details>`;
}
// List the viewer’s finished cards and leaderboards for all closed rounds.
function historyView(){
 const mine=state.rounds.filter(r=>r.cards[ownCardId(r)]?.status==='finished');
 const rows=mine.map(r=>{
  const id=ownCardId(r),t=totals(r,r.cards[id]),label=r.course.name+(isAmbrose(r)?' · '+cardName(r,id):'');
  return row([button(label,'openRound('+r.id+','+id+",'Card')",'link'),today(r),t.played,strokes(t,'raw'),strokes(t,'adj'),t.points]);
 }).join('');
 return '<h1>History</h1>'+historyPanel('finished-cards','My finished rounds',rows?table(['Course','Date','Holes','Actual','Adjusted','Points'],rows):'No finished cards yet.')+historyPanel('final-boards','Final round leaderboards',state.rounds.filter(r=>r.closed).map(r=>'<p>'+button(r.course.name+' · '+today(r),'openRound('+r.id+','+state.me+",'Round board')",'link')+'</p>').join('')||'No closed rounds yet.');
}
// Render self-service fields or the administrator’s editor. Original values support conditional updates on save.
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
// Store the currently configured default course with the form so the server can detect a concurrent change.
function defaultSnapshot(){
 return '<input type="hidden" name="previousDefault" value="'+(state.defaultCourse??'')+'">';
}
// Ask before replacing or clearing an existing default. Resolve false on cancel or Escape.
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
// Render either season eligibility fields or all 18 course rows, including optional distance and coordinate fields.
function recordFields(kind,record={}){
 if(kind==='season')return input('Season name','name','text',record.name)+input('Qualifying rounds required','minimum','number',record.minimum??1,'min="1" max="999"')+input('Minimum holes per qualifying round','holes','number',record.holes??9,'min="1" max="18"')+seasonFormatFields(record);
 const fields=[['metres','m','Distance',1,1500],['par','p','Par',2,7],['si','s','Stroke index',1,18]];
 let html=input('Course name','name','text',record.name)+defaultSnapshot()+'<label class="inline"><input type="checkbox" name="makeDefault" '+(record.id && record.id===state.defaultCourse?'checked':'')+'> Set as default course</label><div class="holegrid"><b>Hole</b><b>Metres (optional)</b><b>Par</b><b>Index</b></div>';
 for(let i=0;i<18;i++){
  html+='<div class="holegrid"><b>'+(i+1)+'</b>'+fields.map(([key,prefix,title,min,max])=>'<input aria-label="'+title+' for hole '+(i+1)+'" type="number" name="'+prefix+(i+1)+'" value="'+esc(record.holes?.[i]?.[key])+'" min="'+min+'" max="'+max+'"'+(key==='metres'?'':' required')+'>').join('')+'</div>';
  html+='<div class="green-coordinates">'+[['latitude',90],['longitude',180]].map(([key,max])=>
   '<label>'+key[0].toUpperCase()+key.slice(1)+'<input aria-label="'+key+' for hole '+(i+1)+'" type="number" step="any" min="-'+max+'" max="'+max+'" name="'+key+(i+1)+'" value="'+esc(record.holes?.[i]?.[key])+'"></label>').join('')+'</div>';
 }
 return html;
}
// Capture the original course or season record for editing, including its optimistic revision.
function editRecord(kind,id){
 const list=kind==='season'?state.seasons:state.courses;
 editing={kind,record:list.find(x=>x.id===id)};
 go('Edit record');
}
// Render the selected course or season editor and its save and cancel actions.
function editView(){
 const {kind,record}=editing;
 const help=kind==='course'?'Changes apply to newly created rounds. Existing scorecards keep their course details.':'Eligibility changes apply to all finished cards in this season.';
 const lookup=kind==='course'?section('GolfCourseAPI',
  (record.provider?'<p>Linked tee '+esc(record.provider.teeName)+' · Last refreshed '+today({stamp:record.provider.refreshedAt})+'</p>':'<p>Manual course.</p>')+
  '<div class="row">'+(record.provider?button('Refresh from GolfCourseAPI','openCourseTools("refresh",'+record.id+')')
   :button('Link to GolfCourseAPI','openCourseTools("search",'+record.id+')'))+'<span id="course-provider-'+record.id+'"></span></div>'):'';
 return '<h1>Edit '+kind+'</h1><p>'+help+'</p>'+section(record.name,form('editRecord',recordFields(kind,record),'Save changes'))+lookup+button('Cancel',"go('Admin')");
}
// Group administrator controls into disclosures for roster management, course setup, seasons and defaults.
function adminView(){
 // Group related administrator actions in a native disclosure.
 const detail=(title,contents)=>'<details><summary>'+title+'</summary>'+contents+'</details>';
 return '<h1>Club administration</h1>'+button('Pending registrations',"go('Pending registrations')")+detail('Create player',form('player',input('Display name','name')+input('Player’s ChatGPT email','email','email')+input('Social handicap','hcp','number',0,'min="-18" max="54"'),'Create player'))+
 detail('Update player profile',form('chooseProfile','<label>Player<select name="player">'+options(state.players,state.me)+'</select></label>','Edit profile'))+
 detail('Create course',
  section('Golf Course API','<p>Search for a golf course, preview its tees and hole data, and import a tee into Summer Cup.</p>'+
   button('Search and import courses','openCourseTools()'))+
  '<h2>Add a course manually</h2>'+form('course',recordFields('course'),'Save course'))+
 (state.courses.length?detail('Edit a course',form('chooseCourse','<label>Course<select name="record">'+options(state.courses)+'</select></label>','Edit course')):'')+
 (state.courses.length?detail('Default course',form('defaultCourse',defaultSnapshot()+'<label>Default course<select name="courseId">'+options(state.courses,state.defaultCourse)+'</select></label>','Save default')):'')+
 detail('Create season',form('season',recordFields('season'),'Create season'))+
 (state.seasons.length?detail('Edit a season',form('chooseSeason','<label>Season<select name="record">'+options(state.seasons)+'</select></label>','Edit season')):'')+
 (state.seasons.length?detail('Default season',form('default','<label>Default season<select name="seasonId">'+options(state.seasons,state.seasons.find(s=>s.default)?.id)+'</select></label>','Save default')):'');
}
// Navigate the top-level window to the platform sign-out route so the Sites session can be cleared.
function logout(){window.top.location.href='/signout-with-chatgpt?return_to=%2F';}
// Translate native form data into the Worker’s action payloads.
// Unchecked fields use FormData.has, repeated roster IDs use getAll, and numeric fields are converted explicitly.
document.addEventListener('submit',async e=>{
 e.preventDefault();const f=e.target,data=new FormData(f),d=Object.fromEntries(data);
 const formId=f.getAttribute('id');
 try{
 
 if(formId==='register'){await send({action:'register',name:d.name,hcp:d.hcp.trim()===''?null:Number(d.hcp)});return;}
 if(formId==='newRound'){
  const season=state.seasons.find(s=>s.id===Number(d.season));
  const players=data.getAll('p').map(id=>({id:+id,hcp:+d['h'+id]}));
  if(!players.length){note('Choose at least one player.');return;}
  const payload={action:'round',season:season.id,seasonRevision:season.revision,course:+d.course,start:+d.start,players};
  if(isAmbrose(season)){startAmbroseSetup(payload,season);return;}
  await send(payload,out=>{rid=out.id;pid=state.me;hole=+d.start;page='Round board';roundSetup=null;});return;
 }
 if(formId==='ambroseRound'){await finishAmbroseSetup(f);return;}
 if(formId==='reviewGroups'){prepareGroupReview(f);return;}
 if(formId==='confirmGroups'){await saveGroupReview(data);return;}
 // Creation has no ID or revision. An edit uses the version captured when the form opened.
 if(['editRecord','course','season'].includes(formId)){
  const edit=formId==='editRecord',kind=edit?editing.kind:formId;
  const payload={name:d.name,action:kind};
  if(edit)Object.assign(payload,{id:editing.record.id,revision:editing.record.revision});
  if(kind==='course')payload.holes=Array.from({length:18},(_,i)=>({par:+d['p'+(i+1)],metres:d['m'+(i+1)]?+d['m'+(i+1)]:null,latitude:d['latitude'+(i+1)]?Number(d['latitude'+(i+1)]):null,longitude:d['longitude'+(i+1)]?Number(d['longitude'+(i+1)]):null,si:+d['s'+(i+1)]}));
  else{
   const format=d.format??editing?.record.format??'individual';
   Object.assign(payload,{minimum:+d.minimum,holes:+d.holes,format});
   if(format==='ambrose'){
    const standings=d.standings??editing?.record.standings??'rotating';
    const ids=data.getAll('teamId');
    const teams=data.getAll('teamName').flatMap((name,i)=>name.trim()||ids[i]?[{id:ids[i]?Number(ids[i]):null,name}]:[]);
    Object.assign(payload,{standings,novelties:data.has('novelties'),teams,
     minimumDrives:Number(d.minimumDrives),extraPutt:data.has('extraPutt')});
   }
  }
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
 if(formId==='chooseCourse'||formId==='chooseSeason'){
  editRecord(formId==='chooseCourse'?'course':'season',Number(d.record));return;
 }
 if(formId==='profile'){
  // Send optional admin-only fields only when they changed, with their original values for conflict checks.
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
// Restore state on reconnect and poll visible pages every 2.5 seconds when no save is in progress.
// The first forced refresh also handles the anonymous sign-in view.
window.addEventListener('offline',offline);
window.addEventListener('online',()=>refresh(true).catch(offline));
setInterval(()=>{if(state&&!pending&&document.visibilityState==='visible')refresh().catch(e=>{if(state)offline();});},2500);
refresh(true).catch(e=>{if(!state){loginView();if(e.message!=='Sign in to continue.')note(e.message);}});

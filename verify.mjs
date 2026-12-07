// Exercise the built Worker and selected browser render functions with synthetic data and in-memory SQLite.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import worker from './dist/server/index.js';
// Apply the migrations in order. Insert the fixture owner before the active-status migration to test existing rows.
const sql=new DatabaseSync(':memory:');
for(const {tag} of JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries){
 sql.exec(readFileSync('drizzle/'+tag+'.sql','utf8'));
 if(tag==='0000_club')sql.prepare("INSERT INTO players(email,name,hcp,admin) VALUES(?,?,0,1)").run('owner@example.org','owner');
}
assert.equal(sql.prepare("SELECT active FROM players WHERE email='owner@example.org'").get().active,1);
// Adapt local SQLite statements to D1-shaped results and change metadata.
function stmt(query,args=[]){const s=sql.prepare(query);return {bind:(...a)=>stmt(query,a),first:()=>s.get(...args),all:()=>({results:s.all(...args)}),run:()=>{const x=s.run(...args);return {meta:{changes:x.changes,last_row_id:x.lastInsertRowid}};}};}
// Provide the Worker’s local DB binding, including results for statements using RETURNING.
const DB={prepare:stmt,batch:stmts=>stmts.map(s=>s.all())};
// Invoke the Worker as a fixture identity. Assert the expected success or failure and return the parsed body.
async function call(who,d,fail=false,email=who+'@example.org'){
 const headers={'Content-Type':'application/json','oai-authenticated-user-id':who,'oai-authenticated-user-email':email};
 const res=await worker.fetch(new Request('https://club.test/'+(d?'action':'state'),{headers,method:d?'POST':'GET',body:d?JSON.stringify(d):undefined}),{DB});const out=await res.json();assert.equal(res.ok,!fail,JSON.stringify(out));return out;
}
// Set up the fixture club. Exercise score validation, novelty caps, pickups, closure and finished-card corrections.
const owner=(await call('owner')).me;
assert.deepEqual(await call('unknown'),{registration:'unregistered',email:'unknown@example.org'});
for(const name of ['Sam','Jo'])await call('owner',{action:'player',name,email:name.toLowerCase()+'@example.org',hcp:19});
const sam=(await call('sam')).me,jo=(await call('jo')).me;
const holes=Array.from({length:18},(_,i)=>({metres:200,par:i===0?3:4,si:i+1}));
[holes[9].si,holes[10].si]=[holes[10].si,holes[9].si];
const {id:course}=await call('owner',{action:'course',name:'Test course',holes});
const {id:season}=await call('owner',{action:'season',name:'Summer',minimum:2,holes:9});
const {id}=await call('sam',{action:'round',course,season,start:10,players:[owner,sam,jo].map(id=>({id,hcp:19}))});
// Post a card action against the fixture round with the caller, target player and expected card version.
async function act(who,player,action,version,extra={},fail=false){return call(who,{action,player,id,version,...extra},fail);}
await act('sam',sam,'score',0,{hole:1,score:{raw:3,flags:['A','D','L']}});
await act('sam',sam,'score',1,{hole:2,score:{raw:4,flags:['A']}},true);
await act('sam',sam,'score',1,{hole:10,score:{raw:'P',flags:[]}});
await act('sam',sam,'finish',2);
let st=await call('owner');assert.equal(st.rounds[0].closed,false);
// Load browser definitions into a VM with lightweight DOM stubs. Hold back bootstrap network polling.
const context={document:{querySelectorAll(){return [];},addEventListener(){},getElementById(){return {}; }},window:{addEventListener(){}},setInterval(){},structuredClone,st};
vm.createContext(context);const ui=readFileSync('app.js','utf8').split('window.addEventListener(\'offline\'')[0];
vm.runInContext(readFileSync('ambrose-ui.js','utf8')+'\n'+ui+'\nstate=st;',context);
assert.equal(vm.runInContext('totals(state.rounds[0],state.rounds[0].cards['+sam+']).played',context),2);
assert.equal(vm.runInContext('result(state.rounds[0],state.rounds[0].cards['+sam+'],1).adj',context),1);
assert.match(vm.runInContext('seasonView()',context),/3\.00/);
vm.runInContext('rid='+id+';pid='+sam+';hole=10',context);
assert.match(vm.runInContext('scoreView()',context),/Hole points<b>.*💩/);
assert.match(vm.runInContext('cardView()',context),/💩/);
assert.equal(vm.runInContext('result(round(),card(),10).points',context),0);
assert.equal(vm.runInContext('totals(round(),card()).points',context),6);
assert.equal(vm.runInContext('holePointsDisplay(result(round(),card(),2))',context),'—');
assert.match(vm.runInContext("holePointsDisplay(result(round(),{hcp:0,scores:{1:{raw:6,flags:[]}}},1))",context),/💩/);
await act('jo',sam,'score',3,{hole:1,score:null,reason:'Test'},true);
await act('sam',jo,'absent',0);await act('owner',owner,'withdraw',0);
st=await call('sam');assert.equal(st.rounds[0].closed,true);
await act('sam',sam,'score',3,{hole:1,score:{raw:4,flags:[]},reason:'Verified gross score'});
await act('sam',sam,'score',3,{hole:1,score:null,reason:'Stale update'},true);
assert.equal((await call('owner')).rounds[0].cards[sam].scores[1].raw,4);
console.log('Passed player access, score entry, concurrent-change checks, novelty limits, pickups, partial standings, group closure and correction checks.');
// Check that course and season edits affect intended records while round snapshots remain historical.
const editedHoles=holes.map(h=>({...h,metres:h.metres+20}));
const editCourse={action:'course',id:course,revision:0,name:'Updated tees',holes:editedHoles};
await call('sam',editCourse,true);
await call('owner',editCourse);
await call('owner',editCourse,true);
const editSeason={action:'season',id:season,revision:0,name:'Summer Cup',minimum:1,holes:2};
await call('owner',editSeason);
await call('sam',{action:'displayName',name:'Sammy',player:owner});
let resultState=await call('sam');
const regional=JSON.parse(readFileSync('geelong-courses.json','utf8'));
assert.equal(resultState.courses.length,regional.length+1);
for(const expected of regional){
 const imported=resultState.courses.filter(c=>c.name===expected.name);
 assert.equal(imported.length,1);
 assert.deepEqual(imported[0].holes,expected.holes);
 assert.equal(expected.holes.length,18);
 assert.deepEqual(expected.holes.map(h=>h.si).sort((a,b)=>a-b),Array.from({length:18},(_,i)=>i+1));
}
assert.equal(resultState.courses[0].holes[0].metres,220);
assert.equal(resultState.rounds[0].course.holes[0].metres,200);
assert.equal(resultState.seasons[0].default,true);
assert.equal(resultState.players.find(p=>p.id===sam).name,'Sammy');
assert.equal(resultState.players.find(p=>p.id===owner).name,'owner');
context.st=resultState;
vm.runInContext('state=st',context);
assert.match(vm.runInContext('seasonView()',context),/Eligible/);
assert.match(vm.runInContext('editRecord("course",state.courses[0].id);editView()',Object.assign(context,{window:{scrollTo(){}}})),/value="220"/);
console.log('Passed existing course and season edits, snapshot preservation, eligibility recalculation, edit conflict and self-managed name checks.');
// Exercise the finish review and withdrawal sequence through the browser handlers.
const testRound=(await call('sam',{action:'round',course,season,start:1,players:[sam,jo].map(id=>({id,hcp:0}))})).id;
await call('sam',{action:'score',id:testRound,player:sam,version:0,hole:1,score:{raw:4,flags:[]}});
context.st=await call('sam');
context.fetch=(path,options={})=>worker.fetch(new Request('https://club.test'+path,{...options,headers:{...options.headers,'oai-authenticated-user-id':'sam','oai-authenticated-user-email':'sam@example.org'}}),{DB});
vm.runInContext('state=st;openRound('+testRound+','+sam+',"Score");changeStatus("finish",'+sam+')',context);
assert.match(vm.runInContext('statusView()',context),/Finish card/);
await vm.runInContext('confirmStatus()',context);
assert.equal(vm.runInContext('round().cards[state.me].status',context),'finished');
vm.runInContext('changeStatus("withdraw",'+jo+')',context);
assert.match(vm.runInContext('statusView()',context),/Withdraw player/);
await vm.runInContext('confirmStatus()',context);
assert.equal(vm.runInContext('round().closed',context),true);
assert.equal(vm.runInContext('round().cards['+jo+'].status',context),'withdrawn');
console.log('Passed scoring-screen finish and leaderboard withdrawal confirmation flows.');
// Mark a playing partner’s card and verify hole navigation, stroke index modal state, and authorization.
const sharedRound=(await call('sam',{action:'round',course,season,start:10,players:[sam,jo].map(id=>({id,hcp:id===sam?0:19}))})).id;
const scoreJo={action:'score',id:sharedRound,player:jo,version:0,hole:10,score:{raw:5,flags:[]}};
await call('owner',scoreJo,true);
await call('sam',{...scoreJo,player:owner,version:0},true);
context.st=await call('sam');
vm.runInContext('state=st;openRound('+sharedRound+',state.me,"Score")',context);
assert.match(vm.runInContext('scoreView()',context),/class="player-picker".*<select aria-label="Scoring for".*selected>Sammy/);
await vm.runInContext('editScore("par")',context);
vm.runInContext('selectScoringPlayer('+jo+')',context);
assert.equal(vm.runInContext('hole',context),10);
assert.match(vm.runInContext('scoreView()',context),/selected>Jo/);
assert.doesNotMatch(vm.runInContext('scoreView()',context),/Finish my card/);
await vm.runInContext('editScore("plus")',context);
await call('jo',{...scoreJo,score:{raw:9,flags:[]}},true);
vm.runInContext('selectScoringPlayer(state.me)',context);
assert.equal(vm.runInContext('card().scores[hole].raw',context),4);
vm.runInContext('selectScoringPlayer('+jo+')',context);
assert.equal(vm.runInContext('card().scores[hole].raw',context),5);
assert.equal(vm.runInContext('card().hcp',context),19);
// Asterisk stays within its nine, while the other novelties search the whole card.
const usageCard={scores:{2:{flags:['A','L']},12:{flags:['A','D']}}};
context.usageCard=usageCard;
for(const [flag,currentHole,expected] of [['A',4,2],['A',10,12],['A',2,null],['D',4,12],['L',10,2]]){
 assert.equal(vm.runInContext('usedNoveltyHole(usageCard,'+JSON.stringify(flag)+','+currentHole+')',context),expected);
}
delete context.usageCard;
const closeStrokeIndex={};
let strokeDialog;
context.document.createElement=tag=>{
 assert.equal(tag,'dialog');
 return {
  setAttribute(name,value){assert.equal(name,'aria-labelledby');assert.equal(value,'stroke-index-title');},
  querySelector(selector){assert.equal(selector,'button');return closeStrokeIndex;},
  showModal(){this.open=true;},
  close(){this.open=false;this.onclose();},
  remove(){strokeDialog=null;}
 };
};
context.document.body={append(dialog){strokeDialog=dialog;}};
for(const [expectedHole,par,strokeIndex] of [[10,4,11],[1,3,1]]){
 const score=vm.runInContext('scoreView()',context);
 assert.match(score,/Shots<button[^>]+aria-label="Hole stroke index"/);
 assert.match(score,new RegExp('>Par <strong>'+par+'</strong></button>'));
 assert.doesNotMatch(score,/Shots received|Stroke index \d/);
 vm.runInContext('showStrokeIndex()',context);
 assert.equal(strokeDialog.open,true);
 assert.match(strokeDialog.innerHTML,new RegExp('Hole '+expectedHole+' · Stroke index '+strokeIndex+'</h2>'));
 assert.match(strokeDialog.innerHTML,/>Close<\/button>/);
 closeStrokeIndex.onclick();
 assert.equal(strokeDialog,null);
 assert.deepEqual(vm.runInContext('({hole,pid})',context),vm.runInContext('({hole:'+expectedHole+',pid:'+jo+'})',context));
 vm.runInContext('moveHole('+ (expectedHole===10 ? -9 : 9) +')',context);
}
delete context.document.createElement;
delete context.document.body;
await call('owner',{action:'finish',id:sharedRound,player:jo,version:1},true);
assert.match(vm.runInContext('scoreView()',context),/Finish Jo’s card/);
vm.runInContext('changeStatus("finish",pid)',context);
assert.match(vm.runInContext('statusView()',context),/<h2>Jo<\/h2>/);
await vm.runInContext('confirmStatus()',context);
assert.equal(vm.runInContext('round().cards['+jo+'].status',context),'finished');
assert.equal(vm.runInContext('round().cards[state.me].status',context),'playing');
await call('sam',{action:'finish',id:sharedRound,player:sam,version:1});
await call('jo',{...scoreJo,player:sam,version:2,reason:'Closed round'},true);
// Simulate previously saved invited cards and check their upgrade to active scoring on an open round.
const legacyRound=(await call('sam',{action:'round',course,season,start:10,players:[sam,jo,owner].map(id=>({id,hcp:19}))})).id;
const record=sql.prepare('SELECT body FROM records WHERE id=?').get(legacyRound);
const legacy=JSON.parse(record.body);
legacy.cards[sam].status='invited';
legacy.cards[jo].status='invited';
legacy.cards[jo].scores[1]={raw:4,flags:[]};
legacy.cards[owner].status='no-show';
sql.prepare('UPDATE records SET body=? WHERE id=?').run(JSON.stringify(legacy),legacyRound);
const legacyCards=(await call('sam')).rounds.find(r=>r.id===legacyRound).cards;
assert.equal(legacyCards[sam].status,'playing');
assert.equal(legacyCards[jo].status,'playing');
assert.equal(legacyCards[owner].status,'no-show');
await call('sam',{...scoreJo,id:legacyRound});
await call('sam',{action:'absent',id:legacyRound,player:jo,version:1},true);
const savedLegacy=(await call('sam')).rounds.find(r=>r.id===legacyRound).cards;
assert.equal(savedLegacy[jo].scores[1].raw,4);
assert.equal(savedLegacy[jo].scores[10].raw,5);
console.log('Passed scoring for another player, switching cards, and enforcing card access and versions.');

// Test name, handicap and email updates, optimistic conflicts, administrator access, and account linking.
const editProfile={action:'profile',player:sam,name:'Samuel',hcp:12,originalName:'Sammy',originalHcp:19,grantAdmin:false};
await call('sam',{...editProfile,grantAdmin:true},true);
await call('jo',editProfile,true);
await call('sam',editProfile);
await call('owner',{...editProfile,name:'Stale edit'},true);
const promotion={...editProfile,originalName:'Samuel',originalHcp:12,name:'Sam',hcp:14,grantAdmin:true};
await call('owner',{...promotion,hcp:55},true);
await call('owner',promotion);
const promoted=(await call('sam')).players.find(p=>p.id===sam);
assert.deepEqual(promoted,{id:sam,name:'Sam',hcp:14,admin:1,active:1,email:'sam@example.org'});
const editEmail={...editProfile,player:jo,name:'Joseph',originalName:'Jo',originalEmail:'jo@example.org',email:'  Joseph@Example.org  '};
assert.match((await call('jo',editEmail,true)).error,/Only a club administrator/);
assert.match((await call('sam',{...editEmail,email:'invalid'},true)).error,/Enter the player’s login email/);
assert.match((await call('sam',{...editEmail,email:'OWNER@example.org'},true)).error,/already has that email/);
await call('sam',editEmail);
const ownerJo=(await call('owner')).players.find(p=>p.id===jo);
assert.deepEqual(ownerJo,{id:jo,name:'Joseph',hcp:12,admin:0,active:1,email:'joseph@example.org'});
const joState=await call('jo');
assert.equal(joState.me,jo);
assert.equal(joState.players.find(p=>p.id===jo).name,'Joseph');
assert.ok(joState.players.every(p=>!('email' in p)));
assert.deepEqual(await call('joseph',undefined,false,'joseph@example.org'),{registration:'unregistered',email:'joseph@example.org'});
assert.match((await call('sam',{...editEmail,originalName:'Joseph',originalHcp:12,email:'stale@example.org'},true)).error,/profile has changed/);
assert.equal((await call('sam')).rounds.find(r=>r.id===testRound).cards[sam].hcp,0);
console.log('Passed combined profile and email edits, access checks, account linkage, conflicts and round handicap preservation.');
context.st=await call('jo');
const ownForm=vm.runInContext("state=st;page='Profile';profileView()",context);
assert.match(ownForm,/value="Joseph"/);
assert.match(ownForm,/name="hcp"/);
assert.doesNotMatch(ownForm,/name="grantAdmin"|name="email"/);
context.st=await call('sam');
const adminForm=vm.runInContext("state=st;page='Edit player profile';profilePlayer="+jo+";profileView()",context);
assert.match(adminForm,/value="Joseph"/);
assert.match(adminForm,/name="grantAdmin"/);
assert.match(adminForm,/name="email" type="email" value="joseph@example.org"/);
assert.match(adminForm,/role="switch" name="active" checked/);
assert.doesNotMatch(ownForm,/role="switch"/);
// Simulate simultaneous late joins, preserve round handicap snapshots, and reject a closed-round join.
const openRoundId=(await call('owner',{action:'round',course,season,start:3,players:[{id:owner,hcp:2},{id:sam,hcp:9}]})).id;
context.st=await call('jo');
assert.match(vm.runInContext("state=st;roundsView()",context),new RegExp('join\\('+openRoundId+'\\)'));
context.st=await call('owner');
const roundHome=vm.runInContext('state=st;roundsView()',context);
const boardAction=[...roundHome.matchAll(/onclick="([^"]+)"[^>]*>Leaderboard<\/button>/g)]
 .map(match=>match[1].replaceAll('&#39;',"'")).find(action=>action.startsWith('openRound('+openRoundId+','));
assert.ok(boardAction);
vm.runInContext(boardAction,context);
assert.equal(vm.runInContext('rid',context),openRoundId);
assert.match(vm.runInContext('boardView()',context),/Round leaderboard/);
const lateJoin={action:'join',id:openRoundId,player:jo,version:0};
await call('sam',lateJoin,true);
await Promise.all([call('jo',lateJoin),call('sam',{...lateJoin,player:sam})]);
await call('jo',{...lateJoin,action:'score',hole:3,version:1,score:{raw:4,flags:[]}});
await call('jo',lateJoin);
const joined=(await call('owner')).rounds.find(r=>r.id===openRoundId);
assert.equal(joined.cards[jo].hcp,12);
assert.equal(joined.cards[jo].scores[3].raw,4);
assert.equal(joined.cards[sam].hcp,9);
await call('jo',{...lateJoin,id:testRound},true);
console.log('Passed open-round discovery, simultaneous joins, handicap selection, retry and closed-round checks.');
// Verify the home leaderboard follows the default season independently of the full Season view.
const otherSeason=(await call('owner',{action:'season',name:'Winter',minimum:1,holes:9})).id;
context.st=await call('jo');
const home=vm.runInContext('state=st;sid='+otherSeason+';roundsView()',context);
assert.ok(home.indexOf('Season leaderboard')>home.indexOf('Active rounds'));
assert.match(home,/Summer Cup/);
assert.match(home,/Pts\/hole/);
assert.equal(vm.runInContext('sid',context),otherSeason);
await call('owner',{action:'default',id:otherSeason});
context.st=await call('jo');
assert.match(vm.runInContext('state=st;homeSeasonBoard()',context),/Winter.*No standings yet/);

// Verify self-registration, duplicate prevention, administrator approval and linking to an existing roster entry.
const signupState=await call('applicant');
assert.deepEqual(signupState,{email:'applicant@example.org',registration:'unregistered'});
context.st=signupState;
// Evaluate one browser registration action or render expression against the shared VM fixture.
const signupUI=script=>vm.runInContext(script,context);
const promptView=signupUI("state=st;page='Rounds';registrationView()");
assert.match(promptView,/Would you like to register/);
assert.doesNotMatch(promptView,/<form/);
assert.match(promptView,/Not now/);
signupUI("go('Registration dismissed')");
assert.match(signupUI('registrationView()'),/Register now/);
assert.equal((await call('owner')).registrations.length,0);
signupUI("go('Register')");
assert.match(signupUI('registrationView()'),/readonly value="applicant@example.org"/);
assert.match(signupUI('registrationView()'),/Submit registration request/);
const application={action:'register',name:'Alex Green',hcp:14,email:'other@example.org',admin:1};
for(const invalid of [{name:'   '},{hcp:null},{hcp:1.5},{hcp:-19},{hcp:55}])await call('applicant',{...application,...invalid},true);
await Promise.all([call('applicant',application),call('applicant',application)]);
assert.deepEqual(await call('applicant'),{email:'applicant@example.org',registration:'pending'});
const requests=(await call('owner')).registrations;
assert.equal(requests.length,1);
assert.equal(requests[0].email,'applicant@example.org');
assert.equal(requests[0].hcp,14);
assert.ok(requests[0].submitted>0);
assert.equal((await call('jo')).registrations,undefined);
const approve={action:'approveRegistration',id:requests[0].id};
await call('applicant',{action:'round',course,season,start:1,players:[{id:owner,hcp:0}]},true);
await call('jo',approve,true);
await call('applicant',approve,true);
await call('owner',approve);
const activeApplicant=await call('applicant');
assert.deepEqual(activeApplicant.players.find(p=>p.id===activeApplicant.me),{id:activeApplicant.me,name:'Alex Green',hcp:14,admin:0,active:1});
assert.equal((await call('owner')).registrations.length,0);
assert.equal(activeApplicant.registrations,undefined);
context.fetch=async()=>Response.json(activeApplicant);
await vm.runInContext("state={registration:'pending'};page='Register';refresh(true)",context);
assert.equal(signupUI('page'),'Rounds');

await call('match',{...application,hcp:-18});
await call('owner',{action:'player',email:'match@example.org',name:'Existing golfer',hcp:22});
const existingPlayer=(await call('owner')).players.find(p=>p.name==='Existing golfer');
const historical=(await call('owner',{action:'round',course,season,start:1,players:[{id:existingPlayer.id,hcp:20}]})).id;
assert.equal((await call('match')).registration,'pending');
const matchRequest=(await call('owner')).registrations[0];
await call('owner',{action:'approveRegistration',id:matchRequest.id});
const linked=await call('match');
assert.equal(linked.me,existingPlayer.id);
const {email:existingEmail,...existingDetails}=existingPlayer;
assert.equal(existingEmail,'match@example.org');
assert.deepEqual(linked.players.find(p=>p.id===linked.me),existingDetails);
assert.equal(linked.rounds.find(r=>r.id===historical).cards[linked.me].hcp,20);
assert.equal((await call('owner')).registrations.length,0);
console.log('Passed registration choices, validation, pending access, duplicate submissions, admin review, approval and existing profile linkage.');

// Exercise deactivation, reactivation, roster filtering, and preservation of historical card data.
const joStatus={action:'profile',player:jo,name:'Joseph',hcp:12,originalName:'Joseph',originalHcp:12,
 grantAdmin:false,active:false,originalActive:true};
await call('jo',joStatus,true);
const oldJoCard=(await call('owner')).rounds.find(r=>r.id===sharedRound).cards[jo];
await call('owner',joStatus);
assert.deepEqual(await call('jo'),{registration:'inactive'});
assert.match((await call('jo',{action:'register',name:'Jo',hcp:12},true)).error,/account is inactive/);
assert.match((await call('jo',{...lateJoin,id:openRoundId},true)).error,/account is inactive/);
const inactiveRoster=await call('owner');
assert.equal(inactiveRoster.players.find(p=>p.id===jo).active,0);
assert.deepEqual(inactiveRoster.rounds.find(r=>r.id===sharedRound).cards[jo],oldJoCard);
context.st=inactiveRoster;
assert.doesNotMatch(vm.runInContext('state=st;setupView()',context),/>Joseph<\/span>/);
const chooseJo={action:'round',course,season,start:1,players:[{id:jo,hcp:12}]};
assert.match((await call('owner',chooseJo,true)).error,/only active players/);
assert.match((await call('owner',joStatus,true)).error,/profile has changed/);
await call('owner',{...joStatus,active:true,originalActive:false});
assert.equal((await call('jo')).me,jo);
context.st=await call('owner');
assert.match(vm.runInContext('state=st;setupView()',context),/>Joseph<\/span>/);
assert.ok((await call('owner',chooseJo)).id);

const ownerStatus={...joStatus,player:owner,name:'owner',hcp:0,originalName:'owner',originalHcp:0};
await call('sam',ownerStatus);
const samStatus={...joStatus,player:sam,name:'Sam',hcp:14,originalName:'Sam',originalHcp:14};
assert.match((await call('sam',samStatus,true)).error,/at least one active club administrator/);
await call('sam',{...ownerStatus,active:true,originalActive:false});

await call('owner',{action:'player',name:'Unlinked player',email:'unlinked@example.org',hcp:8});
const unlinked=(await call('owner')).players.find(p=>p.email==='unlinked@example.org');
const unlinkedStatus={...joStatus,player:unlinked.id,name:unlinked.name,originalName:unlinked.name,hcp:8,originalHcp:8};
await call('owner',unlinkedStatus);
assert.deepEqual(await call('unlinked'),{registration:'inactive'});
assert.equal(sql.prepare('SELECT subject FROM players WHERE id=?').get(unlinked.id).subject,null);
await call('owner',{...unlinkedStatus,active:true,originalActive:false});
assert.equal((await call('unlinked')).me,unlinked.id);
console.log('Passed player activation, linked and unlinked access, round eligibility, history preservation and administrator recovery checks.');

// Isolate the registration alert fixture from earlier signup tests before verifying the outbox.
sql.exec('DELETE FROM registration_email_alerts');
sql.prepare('INSERT INTO players(email,name,hcp,admin,active) VALUES(?,?,0,1,0)')
 .run('email-inactive@example.org','Inactive email admin');
// Construct a JSON-RPC request with optional fixture identity and return the Worker’s tool result.
const mcp=async(method,who,params)=>{
 const headers={'Content-Type':'application/json'};
 if(who){
  headers['oai-authenticated-user-id']=who;
  headers['oai-authenticated-user-email']=who+'@example.org';
 }
 const res=await worker.fetch(new Request('https://club.test/mcp',{
  method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})
 }),{DB});
 assert.equal(res.status,200);
 return (await res.json()).result;
};
// Call a named registration-email tool via its JSON-RPC envelope.
const mcpTool=(who,name,args)=>mcp('tools/call',who,{name,arguments:args});
assert.equal((await mcp('tools/list')).tools.length,3);
assert.ok((await mcpTool(null,'claim_registration_email_alerts')).isError);
assert.ok((await mcpTool('jo','claim_registration_email_alerts')).isError);
assert.ok((await mcpTool('email-inactive','registration_email_status')).isError);
assert.deepEqual((await mcpTool('owner','registration_email_status')).structuredContent,{pending:0});
await Promise.all([call('notice-applicant',application),call('notice-applicant',application)]);
const [{structuredContent:batch},{structuredContent:otherBatch}]=await Promise.all([
 mcpTool('owner','claim_registration_email_alerts'),mcpTool('sam','claim_registration_email_alerts')
]);
assert.deepEqual(batch.alerts.map(a=>a.to),['owner@example.org','sam@example.org']);
assert.equal(otherBatch.alerts.length,0);
assert.ok(batch.alerts.every(a=>a.body.includes('Pending registrations')&&!a.body.includes('notice-applicant')));
const [{registrationId,adminId}]=batch.alerts;
// Post a delivery acknowledgement for the claimed fixture registration and recipient.
const mark=(claim,id=adminId)=>mcpTool('owner','record_registration_email_sent',{claim,registrationId,adminId:id});
assert.ok((await mark(otherBatch.claim)).isError);
assert.deepEqual((await mark(batch.claim)).structuredContent,{sent:true});
assert.deepEqual((await mark(batch.claim)).structuredContent,{sent:true});
assert.deepEqual((await mcpTool('owner','registration_email_status')).structuredContent,{pending:1});
const registration=(await call('owner')).registrations.find(r=>r.email==='notice-applicant@example.org');
await call('owner',{action:'approveRegistration',id:registration.id});
sql.exec('UPDATE registration_email_alerts SET claim_until=0');
const retry=(await mcpTool('owner','claim_registration_email_alerts')).structuredContent;
assert.deepEqual(retry.alerts,batch.alerts.slice(1));
assert.notEqual(retry.claim,batch.claim);
assert.deepEqual((await mark(retry.claim,retry.alerts[0].adminId)).structuredContent,{sent:true});
assert.deepEqual((await mcpTool('owner','registration_email_status')).structuredContent,{pending:0});
console.log('Passed email queue, administrator-only access, duplicate submissions, exclusive claims and delivery tracking.');

// Use provider fixtures to exercise admin permissions, direct imports and explicit upstream confirmations.
const golfTestId='7k2m9qb4';
const golfTestHeaders={'oai-authenticated-user-id':'owner','oai-authenticated-user-email':'owner@example.org'};
const golfTestEnv={DB,GOLF_COURSE_API_KEY:'fixture-key'};
const golfTestCourse={
 id:golfTestId,club_name:'Test Golf Club',course_name:'Test Links',location:{city:'Geelong',country:'Australia',latitude:-38.15,longitude:144.36},
 tees:{
  male:[{tee_name:'Blue',number_of_holes:18,course_rating:72.3,slope_rating:125,bogey_rating:94,front_course_rating:36.4,
   holes:Array.from({length:18},(_,i)=>({par:4,handicap:i+1,yardage:400,...(i===0?{meters:370}:{})}))}],
  female:[
   {tee_name:'Blue',number_of_holes:18,holes:Array.from({length:18},(_,i)=>({par:4,handicap:18-i,yardage:350}))},
   {tee_name:'Red',number_of_holes:9,holes:Array.from({length:9},(_,i)=>({par:4,handicap:i+1,yardage:300}))}
  ]
 }
};
let testPaid=false,providerSearches=0,patchWrites=0,createWrites=0,conflictPatch=true;
const originalGolfFetch=globalThis.fetch;
globalThis.fetch=async (url,init={})=>{
 const path=new URL(url);
 assert.equal(path.origin,'https://api.golfcourseapi.com');
 assert.equal(init.headers.Authorization,'Bearer fixture-key');
 if(path.pathname==='/v1/search'){
  providerSearches++;
  assert.equal(path.searchParams.get('search_query'),'Test Links');
  return Response.json({courses:[{...golfTestCourse,tees:{male:1,female:2}}]});
 }
 if(path.pathname==='/v1/proximity'){
  assert.equal(path.searchParams.get('unit'),'km');
  if(!testPaid)return Response.json({error:'upgrade'},{status:403});
  return Response.json({courses:[{...golfTestCourse,tees:{male:1,female:2},distance:2.1}]});
 }
 if(path.pathname==='/v1/courses/'+golfTestId){
  if(init.method==='PATCH'){
   patchWrites++;
   assert.equal(JSON.parse(init.body).course_name,'Test updated upstream');
   if(conflictPatch){conflictPatch=false;golfTestCourse.club_name='Updated fixture club';return Response.json({error:'edit conflict'},{status:409});}
   golfTestCourse.course_name='Test updated upstream';
   return Response.json({course:golfTestCourse});
  }
  return Response.json({course:golfTestCourse});
 }
 if(path.pathname==='/v1/courses'&&init.method==='POST'){
  createWrites++;
  assert.equal(JSON.parse(init.body).tees.male.length,1);
  return Response.json({course:{...golfTestCourse,id:'8k2m9qb4'}},{status:201});
 }
 throw Error('Unexpected fixture request.');
};
// Invoke the real Worker boundary with signed-in fixture headers only when needed.
async function golfCall(op,{data,query={},auth,env=golfTestEnv,expect=200}={}){
 const req=new Request('https://club.test/course-api?'+new URLSearchParams({op,...query}),{
  method:data===undefined?'GET':'POST',headers:{...auth,...(data===undefined?{}:{'Content-Type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)
 });
 const res=await worker.fetch(req,env);
 const value=await res.json();
 assert.equal(res.status,expect,op+': '+JSON.stringify(value));
 return value;
}
try{
 const member={'oai-authenticated-user-id':'jo','oai-authenticated-user-email':'joseph@example.org'};
 const inactive={'oai-authenticated-user-id':'email-inactive','oai-authenticated-user-email':'email-inactive@example.org'};
 const removedOperations=[['request',{}],['requests',undefined],['decline',{}],['approve-existing',{}]];
 for(const auth of [undefined,member,inactive]){
  await golfCall('access',{auth,expect:403});
  await golfCall('search',{auth,query:{q:'Test Links'},expect:403});
  await golfCall('details',{auth,query:{id:golfTestId},expect:403});
  await golfCall('nearby',{auth,query:{latitude:-38.15,longitude:144.36},expect:403});
  await golfCall('preview',{auth,data:{providerId:golfTestId},expect:403});
  await golfCall('save',{auth,data:{providerId:golfTestId},expect:403});
  for(const [op,data] of removedOperations)await golfCall(op,{auth,data,expect:403});
 }
 assert.equal(providerSearches,0);
 for(const [op,data] of removedOperations)await golfCall(op,{auth:golfTestHeaders,data,expect:404});
 assert.deepEqual(await golfCall('access',{auth:golfTestHeaders,env:{DB}}),{configured:false,paid:false});
 await golfCall('search',{auth:golfTestHeaders,query:{q:'Test Links'},env:{DB},expect:503});
 const results=await golfCall('search',{auth:golfTestHeaders,query:{q:'Test Links'}});
 assert.equal(results.courses[0].teeCounts.male,1);
 await golfCall('search',{auth:golfTestHeaders,query:{q:'Test Links'}});
 assert.equal(providerSearches,1);
 const {course:provider}=await golfCall('details',{auth:golfTestHeaders,query:{id:golfTestId}});
 const [blue,womenBlue,red]=provider.tees;
 assert.equal(blue.holes[0].metres,370);
 assert.equal(blue.holes[1].metres,366);
 assert.equal(blue.holes[1].yardage,400);
 assert.equal(blue.ratings.front_course_rating,36.4);
 assert.ok(red.issues.includes('Round setup supports 18-hole tees.'));
 const selected={providerId:golfTestId,teeKey:blue.key};
 // An import succeeds independently of a legacy request for that same tee.
 const legacy=sql.prepare(`INSERT INTO golf_course_requests(provider_id,tee_key,course_name,tee_name,rating_group,requested)
  VALUES (?,?,?,?,?,0)`).run(golfTestId,blue.key,'Test Links','Blue','male').lastInsertRowid;
 const nine={providerId:golfTestId,teeKey:red.key};
 const ninePreview=await golfCall('preview',{auth:golfTestHeaders,data:nine});
 await golfCall('save',{auth:golfTestHeaders,data:{...nine,sourceVersion:ninePreview.sourceVersion},expect:422});
 const preview=await golfCall('preview',{auth:golfTestHeaders,data:selected});
 const submit={...selected,sourceVersion:preview.sourceVersion,name:preview.name,holes:preview.holes};
 await golfCall('save',{auth:golfTestHeaders,data:{...submit,holes:submit.holes.map(h=>({...h,si:1}))},expect:422});
 const imported=(await golfCall('save',{auth:golfTestHeaders,data:submit})).id;
 assert.deepEqual((await golfCall('details',{auth:golfTestHeaders,query:{id:golfTestId}})).imported,[blue.key]);
 assert.equal(sql.prepare('SELECT status FROM golf_course_requests WHERE id=?').get(legacy).status,'pending');
 await golfCall('save',{auth:golfTestHeaders,data:submit,expect:409});
 // Matching tee names in different rating groups must keep distinct stroke indexes through scoring.
 vm.runInContext(readFileSync('course-tools.js','utf8'),context);
 for(const [tee,handicaps,holeOneShots] of [
  [blue,golfTestCourse.tees.male[0].holes.map(h=>h.handicap),1],
  [womenBlue,golfTestCourse.tees.female[0].holes.map(h=>h.handicap),0]
 ]){
  assert.deepEqual(tee.holes.map(h=>h.si),handicaps);
  const choice={providerId:golfTestId,teeKey:tee.key};
  const draft=await golfCall('preview',{auth:golfTestHeaders,data:choice});
  assert.deepEqual(draft.holes.map(h=>h.si),handicaps);
  context.teePreview=draft;
  assert.match(vm.runInContext('courseDraftRows(teePreview)',context),
   new RegExp('aria-label="Hole 1 stroke index" value="'+handicaps[0]+'"'));
  const teeId=tee.group==='male'?imported:(await golfCall('save',{
   auth:golfTestHeaders,data:{...choice,sourceVersion:draft.sourceVersion,name:draft.name,holes:draft.holes}
  })).id;
  const saved=(await call('owner')).courses.find(c=>c.id===teeId);
  assert.equal(saved.provider.group,tee.group);
  assert.deepEqual(saved.holes.map(h=>h.si),handicaps);
  const {id:roundId}=await call('owner',{action:'round',course:teeId,season,start:1,players:[{id:owner,hcp:5}]});
  await call('owner',{action:'score',id:roundId,player:owner,version:0,hole:1,score:{raw:4,flags:[]}});
  context.importedRound=(await call('owner')).rounds.find(r=>r.id===roundId);
  assert.deepEqual(context.importedRound.course.holes.map(h=>h.si),handicaps);
  assert.equal(vm.runInContext('shots(importedRound.cards['+owner+'].hcp,importedRound.course.holes[0].si)',context),holeOneShots);
  assert.equal(vm.runInContext('result(importedRound,importedRound.cards['+owner+'],1).points',context),2+holeOneShots);
 }
 const current=async()=> (await call('owner')).courses.find(c=>c.id===imported);
 const first=await current();
 const {id:historicalRound}=await call('owner',{action:'round',course:imported,season,start:1,players:[{id:owner,hcp:0}]});
 const edited=first.holes.map((h,i)=>i===0?{...h,par:5,latitude:-38.16,longitude:144.367}:h);
 await call('owner',{action:'course',id:imported,revision:first.revision,name:first.name,holes:edited});
 assert.equal((await current()).provider.id,golfTestId);
 await call('owner',{action:'defaultCourse',id:imported,expectedDefault:resultState.defaultCourse??null});
 golfTestCourse.tees.male[0].holes[0].par=3;
 golfTestCourse.tees.male[0].holes[1].yardage=420;
 golfTestCourse.tees.male[0].holes[2].handicap=4;
 delete golfTestCourse.tees.male[0].holes[3].handicap;
 golfTestCourse.tees.male[0].holes[4].handicap=null;
 const refreshApi=await golfCall('preview',{auth:golfTestHeaders,data:{courseId:imported}});
 assert.deepEqual(refreshApi.holes.slice(2,5).map(h=>h.si),[4,4,5]);
 assert.deepEqual(refreshApi.tee.holes.slice(2,5).map(h=>h.si),[4,null,null]);
 context.teePreview=refreshApi;
 assert.match(vm.runInContext('courseStrokeIndexNotes(teePreview,false)',context),/no stroke index for holes 4, 5/);
 assert.match(vm.runInContext('courseStrokeIndexNotes(teePreview,false)',context),/Index 4 is used on holes 3, 4/);
 assert.match(vm.runInContext('courseDraftRows(teePreview)',context),/aria-label="Hole 4 stroke index" value="4"/);
 assert.match(vm.runInContext('courseDraftRows(teePreview,true)',context),/aria-label="Hole 5 stroke index" value="5"/);
 assert.equal(refreshApi.holes[0].par,5);
 assert.equal(refreshApi.holes[1].metres,384);
 const refreshSave={...selected,courseId:imported,revision:refreshApi.local.revision,name:first.name,sourceVersion:refreshApi.sourceVersion,holes:refreshApi.holes};
 await golfCall('save',{auth:golfTestHeaders,data:refreshSave,expect:422});
 refreshSave.holes[2].si=3;
 assert.equal((await golfCall('save',{auth:golfTestHeaders,data:refreshSave})).id,imported);
 const saved=await current();
 assert.equal(saved.holes[0].latitude,-38.16);
 assert.equal(saved.holes[0].longitude,144.367);
 assert.equal(saved.holes[0].par,5);
 assert.equal(saved.holes[1].metres,384);
 const live=await call('owner');
 assert.equal(live.defaultCourse,imported);
 assert.deepEqual(live.rounds.find(r=>r.id===historicalRound).course.holes,first.holes);
 assert.equal(sql.prepare('SELECT count(*) AS total FROM golf_course_catalog WHERE provider_id=?').get(golfTestId).total,1);
 assert.deepEqual(await golfCall('access',{auth:golfTestHeaders}),{configured:true,paid:false});
 await golfCall('nearby',{auth:golfTestHeaders,query:{latitude:-38.15,longitude:144.36},expect:403});
 await golfCall('provider-draft',{auth:golfTestHeaders,data:{operation:'update',courseId:imported},expect:403});
 testPaid=true;
 sql.prepare("DELETE FROM golf_course_cache WHERE key='paid-access'").run();
 assert.deepEqual(await golfCall('access',{auth:golfTestHeaders}),{configured:true,paid:true});
 assert.equal((await golfCall('nearby',{auth:golfTestHeaders,query:{latitude:-38.15,longitude:144.36}})).courses[0].distance,2.1);
 const payload={course_name:'Test updated upstream'};
 const writeReview=await golfCall('provider-review',{auth:golfTestHeaders,data:{operation:'update',courseId:imported,payload}});
 assert.deepEqual(writeReview.payload,payload);
 assert.equal(patchWrites,0);
 await golfCall('provider-apply',{data:{token:writeReview.token},expect:403});
 const conflict=await golfCall('provider-apply',{auth:golfTestHeaders,data:{token:writeReview.token}});
 assert.equal(conflict.conflict,true);
 assert.equal(conflict.review.before.club_name,'Updated fixture club');
 assert.equal(patchWrites,1);
 await golfCall('provider-apply',{auth:golfTestHeaders,data:{token:writeReview.token},expect:409});
 assert.ok((await golfCall('provider-apply',{auth:golfTestHeaders,data:{token:conflict.review.token}})).saved);
 assert.equal(patchWrites,2);
 const draft=await golfCall('provider-draft',{auth:golfTestHeaders,data:{operation:'create',courseId:course}});
 assert.equal(draft.payload.tees.male[0].holes.length,18);
 const createReview=await golfCall('provider-review',{auth:golfTestHeaders,data:{operation:'create',courseId:course,payload:draft.payload}});
 assert.equal((await golfCall('provider-apply',{auth:golfTestHeaders,data:{token:createReview.token}})).providerId,'8k2m9qb4');
 assert.equal(createWrites,1);
}finally{
 globalThis.fetch=originalGolfFetch;
}
console.log('Passed admin-only GolfCourseAPI access, retired request routes, search cache, tee validation, direct import, refresh and provider confirmations.');

// Ambrose rounds use one versioned card per group and preserve each format's standings.
await call('owner',{action:'player',name:'Spectator',email:'spectator@example.org',hcp:12});
await call('owner',{action:'player',name:'Casey',email:'casey@example.org',hcp:0});
const casey=(await call('casey')).me;
const memberIds=[owner,sam,jo,casey];
await call('owner',{action:'season',name:'Forbidden rewrite',id:season,revision:(await call('owner')).seasons.find(s=>s.id===season).revision,
 minimum:1,holes:1,format:'ambrose'},true);
assert.equal((await call('owner')).seasons.find(s=>s.id===season).format,'individual');
const {id:ambroseSeason}=await call('owner',{action:'season',name:'Ambrose Open',minimum:1,holes:2,format:'ambrose',standings:'rotating',novelties:false,minimumDrives:1});
const roster=memberIds.map((id,index)=>({id,hcp:[1,1,-1,-1][index]}));
const ambroseRound={action:'round',season:ambroseSeason,course,start:1,players:roster};
const groupSetup=[{name:'Falcons',players:[owner,sam]},{name:'Kestrels',players:[jo,casey]}];
assert.match((await call('owner',ambroseRound,true)).error,/non-empty group/);
assert.match((await call('owner',{...ambroseRound,groups:[groupSetup[0],{name:'Extra',players:[sam,jo]}]},true)).error,/exactly one group/);
assert.match((await call('owner',{...ambroseRound,groups:[groupSetup[0]]},true)).error,/every selected player/);
assert.match((await call('owner',{...ambroseRound,groups:[{...groupSetup[0],players:[owner]},groupSetup[1]]},true)).error,/two, three or four/);
const {id:groupRound}=await call('owner',{...ambroseRound,groups:groupSetup});
const groupSnap=async()=> (await call('owner')).rounds.find(r=>r.id===groupRound);
const originalGroupRound=await groupSnap();
assert.deepEqual(Object.values(originalGroupRound.cards).map(c=>c.hcp),[1,-1]);
assert.equal(originalGroupRound.ambrose.novelties,false);
const markGroup=(actor,group,version,hole,raw,flags=[],fail=false,email)=>call(actor,
 {action:'score',id:groupRound,player:group,version,hole,score:{raw,flags}},fail,email);
assert.match((await markGroup('spectator',1,0,1,4,[],true)).error,/unavailable/);
assert.match((await markGroup('owner',1,0,1,4,['A'],true)).error,/Novelties are off/);
await markGroup('owner',1,0,1,3);
assert.match((await markGroup('sam',1,0,2,4,[],true)).error,/card changed/i);
await markGroup('sam',1,1,2,'P');
assert.deepEqual((await groupSnap()).cards[1].lastEditors,{1:owner,2:sam});
assert.equal((await groupSnap()).cards[2].version,0);
assert.match((await call('jo',{action:'join',id:groupRound,player:jo,version:0},true,'joseph@example.org')).error,/individual round/);
const selectDrive=(actor,roundId,team,version,hole,drive,fail=false,email,reason)=>call(actor,
 {action:'selectDrive',id:roundId,player:team,version,hole,drive,reason},fail,email);
assert.match((await call('owner',{action:'finish',id:groupRound,player:1,version:2},true)).error,/minimum selected drives/);
assert.match((await selectDrive('owner',groupRound,1,2,1,casey,true)).error,/selected team/);
await selectDrive('jo',groupRound,1,2,1,sam,false,'joseph@example.org');
assert.match((await selectDrive('sam',groupRound,1,2,1,owner,true)).error,/card changed/i);
const reviewed=await groupSnap();
const reassign={action:'reassignGroups',id:groupRound,revision:reviewed.revision,assignments:{1:[owner,jo],2:[sam,casey]}};
assert.match((await call('owner',reassign,true)).error,/Confirm the effect/);
assert.match((await call('owner',{...reassign,revision:reviewed.revision-1,confirmed:true,reason:'Update lineup'},true)).error,/round changed/i);
await call('owner',{...reassign,confirmed:true,reason:'Corrected scorecard lineup'});
const revised=await groupSnap();
assert.deepEqual(revised.groups[1].members,{[owner]:1,[jo]:-1});
assert.equal(revised.cards[1].hcp,0);
assert.equal(revised.cards[1].version,4);
assert.equal(revised.cards[1].drives[1],undefined);
assert.deepEqual(revised.cards[1].scores,reviewed.cards[1].scores);
assert.equal(revised.groupChanges,undefined);
assert.equal(JSON.parse(sql.prepare('SELECT body FROM records WHERE id=?').get(groupRound).body).groupChanges[0].reason,'Corrected scorecard lineup');
assert.match((await call('sam',{action:'finish',id:groupRound,player:1,version:4},true)).error,/cannot finish/);
await selectDrive('owner',groupRound,1,4,1,owner);
await selectDrive('owner',groupRound,1,5,3,jo);
assert.match((await call('owner',{action:'finish',id:groupRound,player:1,version:6},true)).error,/minimum selected drives/);
await selectDrive('owner',groupRound,1,6,2,jo);
await call('jo',{action:'finish',id:groupRound,player:1,version:7},false,'joseph@example.org');
assert.match((await selectDrive('owner',groupRound,1,8,2,owner,true,undefined,'Would erase credit')).error,/minimum selected drives/);
await selectDrive('owner',groupRound,2,1,1,sam);
await markGroup('sam',2,2,1,3);
await markGroup('sam',2,3,2,'P');
await selectDrive('sam',groupRound,2,4,2,casey);
await call('sam',{action:'finish',id:groupRound,player:2,version:5});
assert.equal((await groupSnap()).closed,true);
assert.match((await markGroup('owner',2,6,1,4,[],true)).error,/unavailable/);
assert.match((await call('owner',{...reassign,revision:(await groupSnap()).revision,confirmed:true,reason:'Too late'},true)).error,/open Ambrose/);
const {id:fixedSeason}=await call('owner',{action:'season',name:'Team Trophy',minimum:1,holes:1,format:'ambrose',standings:'fixed',novelties:true,minimumDrives:1,
 teams:[{name:'Owls'},{name:'Hawks'}]});
const fixed=(await call('owner')).seasons.find(s=>s.id===fixedSeason);
const teamRound={...ambroseRound,season:fixedSeason,groups:[{teamId:fixed.teams[0].id,players:[owner,sam]},{teamId:fixed.teams[1].id,players:[jo,casey]}]};
assert.match((await call('owner',{...teamRound,groups:teamRound.groups.map(g=>({...g,teamId:fixed.teams[0].id}))},true)).error,/different season team/);
const {id:fixedRound}=await call('owner',teamRound);
await call('sam',{action:'score',id:fixedRound,player:1,version:0,hole:1,score:{raw:3,flags:['A']}});
await call('sam',{action:'score',id:fixedRound,player:2,version:0,hole:1,score:{raw:5,flags:[]}});
const savedCrossGroup=(await call('owner')).rounds.find(r=>r.id===fixedRound);
assert.deepEqual(savedCrossGroup.cards[1].scores[1],{raw:3,flags:['A']});
assert.deepEqual(savedCrossGroup.cards[2].scores[1],{raw:5,flags:[]});
assert.equal(savedCrossGroup.cards[2].lastEditors[1],sam);
assert.match((await call('sam',{action:'score',id:fixedRound,player:2,version:0,hole:1,score:{raw:6,flags:[]}},true)).error,/card changed/i);
assert.match((await call('sam',{action:'finish',id:fixedRound,player:2,version:1},true)).error,/cannot finish/);
await selectDrive('sam',fixedRound,1,1,1,owner);
await selectDrive('sam',fixedRound,1,2,2,sam);
await call('sam',{action:'score',id:fixedRound,player:1,version:3,hole:2,score:{raw:'P',flags:[]}});
await call('owner',{action:'finish',id:fixedRound,player:1,version:4});
await call('sam',{action:'score',id:fixedRound,player:2,version:1,hole:2,score:{raw:'P',flags:[]}});
assert.match((await call('jo',{action:'score',id:fixedRound,player:1,version:5,hole:1,score:{raw:4,flags:[]}},true,'joseph@example.org')).error,/unavailable/);
await selectDrive('sam',fixedRound,2,2,1,jo);
await selectDrive('sam',fixedRound,2,3,1,casey);
assert.equal((await call('owner')).rounds.find(r=>r.id===fixedRound).cards[2].drives[1],casey);
await call('sam',{action:'score',id:fixedRound,player:2,version:4,hole:1,score:null});
assert.equal((await call('owner')).rounds.find(r=>r.id===fixedRound).cards[2].drives[1],undefined);
context.st=await call('owner');
vm.runInContext('state=st;rid='+groupRound+';pid=1;hole=1',context);
const groupBoard=vm.runInContext('boardView()',context);
assert.match(groupBoard,/Group standings/);
assert.match(groupBoard,/Falcons/);
assert.match(groupBoard,/Final/);
assert.match(groupBoard,/<td>1<\/td>.*Falcons.*<td>1<\/td>.*Kestrels|<td>1<\/td>.*Kestrels.*<td>1<\/td>.*Falcons/);
const scorecard=vm.runInContext('cardView()',context);
assert.match(scorecard,/Group scorecard/);
assert.match(scorecard,/Last edited by/);
assert.match(scorecard,/Selected drive/);
assert.match(scorecard,/Joseph · 1 selected · 0 still needed/);
context.quotaExample=structuredClone(context.st.rounds.find(r=>r.id===groupRound));
context.quotaExample.cards[1].scores=Object.fromEntries(Array.from({length:18},(_,i)=>[i+1,{raw:4,flags:[]}]));
context.quotaExample.cards[1].drives=Object.fromEntries(Array.from({length:18},(_,i)=>[i+1,owner]));
assert.match(vm.runInContext('driveProgressView(quotaExample,1)',context),/Too few holes remain/);
assert.match(scorecard,/<td>P<\/td>/);
assert.match(vm.runInContext('historyView()',context),/Falcons/);
const rotating=vm.runInContext('seasonTable(state.seasons.find(s=>s.id==='+ambroseSeason+'))',context);
assert.match(rotating,/Rotating groups/);
assert.match(rotating,/<td>owner<\/td><td>1<\/td><td>1<\/td><td>2<\/td>/);
assert.match(rotating,/<td>Joseph<\/td><td>1<\/td><td>1<\/td><td>2<\/td>/);
const fixedBoard=vm.runInContext('seasonTable(state.seasons.find(s=>s.id==='+fixedSeason+'))',context);
assert.match(fixedBoard,/<td>Owls<\/td><td>1<\/td><td>1<\/td>/);
assert.doesNotMatch(fixedBoard,/<td>Hawks<\/td>/);
console.log('Passed Ambrose group validation, cross-group scoring, finishing permissions, stale edits, reassignment, scorecards, ties and both season standings modes.');


// Four-person format accepts three or four players and uses the actual roster divisor.
const {id:largeSeason}=await call('owner',{action:'season',name:'Team Trophy Preview',minimum:1,holes:1,format:'ambrose',extraPutt:true});
const short=memberIds.slice(0,3),four=memberIds;
for(const team of [short,four]){
 const players=team.map(id=>({id,hcp:5}));
 const {id:game}=await call('owner',{...ambroseRound,season:largeSeason,players,groups:[{name:'Wombats',players:team}]});
 const saved=(await call('owner')).rounds.find(r=>r.id===game);
 assert.equal(saved.cards[1].hcp,3);
 assert.deepEqual([saved.ambrose.mixedTeams,saved.ambrose.minimumDrives,saved.ambrose.extraPutt],[true,3,true]);
}
assert.match((await call('owner',{...ambroseRound,season:largeSeason,players:roster.slice(0,1),
 groups:[{name:'Undersized',players:memberIds.slice(0,1)}]},true)).error,/two, three or four/);

// Previously saved Ambrose cards retain their original rules, including a finish with no drive quota.
const legacyAmbroseRound={...originalGroupRound,cards:{1:{status:'playing',hcp:1,scores:{1:{raw:3,flags:[]}},version:0}},
 groups:{1:{name:'Historic group',members:{[owner]:1}}},ambrose:{standings:'rotating',novelties:false}};
delete legacyAmbroseRound.id;
delete legacyAmbroseRound.revision;
const legacyGame=sql.prepare("INSERT INTO records(kind,body) VALUES('round',?)").run(JSON.stringify(legacyAmbroseRound)).lastInsertRowid;
assert.match((await selectDrive('owner',legacyGame,1,0,1,owner,true)).error,/unavailable for this round/);
await call('owner',{action:'finish',id:legacyGame,player:1,version:0});
console.log('Passed Golf Select team sizes and divisors, drive assignment and pickup quotas, legacy rounds and finished-card protection.');


// An older season's size does not constrain new rounds. Each mixed-size card uses
// its own handicap and must cover its actual roster before it can finish.
const spectator=(await call('spectator')).me;
const {id:mixedSeason}=await call('owner',{action:'season',name:'Mixed Challenge',minimum:1,holes:1,
 format:'ambrose',minimumDrives:1,extraPutt:true});
sql.prepare("UPDATE records SET body=json_set(body,'$.teamSize',2) WHERE id=?").run(mixedSeason);
const mixedPlayers=[owner,sam,jo,casey,spectator].map((id,index)=>({id,hcp:index===0?8:4}));
const mixedSetup={...ambroseRound,season:mixedSeason,players:mixedPlayers,
 groups:[{name:'Doubles',players:[owner,sam]},{name:'Triples',players:[jo,casey,spectator]}]};
const {id:mixedRound}=await call('owner',mixedSetup);
const mixedState=async()=> (await call('owner')).rounds.find(r=>r.id===mixedRound);
const initial=await mixedState();
assert.deepEqual(Object.values(initial.cards).map(card=>card.hcp),[3,2]);
const mixedScore=(team,version,hole,raw)=>call('owner',
 {action:'score',id:mixedRound,player:team,version,hole,score:{raw,flags:[]}});
for(const [team,ids] of [[1,[owner,sam]],[2,[jo,casey,spectator]]]){
 await mixedScore(team,0,3,initial.course.holes[2].par);
 await mixedScore(team,1,1,'P');
 await selectDrive('owner',mixedRound,team,2,3,ids[0]);
 await selectDrive('owner',mixedRound,team,3,1,ids[1]);
}
await call('owner',{action:'finish',id:mixedRound,player:1,version:4});
assert.match((await call('jo',{action:'finish',id:mixedRound,player:2,version:4},true,'joseph@example.org')).error,/minimum selected drives/);
await mixedScore(2,4,2,'P');
await selectDrive('owner',mixedRound,2,5,2,spectator);
await call('jo',{action:'finish',id:mixedRound,player:2,version:6},false,'joseph@example.org');
context.st=await call('owner');
vm.runInContext('state=st;rid='+mixedRound+';pid=1;hole=3',context);
assert.equal(vm.runInContext('result(round(),round().cards[1],3).points',context),3);
assert.equal(vm.runInContext('result(round(),round().cards[2],3).points',context),2);
assert.match(vm.runInContext('boardView()',context),/<td>1<\/td>.*Doubles.*<td>2<\/td>.*Triples/);
assert.match(vm.runInContext('boardView()',context),/No group qualifies for a fourth putt/);
assert.equal(vm.runInContext("fourthPuttGroups({mixedTeams:true,extraPutt:true},{1:2,2:3,3:4}).join(',')",context),'2');
assert.equal(vm.runInContext("fourthPuttGroups({teamSize:4,extraPutt:true},{1:3}).join(',')",context),'1');
const {id:reviewRound}=await call('owner',mixedSetup);
const reviewState=(await call('owner')).rounds.find(r=>r.id===reviewRound);
await call('owner',{action:'reassignGroups',id:reviewRound,revision:reviewState.revision,
 assignments:{1:[sam,jo,casey],2:[owner,spectator]}});
const reassigned=(await call('owner')).rounds.find(r=>r.id===reviewRound);
assert.deepEqual(Object.values(reassigned.cards).map(card=>card.hcp),[2,3]);
assert.deepEqual(Object.values(reassigned.groups).map(group=>Object.keys(group.members).length),[3,2]);
console.log('Passed mixed-size Ambrose handicaps, shared leaderboard, actual-roster drive quotas and fourth-putt eligibility.');

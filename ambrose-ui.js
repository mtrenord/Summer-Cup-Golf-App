'use strict';

// Round setup and reassignment are separate from the scorecard being displayed.
let roundSetup, groupEdit, groupReview;
const isAmbrose=r=>r?.format==='ambrose';
const ownCardId=r=>isAmbrose(r)?Number(Object.keys(r.groups).find(id=>Object.hasOwn(r.groups[id].members,state.me))??0):state.me;
const canOpenGroupScoring=r=>!r.closed&&participates(r)&&Object.values(r.cards).some(c=>c.status==='playing');
const cardName=(r,id)=>isAmbrose(r)?r.groups[id]?.name??'':nameOf(id);
const groupMembers=group=>Object.keys(group.members).map(nameOf).join(', ');
const modeLabel=s=>s.format==='ambrose'?'Ambrose Stableford':'Individual Stableford';

const roundParticipationCopy=ambrose=>ambrose?'Select everyone playing, then assign each player to a group.':
 'Selected players join immediately and can be scored for. Other players can join while the round is open.';

function proposedGroupHandicap(values){
 if(!values.length)return null;
 const sum=values.reduce((total,hcp)=>total+hcp,0);
 return Math.sign(sum)*Math.round(Math.abs(sum)/(2*values.length))||0;
}

// Existing team IDs travel with their names so renames preserve the standings key.
function seasonFormatFields(record){
 const locked=state.rounds.some(round=>round.season===record.id);
 const select=(name,caption,items,value)=>'<label>'+caption+'<select name="'+name+
  '" onchange="updateSeasonFormat(this.form)"'+(locked?' disabled':'')+'>'+options(items,value)+'</select></label>';
 return select('format','Scoring format',[{id:'individual',name:'Individual Stableford'},{id:'ambrose',name:'Ambrose Stableford'}],record.format??'individual')+
  (locked?'<p>The scoring and standings formats are locked once the season has rounds.</p>':'')+
  '<div data-ambrose-rules'+(record.format==='ambrose'?'':' hidden')+'>'+
  select('standings','Ambrose standings',[{id:'rotating',name:'Rotating groups'},{id:'fixed',name:'Fixed teams'}],record.standings??'rotating')+
  '<label>Ambrose team format<select name="teamSize" onchange="updateSeasonFormat(this.form)">'+options([
   {id:2,name:'2-person Ambrose'},{id:4,name:'4-person Ambrose'}
  ],record.teamSize??2)+'</select></label>'+
  '<label>Minimum drives per player<select name="minimumDrives">'+options([
   {id:3,name:'3 selected drives'},{id:2,name:'2 selected drives'},{id:1,name:'1 selected drive'}
  ],record.minimumDrives??3)+'</select></label>'+
  '<div data-extra-putt'+(record.teamSize===4?'':' hidden')+'><label class="inline"><input type="checkbox" name="extraPutt"'+
  (record.extraPutt?' checked':'')+'> Allow a fourth putt for a three-player team</label></div>'+
  '<label class="inline"><input type="checkbox" name="novelties"'+(record.novelties?' checked':'')+'> Groups share one set of novelties</label>'+
  '<div data-fixed-teams'+(record.standings==='fixed'?'':' hidden')+'><fieldset><legend>Season teams</legend>'+
  '<div data-team-fields>'+((record.teams?.length?record.teams:[{}]).map(teamField).join(''))+'</div>'+
  button('Add a team','addAmbroseTeam(this.form)')+'</fieldset></div></div>';
}
function teamField(team){
 return '<input type="hidden" name="teamId" value="'+esc(team.id)+'"><label>Team name<input name="teamName" maxlength="120" value="'+esc(team.name)+'"></label>';
}
function addAmbroseTeam(form){
 form.querySelector('[data-team-fields]').insertAdjacentHTML('beforeend',teamField({}));
 form.querySelector('[data-team-fields] label:last-child input').focus();
}
function updateSeasonFormat(form){
 form.querySelector('[data-ambrose-rules]').hidden=form.elements.format.value!=='ambrose';
 form.querySelector('[data-fixed-teams]').hidden=form.elements.standings.value!=='fixed';
 form.querySelector('[data-extra-putt]').hidden=form.elements.teamSize.value!=='4';
}

function ambroseRulesCaption(rules){
 const size=rules.teamSize??2;
 return size+'-person Ambrose · '+(rules.minimumDrives??3)+' selected '+((rules.minimumDrives??3)===1?'drive':'drives')+' per player'+
  (size===4?' · Fourth putt for a three-player team '+(rules.extraPutt?'allowed':'off'):'');
}

function startAmbroseSetup(payload,season){
 if(roundSetup?.season.id===season.id&&roundSetup.season.revision===season.revision&&
   JSON.stringify(roundSetup.payload.players)===JSON.stringify(payload.players))roundSetup.payload=payload;
 else roundSetup={payload,season,slots:[{}],assigned:{}};
 go('Set up groups');
}
function groupSetupView(){
 const {payload,season,slots,assigned}=roundSetup;
 const fixed=season.standings==='fixed';
 const fields=slots.map((slot,i)=>{
  const name=fixed?'<label>Season team for group '+(i+1)+'<select name="teamId" required><option value="">Choose a team</option>'+
   options(season.teams,slot.teamId)+'</select></label>':
   input('Name for group '+(i+1),'groupName','text',slot.name??'','maxlength="120"');
  return '<fieldset><legend>Group '+(i+1)+'</legend>'+name+'<p data-group-hcp="'+i+'" aria-live="polite">'+
   groupHandicapCaption(payload.players.filter(p=>assigned[p.id]===i))+'</p></fieldset>';
 }).join('');
 const choices=assignmentFields(payload.players,slots.map((slot,i)=>({id:i,name:'Group '+(i+1)})),assigned);
 const size=season.teamSize??2;
 const max=Math.min(64,Math.floor(payload.players.length/(size===4?3:2)),fixed?season.teams.length:64);
 return '<h1>Set up groups</h1><p>'+esc(season.name)+' · '+esc(ambroseRulesCaption(season))+'</p>'+
  '<p>'+(size===4?'Assign three or four players to each team.':'Assign exactly two players to each team.')+'</p>'+
  section('Groups',form('ambroseRound',fields+'<div class="row">'+button('Add group','resizeAmbroseSetup(this.form,1)','',slots.length>=max)+
   button('Remove last group','resizeAmbroseSetup(this.form,-1)','',slots.length===1)+'</div>'+choices+
   '<p aria-live="polite" data-unassigned>'+unassignedCaption(payload.players,assigned)+'</p>','Start Ambrose round'))+
  button('Back to round details',"saveGroupSetup(document.getElementById('ambroseRound'));go('New round')");
}
function assignmentFields(players,groups,assigned){
 return '<fieldset><legend>Assign players to groups</legend>'+players.map(p=>
  '<label>'+esc(nameOf(p.id))+' · HC '+p.hcp+'<select name="groupFor'+p.id+'" required><option value="">Unassigned</option>'+
  options(groups,assigned[p.id])+'</select></label>').join('')+'</fieldset>';
}
function groupHandicapCaption(players){
 const hcp=proposedGroupHandicap(players.map(p=>p.hcp));
 return hcp==null?'Group handicap pending player assignment.':'Group handicap '+hcp+' · '+players.reduce((sum,p)=>sum+p.hcp,0)+' ÷ '+(2*players.length)+' rounded';
}
function unassignedCaption(players,assigned){
 const remaining=players.filter(p=>assigned[p.id]==null).map(p=>nameOf(p.id));
 return remaining.length?'Unassigned: '+esc(remaining.join(', ')):'All players assigned.';
}
function readAssignments(form,players){
 return Object.fromEntries(players.flatMap(({id})=>{
  const value=form.elements['groupFor'+id].value;
  return value===''?[]:[[id,Number(value)]];
 }));
}
function saveGroupSetup(form){
 const {payload,season}=roundSetup;
 const data=new FormData(form);
 roundSetup.slots=season.standings==='fixed'?data.getAll('teamId').map(value=>({teamId:Number(value)})):
  data.getAll('groupName').map(name=>({name}));
 roundSetup.assigned=readAssignments(form,payload.players);
}
function resizeAmbroseSetup(form,increment){
 saveGroupSetup(form);
 if(increment===1)roundSetup.slots.push({});
 else{
  roundSetup.slots.pop();
  roundSetup.assigned=Object.fromEntries(Object.entries(roundSetup.assigned).filter(([,group])=>group<roundSetup.slots.length));
 }
 draw();
 if(increment===1){
  document.querySelectorAll('#ambroseRound input[name=groupName], #ambroseRound select[name=teamId]')[roundSetup.slots.length-1]?.focus();
 }else document.querySelector('#ambroseRound .row button')?.focus();
}
document.addEventListener('change',event=>{
 const form=event.target.form;
 if(form?.id!=='ambroseRound'||!event.target.name.startsWith('groupFor'))return;
 const {payload}=roundSetup;
 const assigned=readAssignments(form,payload.players);
 form.querySelector('[data-unassigned]').textContent=payload.players.some(p=>assigned[p.id]==null)?
  'Unassigned: '+payload.players.filter(p=>assigned[p.id]==null).map(p=>nameOf(p.id)).join(', '):'All players assigned.';
 for(const [index,output] of [...form.querySelectorAll('[data-group-hcp]')].entries())
  output.textContent=groupHandicapCaption(payload.players.filter(p=>assigned[p.id]===index));
});

async function finishAmbroseSetup(form){
 saveGroupSetup(form);
 const {payload,slots,assigned}=roundSetup;
 const groups=slots.map((slot,i)=>({...slot,players:payload.players.filter(p=>assigned[p.id]===i).map(p=>p.id)}));
 if(!validateAmbroseTeamSizes(groups.map(g=>g.players),roundSetup.season.teamSize??2))return;
 await send({...payload,groups},out=>{rid=out.id;pid=0;hole=payload.start;page='Round board';roundSetup=null;});
}

function validateAmbroseTeamSizes(groups,size){
 const invalid=groups.some(group=>size===2?group.length!==2:size===4?![3,4].includes(group.length):!group.length);
 if(invalid)note(size===2?'Assign exactly two players to each team.':size===4?'Assign three or four players to each team.':'Assign a player to each group.');
 return !invalid;
}

function openGroupEdit(){
 const r=round();
 if(r.closed||!manager(r))return;
 const players=[],assigned={};
 for(const [id,g] of Object.entries(r.groups)){
  for(const [player,hcp] of Object.entries(g.members)){players.push({id:Number(player),hcp});assigned[player]=Number(id);}
 }
 groupEdit={round:r,players,assigned};
 go('Edit groups');
}
function groupEditView(){
 const {round:r,players,assigned}=groupEdit;
 const groups=Object.entries(r.groups).map(([id,g])=>({id,name:g.name}));
 return '<h1>Edit group assignments</h1>'+section(r.course.name,
  form('reviewGroups',assignmentFields(players,groups,assigned),'Review changes'))+button('Cancel',"go('Round board')");
}
function prepareGroupReview(form){
 const {round:r,players}=groupEdit;
 const assigned=readAssignments(form,players);
 const assignments=Object.fromEntries(Object.keys(r.groups).map(id=>[id,players.filter(p=>assigned[p.id]===Number(id)).map(p=>p.id)]));
 if(!validateAmbroseTeamSizes(Object.values(assignments),r.ambrose.teamSize))return;
 const changes=Object.entries(assignments).filter(([id,ids])=>ids.length!==Object.keys(r.groups[id].members).length||
  ids.some(player=>!Object.hasOwn(r.groups[id].members,player)));
 if(!changes.length){note('Change at least one group assignment.');return;}
 const scored=changes.some(([id])=>r.cards[id].started||Object.keys(r.cards[id].scores).length||r.cards[id].status!=='playing');
 if(scored&&!admin()){note('An administrator must review changes to groups that have started scoring.');return;}
 groupEdit.assigned=assigned;
 groupReview={assignments,scored,changes};
 go('Review groups');
}
function groupReviewView(){
 const {round:r,players}=groupEdit;
 const {scored,changes}=groupReview;
 const summaries=changes.map(([id,memberIds])=>{
  const c=r.cards[id],next=proposedGroupHandicap(players.filter(p=>memberIds.includes(p.id)).map(p=>p.hcp));
  const lost=Object.entries(c.drives??{}).filter(([,player])=>!memberIds.includes(player)).map(([hole])=>hole);
  return section(r.groups[id].name,'<p>Current members: '+esc(groupMembers(r.groups[id]))+'</p><p>Proposed members: '+
   esc(memberIds.map(nameOf).join(', '))+'</p><p>Handicap '+c.hcp+' → '+next+' · Card points '+totals(r,c).points+' → '+totals(r,{...c,hcp:next}).points+'.</p>'+
   (lost.length?'<p>Drives assigned to departing members will be cleared on holes '+esc(lost.join(', '))+'.</p>':''));
 }).join('');
 const credit=r.ambrose.standings==='fixed'?'Season credit follows the named team. Its points may change with its handicap.':
  'Season credit for each finished group card follows the proposed members. Players moved to another group receive that group’s result.';
 return '<h1>Review group changes</h1>'+summaries+'<p>'+esc(credit)+'</p>'+
  form('confirmGroups',(scored?input('Reason for changing a group after scoring','reason','text','','maxlength="120"'):'')+
  '<label class="inline"><input type="checkbox" name="confirmed" required> I reviewed the effect on scores and standings.</label>','Save group assignments')+
  button('Back to group assignments',"go('Edit groups')");
}
async function saveGroupReview(data){
 const {round:r}=groupEdit;
 await send({action:'reassignGroups',id:r.id,revision:r.revision,assignments:groupReview.assignments,
  confirmed:data.has('confirmed'),reason:data.get('reason')},()=>{page='Round board';note('Group assignments saved.');});
}

// Group leaderboards and cards use the same Stableford arithmetic as individual cards.
function ambroseTable(label,head,rows){
 return table(head,rows).replace('<div class="scroll">','<div class="scroll" tabindex="0" role="region" aria-label="'+esc(label)+'">');
}
function ambroseBoard(r,entries){
 let rank=0,last;
 const rows=entries.map(({id,c,t},i)=>{
  if(t.points!==last)rank=i+1;
  last=t.points;
  return row([rank,button(cardName(r,id),'pid='+id+";go('Card')",'link'),esc(groupMembers(r.groups[id])),t.played,t.points,esc(c.status)]);
 }).join('');
 const own=ownCardId(r);
 const resume=canOpenGroupScoring(r)?button('Open group scoring','pid='+own+";go('Score')",'primary'):'';
 const manage=manager(r)&&!r.closed?button('Edit group assignments','openGroupEdit()'):'';
 const actions=!manager(r)||r.closed?'':entries.filter(({c})=>c.status==='playing').map(({id,t})=>
  (!t.played?button('No-show · '+cardName(r,id),"changeStatus('absent',"+id+")"):'')+
  button('Withdraw · '+cardName(r,id),"changeStatus('withdraw',"+id+")")).join(' ');
 return '<h1>Round leaderboard</h1><p>'+esc(r.course.name)+' · '+today(r)+' · Ambrose Stableford · '+(r.closed?'Final':'Live')+'</p>'+
  (r.ambrose.minimumDrives!==undefined?'<p>'+esc(ambroseRulesCaption(r.ambrose))+'</p>':'')+
  section('Group standings',ambroseTable('Ambrose group standings',['Rank','Group','Members','Holes','Points','Status'],rows))+
  '<div class="row">'+resume+manage+'</div>'+(actions?'<details><summary>Manage group participation</summary>'+actions+'</details>':'');
}

// Drives can be selected while playing a hole. Credit starts when the hole has a score or pickup.
function driveProgress(r,id){
 const card=r.cards[id],minimum=r.ambrose.minimumDrives;
 const counts=Object.fromEntries(Object.keys(r.groups[id].members).map(player=>[player,0]));
 const played=Object.keys(card.scores);
 let credited=0;
 for(const hole of played){
  const player=card.drives?.[hole];
  if(Object.hasOwn(counts,player)){counts[player]++;credited++;}
 }
 const needed=Object.values(counts).reduce((sum,count)=>sum+Math.max(minimum-count,0),0);
 return {counts,needed,remaining:r.course.holes.length-played.length,uncredited:played.length-credited};
}
function driveProgressView(r,id){
 const {counts,needed,remaining,uncredited}=driveProgress(r,id);
 const minimum=r.ambrose.minimumDrives;
 return '<p>'+remaining+' holes remaining'+(uncredited?' · '+uncredited+' played without a selected drive':'')+'.</p>'+
  '<ul>'+Object.entries(counts).map(([player,count])=>'<li>'+esc(nameOf(player))+' · '+count+' selected · '+Math.max(0,minimum-count)+' still needed</li>').join('')+'</ul>'+
  (needed>remaining+uncredited?'<p><strong>Too few holes remain to meet the drive minimum with the recorded selections.</strong></p>':'');
}
function driveScoringView(r,id,locked){
 const members=Object.keys(r.groups[id].members).map(id=>({id,name:nameOf(id)}));
 return '<div class="ambrose-drives"><label>Selected drive<select onchange="selectAmbroseDrive(this)"'+(locked?' disabled':'')+
  '><option value="">Choose the player whose drive was used</option>'+options(members,r.cards[id].drives?.[hole])+'</select></label>'+
  '<h3>Drive tally</h3>'+driveProgressView(r,id)+'</div>';
}
function selectAmbroseDrive(select){
 const r=round(),c=card();
 if(!online||pending||!canScore(r,c)){select.value=c.drives?.[hole]??'';return;}
 const drive=select.value===''?null:Number(select.value);
 const reason=c.status==='finished'?prompt('Reason for correcting this selected drive (1–120 characters)'):'';
 if(c.status==='finished'&&!reason?.trim()){select.value=c.drives?.[hole]??'';return;}
 return send({action:'selectDrive',id:rid,player:pid,version:c.version,hole,drive,reason});
}

function ambroseCard(r,c,canEdit){
 const group=r.groups[pid];
 const flags=r.ambrose.novelties;
 const drives=r.ambrose.minimumDrives!==undefined;
 const headers=['Hole','Par','Index','Gross','Shots','Net','Points',...(drives?['Selected drive']:[]),...(flags?['Novelties']:[]),'Last edited by'];
 const rows=r.course.holes.map((h,i)=>{
  const n=i+1,s=c.scores[n],v=result(r,c,n),allowance=shots(c.hcp,h.si);
  const net=v?.adj==='P'?'P':v?v.adj-allowance:'—';
  return row([canEdit?button('Hole '+n,'hole='+n+";go('Score')",'link'):n,h.par,h.si,v?.raw??'—',allowance,net,
   holePointsDisplay(v),...(drives?[esc(nameOf(c.drives?.[n])||'—')]:[]),...(flags?[esc(s?.flags.map(flag=>nNames[flag]).join(', '))]:[]),esc(nameOf(c.lastEditors?.[n]))]);
 }).join('');
 const totalsRow=totals(r,c);
 const back=cardFromScoring?button('Back to scoring',"go('Score')"):'';
 const score=canEdit&&!cardFromScoring?button(c.status==='finished'?'Correct a hole':'Resume group scoring',"go('Score')"):'';
 return '<h1 id="scorecard-heading" tabindex="-1">Group scorecard</h1><p>'+esc(group.name)+' · '+esc(groupMembers(group))+'</p>'+
  '<p>'+esc(r.course.name)+' · '+today(r)+' · Handicap '+c.hcp+' · '+esc(c.status)+'</p>'+back+
  (drives?section('Drive tally',driveProgressView(r,pid)):'')+
  section('Hole scores',ambroseTable('Ambrose hole scores',headers,rows)+'<p><strong>'+totalsRow.points+' points</strong> from '+totalsRow.played+' scored holes.</p>')+
  '<div class="row">'+button('Round leaderboard',"go('Round board')")+score+'</div>';
}

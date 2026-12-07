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
 const max=Math.min(64,payload.players.length,fixed?season.teams.length:64);
 return '<h1>Set up groups</h1><p>'+esc(season.name)+' · Ambrose Stableford</p>'+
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
 if(groups.some(g=>!g.players.length)){note('Assign a player to each group.');return;}
 await send({...payload,groups},out=>{rid=out.id;pid=0;hole=payload.start;page='Round board';roundSetup=null;});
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
 if(Object.values(assignments).some(group=>!group.length)){note('Assign a player to each group.');return;}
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
  return section(r.groups[id].name,'<p>Current members: '+esc(groupMembers(r.groups[id]))+'</p><p>Proposed members: '+
   esc(memberIds.map(nameOf).join(', '))+'</p><p>Handicap '+c.hcp+' → '+next+' · Card points '+totals(r,c).points+' → '+totals(r,{...c,hcp:next}).points+'.</p>');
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
  section('Group standings',ambroseTable('Ambrose group standings',['Rank','Group','Members','Holes','Points','Status'],rows))+
  '<div class="row">'+resume+manage+'</div>'+(actions?'<details><summary>Manage group participation</summary>'+actions+'</details>':'');
}
function ambroseCard(r,c,canEdit){
 const group=r.groups[pid];
 const flags=r.ambrose.novelties;
 const headers=['Hole','Par','Index','Gross','Shots','Net','Points',...(flags?['Novelties']:[]),'Last edited by'];
 const rows=r.course.holes.map((h,i)=>{
  const n=i+1,s=c.scores[n],v=result(r,c,n),allowance=shots(c.hcp,h.si);
  const net=v?.adj==='P'?'P':v?v.adj-allowance:'—';
  return row([canEdit?button('Hole '+n,'hole='+n+";go('Score')",'link'):n,h.par,h.si,v?.raw??'—',allowance,net,
   holePointsDisplay(v),...(flags?[esc(s?.flags.map(flag=>nNames[flag]).join(', '))]:[]),esc(nameOf(c.lastEditors?.[n]))]);
 }).join('');
 const totalsRow=totals(r,c);
 const back=cardFromScoring?button('Back to scoring',"go('Score')"):'';
 const score=canEdit&&!cardFromScoring?button(c.status==='finished'?'Correct a hole':'Resume group scoring',"go('Score')"):'';
 return '<h1 id="scorecard-heading" tabindex="-1">Group scorecard</h1><p>'+esc(group.name)+' · '+esc(groupMembers(group))+'</p>'+
  '<p>'+esc(r.course.name)+' · '+today(r)+' · Handicap '+c.hcp+' · '+esc(c.status)+'</p>'+back+
  section('Hole scores',ambroseTable('Ambrose hole scores',headers,rows)+'<p><strong>'+totalsRow.points+' points</strong> from '+totalsRow.played+' scored holes.</p>')+
  '<div class="row">'+button('Round leaderboard',"go('Round board')")+score+'</div>';
}

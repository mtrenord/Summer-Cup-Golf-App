// Ambrose season rules and group snapshots used by the Worker.
const seasonFormat=season=>season.format??'individual';

function groupHandicap(members){
 const values=Object.values(members);
 const sum=values.reduce((total,hcp)=>total+hcp,0);
 return Math.sign(sum)*Math.round(Math.abs(sum)/(2*values.length))||0;
}

// The selected tee shot counts after the team records strokes or a pickup for that hole.
function validateDriveQuota(r,id){
 const minimum=r.ambrose.minimumDrives;
 if(minimum===undefined)return;
 const card=r.cards[id];
 const remaining=Object.fromEntries(Object.keys(r.groups[id].members).map(player=>[player,minimum]));
 for(const hole of Object.keys(card.scores)){
  const player=card.drives?.[hole];
  if(Object.hasOwn(remaining,player))remaining[player]--;
 }
 check(Object.values(remaining).every(count=>count<=0),'Each team member must meet the minimum selected drives.');
}

async function saveSeason(db,d){
 const prior=d.id===undefined?null:await getRecord(db,'season',d.id);
 const format=d.format??(prior?seasonFormat(prior):'individual');
 check(['individual','ambrose'].includes(format),'Choose a scoring format.');
 const body={name:label(d.name),minimum:integer(d.minimum,1,999),holes:integer(d.holes,1,18),format};
 if(format==='ambrose'){
  const standings=d.standings??prior?.standings??'rotating';
  check(['fixed','rotating'].includes(standings),'Choose an Ambrose standings format.');
  const oldTeams=prior?.teams??[];
  const submitted=d.teams??oldTeams;
  check(Array.isArray(submitted)&&submitted.length<=64,'Use up to 64 fixed teams.');
  const ids=new Set(oldTeams.map(team=>team.id));
  let next=Math.max(0,...ids);
  const teams=submitted.map(team=>{
   check(team.id==null||ids.delete(team.id),'A fixed team changed. Reopen the season.');
   return {id:team.id??++next,name:label(team.name)};
  });
  check(!ids.size,'Keep existing fixed teams so their standings can still be identified.');
  check(new Set(teams.map(team=>team.name.toLowerCase())).size===teams.length,'Give each team a different name.');
  check(standings!=='fixed'||teams.length>0,'Add at least one fixed team.');
  Object.assign(body,{standings,novelties:d.novelties??prior?.novelties??false,teams});
  check(typeof body.novelties==='boolean','Choose whether groups can use novelties.');
  const teamSize=d.teamSize??prior?.teamSize??2;
  check(teamSize===2||teamSize===4,'Choose 2-person or 4-person Ambrose.');
  const extraPutt=d.extraPutt??prior?.extraPutt??false;
  check(typeof extraPutt==='boolean','Choose whether short teams get an extra putt.');
  Object.assign(body,{teamSize,minimumDrives:integer(d.minimumDrives??prior?.minimumDrives??3,1,3),
   extraPutt:teamSize===4&&extraPutt});
 }
 if(!prior)return saveClubRecord(db,d,body);
 const unchanged=seasonFormat(prior)===format&&(format!=='ambrose'||prior.standings===body.standings);
 if(unchanged)return saveClubRecord(db,d,body);
 // The write and check share a statement so a new round cannot race a rule change.
 const saved=await db.prepare(`UPDATE records SET body=?,revision=revision+1
  WHERE kind='season' AND id=? AND revision=? AND NOT EXISTS (
   SELECT 1 FROM records WHERE kind='round' AND json_extract(body,'$.season')=?)`)
  .bind(JSON.stringify(body),d.id,d.revision,d.id).run();
 check(saved.meta.changes,'The season changed or already has rounds. Reopen it before changing its format.');
 return d.id;
}

// Partition the selected roster and take a detached snapshot of each group's name and handicaps.
function createAmbroseGroups(season,players,selection){
 check(Array.isArray(selection)&&selection.length>0&&selection.length<=Object.keys(players).length,'Set up at least one non-empty group.');
 const assigned=new Set();
 const teamIds=new Set();
 const names=new Set();
 const groups={};
 for(const [index,group] of selection.entries()){
  const team=season.standings==='fixed'?season.teams.find(team=>team.id===group.teamId):null;
  check(season.standings!=='fixed'||(team&&!teamIds.has(team.id)),'Select a different season team for each group.');
  if(team)teamIds.add(team.id);
  const name=team?.name??label(group.name);
  check(!names.has(name.toLowerCase()),'Give each group a different name.');
  names.add(name.toLowerCase());
  check(Array.isArray(group.players)&&group.players.length>0,'Assign at least one player to each group.');
  if(season.teamSize===2)check(group.players.length===2,'Assign exactly two players to each team in 2-person Ambrose.');
  if(season.teamSize===4)check([3,4].includes(group.players.length),'Assign three or four players to each team in 4-person Ambrose.');
  const members={};
  for(const id of group.players){
   check(Number.isInteger(id)&&Object.hasOwn(players,id)&&!assigned.has(id),'Assign each selected player to exactly one group.');
   assigned.add(id);
   members[id]=players[id].hcp;
  }
  groups[index+1]={name,members,...(team?{teamId:team.id}:{})};
 }
 check(assigned.size===Object.keys(players).length,'Assign every selected player to a group.');
 return groups;
}

// Review uses the round revision and immutable handicap inputs to prevent a stale reassignment.
async function reassignAmbroseGroups(db,me,d){
 const r=await getRecord(db,'round',d.id);
 check(r.format==='ambrose'&&!r.closed,'Group assignments can only be changed in an open Ambrose round.');
 check(me.admin||r.creator===me.id,'Only the round creator or an administrator can change groups.');
 check(r.revision===d.revision,'The round changed. Review its current groups again.');
 const old=r.groups;
 check(d.assignments&&Object.keys(d.assignments).length===Object.keys(old).length,'Review every group.');
 const players=Object.assign({},...Object.values(old).map(group=>
  Object.fromEntries(Object.entries(group.members).map(([id,hcp])=>[id,{hcp}]))));
 const rules={...r.ambrose,teams:Object.values(old).map(g=>({id:g.teamId,name:g.name}))};
 const proposed=createAmbroseGroups(rules,players,Object.entries(old).map(([id,g])=>
  ({name:g.name,teamId:g.teamId,players:d.assignments[id]})));
 const changed=Object.keys(old).filter(id=>JSON.stringify(old[id].members)!==JSON.stringify(proposed[id].members));
 check(changed.length,'Change at least one group assignment.');
 const hasScoring=changed.some(id=>r.cards[id].started||Object.keys(r.cards[id].scores).length||r.cards[id].status!=='playing');
 check(!hasScoring||me.admin,'An administrator must review changes to groups that have started scoring.');
 check(!hasScoring||d.confirmed===true,'Confirm the effect on group points and season credit.');
 const reason=hasScoring?label(d.reason):null;
 const adjustments=changed.map(id=>({group:Number(id),before:old[id].members,after:proposed[id].members,
  handicapBefore:r.cards[id].hcp,handicapAfter:groupHandicap(proposed[id].members)}));
 for(const entry of adjustments){
  const card=r.cards[entry.group];
  card.hcp=entry.handicapAfter;
  card.version++;
  if(card.drives){
   entry.removedDrives=Object.fromEntries(Object.entries(card.drives).filter(([,id])=>!Object.hasOwn(entry.after,id)));
   for(const hole of Object.keys(entry.removedDrives))delete card.drives[hole];
  }
 }
 r.groups=proposed;
 for(const {group} of adjustments)if(r.cards[group].status==='finished')validateDriveQuota(r,group);
 if(reason)(r.groupChanges??=[]).push({editor:me.id,time:Date.now(),reason,adjustments});
 delete r.id;
 delete r.revision;
 const saved=await db.prepare("UPDATE records SET body=?,revision=revision+1 WHERE kind='round' AND id=? AND revision=?")
  .bind(JSON.stringify(r),d.id,d.revision).run();
 check(saved.meta.changes,'The round changed. Review its current groups again.');
 return d.id;
}

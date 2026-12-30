import {createNavGrid} from '@lowtolerance/taf/game';
import {openPersistentWorld,createMemoryGameStore} from '@lowtolerance/taf/game/persistent';
import {createMissionBoard,postMission,claimMission,completeMission,advanceMissions,createTurns,playTurn,advanceTurns}
  from '@lowtolerance/taf/game/async-play';
import {createCompetition,restoreCompetition,createGhost,sampleGhost}
  from '@lowtolerance/taf/game/competition';

export const rows=[
  '~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~###~~~',
  '~~###~~~~~~~#...###',
  '~#....==----==.#..#',
  '~..##.~~~~~~#.....#',
  '~..#..#~~~~~##.##.#',
  '~.....#~~~~~~#...#~',
  '~~####~~~~~~~~###~~',
];
const game='tidepost/1',seed='shoal',season='winter';
const home={Nia:{x:1,y:6},Sol:{x:17,y:5}};
const goal={x:7,y:4};
const hour=3600000;
export const crossing=8*hour;
const dirs={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
const land=(x,y,dawn)=>'.='.includes(rows[y]?.[x]??'#') || dawn && rows[y]?.[x]==='-';
const nav=[false,true].map(dawn=>createNavGrid({width:19,height:9,
  cost:(x,y)=>land(x,y,dawn)?1:0}));
const routes=nav.map(grid=>grid.flow(goal));
const message='Sol lit your beacon';
const atLamp=actor=>actor.x===goal.x && actor.y===goal.y;
const track=who=>[{...home[who],tick:0}];
const board=board=>createCompetition({game,seed,season,board}).snapshot();

function first() {
  return {phase:'build',moves:0,actor:home.Nia,path:track('Nia'),turns:null,
    jobs:createMissionBoard({balances:{Nia:10,Sol:0}}),cove:board('Cove'),inlet:board('Inlet')};
}
function result(s,who,local) {
  const table=restoreCompetition(s[local]);
  const ghost=createGhost({game,seed,points:s.path});
  table.submit(who,Math.max(1,100-s.moves),ghost);
  return table.snapshot();
}

// Validate the nested G9 records before login can write a damaged save.
// Both flow fields are static, so reachability takes one lookup per cell.
function validate(s) {
  try {
    const {phase,moves,path,actor}=s;
    const build=phase==='build',complete=phase==='mail' || phase==='done';
    const east=!build && phase!=='night',route=routes[Number(east)];
    if (!['build','night','claim','carry','mail','done'].includes(phase) ||
        !Number.isSafeInteger(moves) || moves<0 || !Number.isFinite(route.distance(actor)) ||
        !Array.isArray(path) || path.length!==Math.min(64,moves+1)) return false;
    createGhost({game,seed,points:path});
    for (const [i,p] of path.entries()) {
      const prior=path[i-1];
      if (p.tick!==moves-path.length+i+1 || !Number.isFinite(route.distance(p)) ||
          (prior && Math.abs(p.x-prior.x)+Math.abs(p.y-prior.y)!==1)) return false;
    }
    const end=path.at(-1),expected=phase==='done'?home.Nia:end;
    if (actor.x!==expected.x || actor.y!==expected.y || ((phase==='night' || complete) && !atLamp(end)))
      return false;
    const jobs=advanceMissions(s.jobs,s.jobs.now),job=jobs.missions[0];
    if (jobs.total!==10 || jobs.balances.Nia!==(build?10:4) || jobs.balances.Sol!==(complete?6:0) ||
        jobs.missions.length!==(build?0:1)) return false;
    if (build) {
      if (s.turns!==null) return false;
    } else {
      const turns=advanceTurns(s.turns,s.turns.now);
      const status=complete?'completed':phase==='carry'?'claimed':'open';
      if (job.status!==status || job.owner!=='Nia' || job.reward!==6 ||
          job.objective.kind!=='light' || job.objective.lamp!=='west' ||
          job.assignee!==(status==='open'?null:'Sol') || turns.finished!==complete ||
          turns.turn!==(complete?3:2) || (!complete && (turns.current!=='Sol' || turns.deadline!==job.expires)))
        return false;
    }
    for (const [table,id,posted,received] of [
      [s.cove,'Cove',!build,phase==='done'],[s.inlet,'Inlet',complete,east],
    ]) {
      const local=restoreCompetition(table).publish();
      if (local.game!==game || local.seed!==seed || local.season!==season || local.board!==id ||
          local.revision!==Number(posted) || table.peers.length!==Number(received) ||
          (received && table.peers[0].board!==(id==='Cove'?'Inlet':'Cove'))) return false;
    }
    return true;
  } catch { return false; }
}

// The host supplies the principal and time. The game accepts only direction
// names and an action button. The two boards are local to this sample.
function update(s,c) {
  const {at:now,player,data}=c;
  if (c.event==='low-tide' && s.phase==='night') {
    const inlet=restoreCompetition(s.inlet);
    if (!inlet.receive('Cove',restoreCompetition(s.cove).publish()) ||
        !c.schedule('mission-expiry',s.jobs.missions[0].expires,null)) return;
    return {...s,phase:'claim',actor:home.Sol,moves:0,path:track('Sol'),inlet:inlet.snapshot()};
  }
  if (c.event==='mission-expiry' && (s.phase==='claim' || s.phase==='carry')) {
    const jobs=advanceMissions(s.jobs,now);
    if (jobs.missions[0].status!=='expired' || jobs.balances.Nia!==10 || !c.remove('west')) return;
    return first();
  }
  if (c.event==='mailboat' && s.phase==='mail') {
    const cove=restoreCompetition(s.cove);
    if (!cove.receive('Inlet',restoreCompetition(s.inlet).publish())) return;
    return {...s,phase:'done',actor:home.Nia,cove:cove.snapshot()};
  }
  if (c.event || typeof data!=='string' || !['build','claim','carry'].includes(s.phase)) return;
  const building=s.phase==='build';
  if (player!==(building?'Nia':'Sol')) return;
  const request={player,now,id:1};
  if (s.phase==='claim') {
    if (data!=='use') return;
    const jobs=claimMission(s.jobs,request);
    if (jobs) return {...s,phase:'carry',jobs};
    return;
  }
  if (Object.hasOwn(dirs,data)) {
    const [dx,dy]=dirs[data],x=s.actor.x+dx,y=s.actor.y+dy;
    if (!land(x,y,!building)) return;
    const moves=s.moves+1;
    return {...s,moves,actor:{x,y},path:[...s.path.slice(-63),{x,y,tick:moves}]};
  }
  if (data!=='use' || !atLamp(s.actor)) return;
  if (building) {
    const jobs=postMission(s.jobs,{...request,reward:6,expires:now+72*hour,
      objective:{kind:'light',lamp:'west'}});
    const turns=playTurn(createTurns({players:['Nia','Sol'],now,turnMs:72*hour}),{player,now,turn:1});
    if (!jobs || !turns || !c.build('west',goal.x,goal.y,{kind:'lighthouse'}) ||
        !c.schedule('low-tide',now+6*hour,null)) return;
    return {...s,phase:'night',jobs,turns,cove:result(s,player,'cove')};
  }
  const lamp=c.structures.find(x=>x.id==='west');
  const jobs=completeMission(s.jobs,request,o=>o.kind==='light' && o.lamp===lamp?.id &&
    lamp.owner==='Nia' && lamp.x===s.actor.x && lamp.y===s.actor.y);
  const turns=playTurn(s.turns,{player,now,turn:2,winner:null});
  if (!jobs || !turns || (!c.online('Nia') && !c.encounter('Nia',{text:message,reward:6})) ||
      !c.schedule('mailboat',now+6*hour,null)) return;
  c.cancel('mission-expiry');
  return {...s,phase:'mail',jobs,turns,inlet:result(s,player,'inlet')};
}

export function openHarbor(store,clock) {
  return openPersistentWorld({key:'tidepost',game,store,clock,initial:first(),update,validate,
    project:(s,{structures})=>({state:s,lamp:structures[0]??null})});
}

export function scene(s,lamp) {
  const {phase,actor}=s,lit=phase==='mail' || phase==='done',dawn=!['build','night'].includes(phase);
  const remote=restoreCompetition(phase==='done'?s.cove:s.inlet);
  const ghost=remote.standings().find(entry=>entry.player===(phase==='done'?'Sol':'Nia'))?.ghost;
  const trail=ghost?ghost.points.map(p=>sampleGhost(ghost,p.tick)):[];
  return {rows,lit,built:!!lamp,dawn,actor,goal,trail,offline:phase==='night' || phase==='mail'};
}

export function guide(s) {
  if (s.phase==='done') return null;
  if (['mail','night'].includes(s.phase)) return 'next';
  if (s.phase==='claim' || atLamp(s.actor)) return 'use';
  const {x,y}=s.actor,target=nav[Number(s.phase==='carry')].path(s.actor,goal).points[1];
  return Object.keys(dirs).find(k=>x+dirs[k][0]===target.x && y+dirs[k][1]===target.y);
}

// Pass-and-play only. A live BBS should authenticate two different callers
// and run openHarbor on the host, without giving either caller this driver.
export function tidepost(store=createMemoryGameStore()) {
  let time=store.load('tidepost')?.value.time??0;
  let host=openHarbor(store,()=>time),seat;
  function login() {
    const phase=host.read().state.phase;
    if (phase==='night' || phase==='mail') return;
    seat=host.connect(phase==='build' || phase==='done'?'Nia':'Sol');
    if (!seat) throw Error('Tidepost login failed');
  }
  login();
  function read() {
    const {state,structures}=host.read();
    const who=seat?.id??null,notice=seat?.read()?.notices[0]?.data.text??
      (who==='Nia' && state.phase==='done'?message:null);
    return {state,who,notice,scene:scene(state,structures[0]),next:guide(state)};
  }
  function act(action) {
    if (!seat) {
      if (action!=='next') return false;
      host.close();
      time+=crossing;
      host=openHarbor(store,()=>time);
      host.advance();
      login();
      return true;
    }
    const ticket=seat.read();
    if (!ticket || !seat.act(ticket.next,action)) return false;
    if (['night','mail'].includes(host.read().state.phase)) {
      seat.disconnect();
      seat=null;
    }
    return true;
  }
  return {read,act,close(){seat?.disconnect();host.close();}};
}

import {createNavGrid,canSee} from '@lowtolerance/taf/game';
import {createGameServer,createGameReplica} from '@lowtolerance/taf/game/multiplayer';
import {generateDungeon,placeLoot} from '@lowtolerance/taf/game/generation';
import {createSpatialMixer,spatialCue} from '@lowtolerance/taf/game/spatial';

const offsets={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0],wait:[0,0]};
const same=(a,b)=>a.x===b.x && a.y===b.y;
export const rate=16000;
// A short decaying sonar chirp. Generate a mono effect once and position it
// separately for each listener. No sound files or output device required.
const ping=Float32Array.from({length:1920},(_,i)=>{
  const t=i/rate;
  return .84*Math.sin(2*Math.PI*(780*t-1200*t*t))*Math.min(i/50,1)*Math.exp(-28*t);
});

export function vault(seed) {
  const map=generateDungeon({width:19,height:10,seed});
  const opaque=(x,y)=>map.rows[y]?.[x]!=='.';
  const grid=createNavGrid({...map,cost:(x,y)=>opaque(x,y)?0:1});
  const slots=placeLoot(map,{seed,count:7,exclude:[map.spawn,map.exit],minDistance:2});
  const beacons=slots.slice(0,4);
  const actors=[map.spawn,...slots.slice(4)].map((point,i)=>({
    ...point,id:i+1,charged:false,safe:false,
  }));
  const target=actor=>actor.charged ? map.exit : beacons[actor.id-1];
  const path=actor=>grid.path(actor,target(actor)).points;
  function guide(actor) {
    const next=path(actor)[1];
    return next ? Object.keys(offsets).find(dir=>actor.x+offsets[dir][0]===next.x &&
      actor.y+offsets[dir][1]===next.y) : 'wait';
  }
  function move(actor,action) {
    const [dx,dy]=offsets[action];
    if (actor.safe || opaque(actor.x+dx,actor.y+dy)) return actor;
    const next={...actor,x:actor.x+dx,y:actor.y+dy};
    if (same(next,beacons[actor.id-1])) next.charged=true;
    if (next.charged && same(next,map.exit)) next.safe=true;
    return next;
  }
  function update(state,{commands}) {
    const entities=state.entities.slice();
    for (const {player,data} of commands) {
      if (player<=4) entities[player-1]=move(entities[player-1],data);
    }
    return {entities,meta:{seed,safe:entities.filter(a=>a.safe).length}};
  }
  const rules={game:'echo-vault/1/'+seed,capacity:4,perTick:1,
    initial:{entities:actors,meta:{seed,safe:0}},update,
    validate:key=>typeof key==='string' && Object.hasOwn(offsets,key)};
  const acoustics={occlusion:(from,to)=>canSee(from,to,{range:30,opaque})?0:.52};
  const source=actor=>({label:actor.charged?'Exit':'Beacon',position:target(actor),range:30});
  const listener=actor=>({position:actor});
  function cue(actor) { return spatialCue(listener(actor),source(actor),acoustics); }
  function sonar(actor) {
    const mixer=createSpatialMixer({listener:listener(actor),...acoustics,sampleRate:rate,reverb:.23});
    mixer.play(source(actor),ping);
    return mixer.renderPCM(2880);
  }
  return {map,beacons,target,path,guide,move,rules,cue,sonar};
}

// Offline play seats three navigators beside the player. They submit moves
// through the same server interfaces as the four remote loopback players.
export function expedition(seed=17) {
  const level=vault(seed),server=createGameServer(level.rules);
  const links=['diver','kelp','coral','ray'].map(name=>server.join(name));
  const view=createGameReplica();
  function sync() {
    const packet=links[0].read();
    if (!view.apply(packet) || !links[0].ack(packet.revision)) throw Error('Vault sync failed');
  }
  sync();
  function turn(action) {
    if (view.state.meta.safe===4) return;
    links.forEach((link,i)=>{
      const input=i===0 && action ? action : level.guide(view.state.entities[i]);
      if (!link.input(link.next,input)) throw Error('Invalid dive input');
    });
    server.step();
    sync();
  }
  return {level,turn,get state(){return view.state;},recording:()=>server.recordingData(),close:server.close};
}

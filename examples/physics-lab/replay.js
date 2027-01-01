// The simulation publishes ids, never solver handles. This sidecar is the
// minimum game-specific state needed to redraw a frame at any presentation tier.
export function labState(bay,members,paused) {
  const state={paused,hits:bay.hits,pieces:Array.from(bay.pieces,([body,kind])=>[body.id,kind]),
    players:Array.from(members,p=>({id:p.id,x:p.x,z:p.z,ack:p.ack}))};
  if(bay.silkworks) Object.assign(state,{silkworks:true,fabric:bay.fabric});
  if(bay.skyline) Object.assign(state,{skyline:true,start:bay.start,regions:bay.regions.stats,
    pilots:Array.from(bay.pilots,([p,{body,score,boost,flash,lane,speed,last,done}])=>
      ({id:p.id,body:body.id,score,boost,flash,lane,speed,last,done}))});
  if(bay.undertow) Object.assign(state,{undertow:true,tide:bay.tide});
  if(bay.yard) Object.assign(state,{yard:true,machine:bay.machine});
  if(bay.course) Object.assign(state,{
    course:true,dug:bay.dug,elapsed:bay.elapsed,platform:bay.platform.id,flashes:bay.flashes,
    cells:bay.terrain.cells.map(({position,id})=>({position,id})),
    shots:Array.from(bay.shots,([shot,data])=>[shot.id,data.velocity]),
    runners:Array.from(bay.runners,([p,{hero,face,aim,dx,dz,done}])=>({
      id:p.id,body:hero.body.id,grounded:hero.grounded,support:hero.support?.id??null,face,aim,dx,dz,done}))
  });
  if(bay.ride) Object.assign(state,{ride:true,elapsed:bay.elapsed,
    cars:Array.from(bay.cars,([p,{body,wheels,speed,compression,radius,done}])=>
      ({id:p.id,body:body.id,wheels,speed,compression,radius,done}))});
  return state;
}

// Rebuild model references for the existing renderer, with no solver step.
// Use only frames from a trusted Lab host. No record contains a caller name.
export function labView({snapshot,meta},viewer) {
  const ids=new Map(snapshot.bodies.map(body=>[body.id,body]));
  const link=pair=>({...pair,a:ids.get(pair.a),b:ids.get(pair.b)});
  const world={...snapshot,joints:snapshot.joints.map(link),contacts:snapshot.contacts.map(link),
    triggers:snapshot.triggers.map(t=>({type:t.type,sensor:ids.get(t.sensor),other:ids.get(t.other)})),
    breaks:snapshot.breaks.map(({speed,...pair})=>({joint:link(pair),speed}))};
  const pieces=new Map(meta.pieces.map(([id,kind])=>[ids.get(id),kind]));
  const bay={world,dimensions:world.dimensions,gravity:world.gravity[1],pieces,hits:meta.hits};
  const seats=new Map(meta.players.map(p=>[p.id,{...p}]));
  const player=seats.get(viewer.id)??{x:0,z:0};
  Object.assign(player,{notice:'',inspect:viewer.inspect,inspectId:viewer.inspectId,
    inspectScope:viewer.inspectScope,replay:viewer.replay});
  if(meta.silkworks) Object.assign(bay,{silkworks:true,fabric:meta.fabric});
  if(meta.skyline) Object.assign(bay,{skyline:true,start:meta.start,regions:{stats:meta.regions},
    pilots:new Map(meta.pilots.map(p=>[seats.get(p.id),{...p,body:ids.get(p.body)}]))});
  if(meta.undertow) Object.assign(bay,{undertow:true,tide:meta.tide});
  if(meta.yard) Object.assign(bay,{yard:true,machine:meta.machine});
  if(meta.course) Object.assign(bay,{course:true,elapsed:meta.elapsed,dug:meta.dug,
    flashes:meta.flashes,platform:ids.get(meta.platform),terrain:{cells:meta.cells},
    shots:new Map(meta.shots.map(([id,velocity])=>[ids.get(id),{velocity}])),
    runners:new Map(meta.runners.map(r=>[seats.get(r.id),{...r,hero:{
      body:ids.get(r.body),grounded:r.grounded,support:ids.get(r.support)}}]))});
  if(meta.ride) Object.assign(bay,{ride:true,elapsed:meta.elapsed,
    cars:new Map(meta.cars.map(c=>[seats.get(c.id),{...c,body:ids.get(c.body)}]))});
  const replay=viewer.replay;
  const room={bay,players:seats.size,paused:replay?!replay.playing:meta.paused,
    replayLabel:replay?'REPLAY '+(replay.index+1)+'/'+replay.frames.length:''};
  return {room,player};
}

export function replayView(player) {
  const {frames,index}=player.replay;
  return labView(frames[index],player);
}
export function startReplay(player,frames) {
  // Start with the current bay. Each viewer owns a cursor and a fixed cut,
  // so an eviction on the server cannot displace the frame under inspection.
  const end=frames.at(-1).snapshot.worldId;
  let first=frames.length-1;
  while(first>0 && frames[first-1].snapshot.worldId===end &&
    frames[first-1].meta.players.some(p=>p.id===player.id)) first--;
  player.replay={frames:frames.slice(first),index:0,phase:0,playing:true};
}
export function scrub(replay,key) {
  const last=replay.frames.length-1;
  if(key==='p') {
    if(replay.index===last) replay.index=0;
    replay.playing=!replay.playing;
  } else if(['left','right','n'].includes(key)){
    replay.index=Math.max(0,Math.min(last,replay.index+(key==='n'?1:key==='left'?-5:5)));
    replay.playing=false;
  }
  replay.phase=0;
}
export function advanceReplay(replay) {
  if(!replay.playing) return;
  const {frames,index}=replay;
  if(index+1===frames.length) {replay.playing=false;return;}
  const ticks=frames[index+1].snapshot.tick-frames[index].snapshot.tick;
  if(++replay.phase>=ticks) {replay.index++;replay.phase=0;}
}

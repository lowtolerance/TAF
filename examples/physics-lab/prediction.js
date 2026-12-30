// Shared Skyline controls. The server applies the actual impulse and forces.
export const climbSpeed=y=>Math.max(7.5,Math.sqrt(Math.max(0,24*(7.5-y))));
export const liftForce=(y,vy)=>y>10?-(y-10)*24-Math.max(0,vy)*5:0;
export function steer(p,key,depth){
  if(key==='left'||key==='right') p.speed=key==='right'?22:9;
  if(depth && (key==='up'||key==='down'))
    p.lane=Math.max(10.25,Math.min(13.75,p.lane+(key==='up'?1:-1)*1.75));
  return key===' '||key==='s'||key==='enter';
}

// Overlay only the difference made by pending controls. Both trajectories
// start at the same trusted pose. Never extrapolate a score or a collision.
function simulate(p,commands,steps,now,hz){
  const position=[...p.body.position], velocity=[...p.body.velocity];
  const next={...p,body:{...p.body,position,velocity}};
  const depth=position.length===3;
  let index=0;
  for(let n=steps;n>0;n--){
    while(index<commands.length && (n===1 || commands[index].time<=now-(n-1)*1000/hz)){
      if(steer(next,commands[index++].key,depth)){
        velocity[1]=Math.max(velocity[1],climbSpeed(position[1]));
        next.boost=12;
      }
    }
    velocity[0]+=(next.speed-velocity[0])*9/hz;
    velocity[1]+=(liftForce(position[1],velocity[1])-12)/hz;
    if(depth) velocity[2]+=((next.lane-position[2])*28-velocity[2]*9)/hz;
    for(let axis=0;axis<position.length;axis++) position[axis]+=velocity[axis]/hz;
    if(next.boost) next.boost--;
  }
  return next;
}

export function createSkylinePrediction(){
  let pending=[],identity,latest=0,offset=[],lastTime=0;
  function submit(seq,key,time){
    if(!Number.isSafeInteger(seq)||seq<=latest||!Number.isFinite(time)||pending.length>=32) return false;
    pending.push({seq,key,time});
    latest=seq;
    return true;
  }
  // Apply only to a fresh labView. Preview mode leaves the predictor intact
  // so tests can compare the same rendered frame with one command omitted.
  function apply({room,player},now,omitLast=false,confirmed=false){
    const {bay}=room,p=bay.pilots?.get(player);
    const id=p && [bay.world.worldId,player.id,p.body.id].join('/');
    if(!p || p.done || room.paused || room.replayLabel || (identity && identity!==id)){
      if(!omitLast){pending=[];offset=[];identity=id;latest=player.ack??0;}
      return;
    }
    const hz=bay.world.tickRate;
    const commands=pending.filter(c=>c.seq>player.ack && now-c.time<=500);
    if(omitLast) commands.pop();
    else {identity=id;pending=commands;latest=Math.max(latest,player.ack);}
    const steps=commands.length?Math.max(1,Math.min(15,Math.ceil((now-commands[0].time)*hz/1000))):0;
    if(!steps && confirmed){
      // The new authoritative pose already includes the impulse. Applying
      // the old offset here would count some of that displacement twice.
      if(!omitLast) offset=[];
      return;
    }
    if(!steps && !offset.length) return;
    const next=simulate(p,commands,steps,now,hz),base=simulate(p,[],steps,now,hz);
    const pose=next.body.position;
    const weight=1-Math.exp(-Math.max(0,now-lastTime)/45);
    const correction=pose.map((value,k)=>{
      const target=Math.max(-1.25,Math.min(1.25,value-base.body.position[k]));
      const delta=target+((offset[k]??target)-target)*(1-weight);
      next.body.velocity[k]+=p.body.velocity[k]-base.body.velocity[k];
      return Math.abs(delta)<.001?0:delta;
    });
    if(!omitLast){lastTime=now;offset=correction.some(Boolean)?correction:[];}
    for(let k=0;k<pose.length;k++) pose[k]=p.body.position[k]+correction[k];
    if(!commands.some(c=>[' ','enter','s'].includes(c.key))) next.boost=p.boost;
    bay.pilots.set(player,next);
  }
  return {submit,apply,get pending(){return pending.length;},get settled(){return !pending.length && !offset.length;}};
}

// Capture only after the authoritative physics step. Never advance the shared
// delta baseline or publish provisional contacts, terrain or score here.
export function confirmedFlight(bay,player,worldId){
  const {body,speed,lane,boost}=bay.pilots.get(player);
  return {worldId,tick:bay.world.tick,id:player.id,ack:player.ack,body:body.id,
    position:body.position,velocity:body.velocity,speed,lane,boost};
}

// Merge into a disposable live view only. While buffered frames catch up,
// keep their older local poses from undoing an already confirmed command.
export function applyConfirmedFlight({room,player},flight){
  const {bay}=room,p=bay.pilots?.get(player);
  if(!flight || !p || p.done || room.paused || room.replayLabel ||
     flight.worldId!==bay.world.worldId || flight.id!==player.id || flight.body!==p.body.id ||
     flight.tick<=bay.world.tick || flight.ack<=player.ack) return false;
  const {position,velocity,speed,lane,boost}=flight;
  bay.pilots.set(player,{...p,speed,lane,boost,body:{...p.body,position,velocity}});
  player.ack=flight.ack;
  return true;
}

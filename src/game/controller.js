import {createPlatformer} from '../platformer/index.js';

const none=Object.freeze([]);
function check(ok,field) {
  if (!ok) throw RangeError('Invalid character '+field);
}
function flag(value,name) {
  if (typeof value!=='boolean') throw TypeError('Expected boolean '+name);
  return value;
}
function duration(value,max=Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value>=0 && value<=max;
}

// The gameplay clock owns transitions. Paint may sample a pose repeatedly or
// skip it entirely, without consuming an input edge or an animation tick.
function pose(previous,motion,landTicks) {
  const motionTicks=previous?.motion===motion ? previous.motionTicks+1 : 1;
  return {motion,motionTicks,landTicks};
}

export function createTileController({sprintSpeed,landTicks=3,...options}) {
  check(duration(landTicks),'landing duration');
  const walk=createPlatformer(options);
  const speed=sprintSpeed ?? Math.min(walk.tuning.speed*1.5,256*walk.tileSize);
  check(Number.isFinite(speed) && speed>=walk.tuning.speed,'sprint speed');
  // Two speed profiles share the same sweep, contacts, ability flags, edge
  // latches and timers. Only a change of profile requires a state transfer.
  const run=createPlatformer({...options,tuning:{...options.tuning,speed}});
  let active=walk, state, events=none;

  function describe(s,sprint,land,dashing,direction,previous) {
    const sliding=s.wall && s.wall===direction && s.abilities.wallKick && s.vy>0 && s.vy<=walk.tuning.wallSpeed;
    const motion=dashing ? 'dash' :
      !s.grounded ? s.vy<0 ? 'jump' : sliding ? 'slide' : 'fall' :
      land ? 'land' : !s.vx ? 'idle' : sprint ? 'run' : 'walk';
    return Object.freeze({...s,sprint,...pose(previous,motion,land)});
  }

  function reset() {
    const s=walk.reset();
    active=walk;
    events=none;
    return state=describe(s,false,0,false);
  }

  function step({sprint=false,...input}={}) {
    const motor=flag(sprint,'sprint') ? run : walk;
    if (active!==motor) {
      const speed=motor.tuning.speed;
      const vx=state.dashTicks || state.kickTicks ? state.vx :
        Math.max(-speed,Math.min(speed,state.vx));
      motor.restore({...state,vx});
    }
    const s=motor.step(input);
    active=motor;
    events=motor.events;
    const dashing=(!!state.dashTicks || events.includes('dash')) && !events.includes('drop');
    const land=!s.grounded || dashing ? 0 : events.includes('land') ? landTicks :
      Math.max(0,state.landTicks-1);
    const direction=Number(!!input.right)-Number(!!input.left);
    return state=describe(s,sprint,land,dashing,direction,state);
  }

  function setAbilities(changes) {
    const s=active.setAbilities(changes);
    const dashing=state.motion==='dash' && s.abilities.dash;
    const updated=describe(s,state.sprint,state.landTicks,dashing,state.motion==='slide' ? s.wall : 0);
    events=none;
    return state=updated.motion===state.motion ?
      Object.freeze({...updated,motionTicks:state.motionTicks}) : updated;
  }

  function restore(save) {
    const {sprint,motion,motionTicks,landTicks:land}=save;
    const motor=flag(sprint,'sprint') ? run : walk;
    check(duration(land,landTicks) && (!land || save.grounded),'landing timer');
    check(duration(motionTicks,save.tick+1) && motionTicks>0,'motion timer');
    // The last dash frame outlives the solver's remaining dash counter.
    const dashing=!!save.dashTicks || (motion==='dash' && save.abilities?.dash && save.tick>0);
    check(!(dashing && land) && describe(save,sprint,land,dashing,motion==='slide' ? save.wall : 0).motion===motion,'motion');
    const s=motor.restore(save);
    active=motor;
    events=none;
    return state=Object.freeze({...s,sprint,motion,motionTicks,landTicks:land});
  }

  reset();
  return Object.freeze({
    width:walk.width,height:walk.height,tileSize:walk.tileSize,
    get state() { return state; }, get events() { return events; },
    step,reset,setAbilities,snapshot:()=>state,restore,
  });
}

function axis(n) {
  check(Number.isFinite(n) && Math.abs(n)<=1,'input axis');
  return n;
}

function drive(root,dimensions,tickRate,speed,x,z,previous,rate) {
  if (root!==undefined) {
    const {x:dx,y:dy=0,z:dz=0}=root;
    check([dx,dy,dz].every(n=>Number.isFinite(n) && Math.abs(n)<=1e6),'root motion');
    // Y belongs to grounded movement, gravity and jumps. In 2D ignore Z.
    const vx=dx*tickRate, vz=dimensions===3 ? dz*tickRate : 0;
    const limit=Math.max(1,Math.hypot(vx,vz)/speed);
    return {driveX:vx/limit,driveZ:vz/limit};
  }
  const strength=speed/Math.max(1,Math.hypot(x,z));
  const dx=x*strength-previous.driveX, dz=z*strength-previous.driveZ;
  const f=Math.min(1,rate/tickRate/(Math.hypot(dx,dz)||1));
  return {driveX:previous.driveX+dx*f,driveZ:previous.driveZ+dz*f};
}

// Physics remains an optional peer. Queue all characters before the world's
// single fixed step, then sync all of them from resolved body poses.
export function createPhysicsController(world,{speed=4,sprintSpeed=speed*1.5,
  acceleration=30,friction=36,bufferTicks=5,landTicks=3,...options}) {
  const {dimensions:d,tickRate}=world;
  check((d===2 || d===3) && duration(tickRate,240) && tickRate>0 &&
    typeof world.character==='function','physics world');
  for (const [key,n] of Object.entries({speed,sprintSpeed,acceleration,friction}))
    check(Number.isFinite(n) && n>0 && n<=1e6,key);
  check(sprintSpeed>=speed,'sprint speed');
  check(duration(bufferTicks) && duration(landTicks),'timing');
  const actor=world.character({...options,speed:sprintSpeed});
  const body=actor.body;
  let pending, disposed=false, fresh=true, events=none;
  const [x,y,z=0]=body.position;
  let state=Object.freeze({tick:world.tick,x,y,z,vx:0,vy:0,vz:0,driveX:0,driveZ:0,
    facing:1,grounded:false,sprint:false,jumpHeld:false,buffer:0,...pose(null,'fall',0)});

  function queue({x=0,z=0,jump=false,sprint=false,root}={}) {
    if (disposed || pending || world.tick!==state.tick)
      throw Error('Queue one move per live character before stepping');
    axis(x);
    axis(z);
    check(d===3 || z===0,'2D depth input');
    flag(sprint,'sprint');
    flag(jump,'jump');
    const pressed=jump && !state.jumpHeld;
    const buffer=pressed ? bufferTicks : Math.max(0,state.buffer-1);
    const {driveX,driveZ}=drive(root,d,tickRate,root || sprint ? sprintSpeed : speed,
      x,z,state,x || z ? acceleration : friction);
    const request=pressed || state.buffer>0;
    actor.move(d===2 ? [driveX/sprintSpeed,0] : [driveX/sprintSpeed,0,driveZ/sprintSpeed],request);
    pending={driveX,driveZ,sprint,jumpHeld:jump,buffer};
  }

  function sync() {
    if (disposed || !pending || world.tick!==state.tick+1)
      throw Error('Sync a queued character after exactly one world step');
    const {driveX,driveZ,sprint,jumpHeld,buffer}=pending;
    const [x,y,z=0]=body.position, [vx,vy,vz=0]=body.velocity;
    const grounded=actor.grounded;
    const launched=actor.jumped && !grounded && vy>0;
    const landed=!fresh && !state.grounded && grounded;
    const land=!grounded ? 0 : landed ? landTicks : Math.max(0,state.landTicks-1);
    // Ignore tiny lateral corrections and the platform's own velocity.
    const support=actor.support, carrier=support?.type==='kinematic' ? support.velocity : null;
    const moving=(driveX || driveZ) && Math.hypot(vx-(carrier?.[0]??0),vz-(carrier?.[2]??0))>.01;
    const motion=!grounded ? vy>0 ? 'jump' : 'fall' :
      land ? 'land' : !moving ? 'idle' : sprint ? 'run' : 'walk';
    events=launched ? Object.freeze(['jump']) : landed ? Object.freeze(['land']) : none;
    pending=undefined;
    fresh=false;
    return state=Object.freeze({tick:world.tick,x,y,z,vx,vy,vz,driveX,driveZ,
      facing:Math.sign(driveX)||state.facing,grounded,sprint,jumpHeld,buffer:launched?0:buffer,
      ...pose(state,motion,land)});
  }

  function free() {
    if (disposed) return;
    world.removeBody(body);
    disposed=true;
  }

  return Object.freeze({
    body,queue,sync,free,
    get state() { return state; }, get events() { return events; },
  });
}

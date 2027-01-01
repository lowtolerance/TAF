import {createSilkworks} from './silkworks.js';
import {createSkyline} from './skyline.js';
import {createUndertow} from './undertow.js';
import {createYard} from './yard.js';
import {createRally} from './ride.js';
import {inspectInput,selectedBody} from './inspector.js';
import {labState,replayView,startReplay,advanceReplay,scrub} from './replay.js';
import {createPhysicsStream} from '@lowtolerance/taf/physics';
import {createCourse} from './breach.js';
import {createPhysicsWorld,createPhysicsFactory} from '@lowtolerance/taf/physics';

const fields = [-12, -2, 0, 5];
const limit = (n, a, b) => Math.max(a, Math.min(n, b));

// A bay owns the simulation. Its renderer and each caller's drop point are independent.
function makeBay(world, dimensions) {
  const vec = (x,y,z=0) => dimensions === 2 ? [x,y] : [x,y,z];
  const pieces = new Map();
  let field, hits, weight, color;
  function add(kind, position, size, options={}) {
    const body = typeof size === 'number'
      ? world.ball({position,radius:size,...options})
      : world.box({position,size,...options});
    pieces.set(body,kind);
    return body;
  }
  function cargo(x,y,z=0) {
    return add(['gold','ice','rose'][color++%3],vec(x,y,z),vec(1.55,1.55,1.55),
      {mass:1.3,friction:.74,restitution:.08});
  }
  function reset() {
    for (const body of world.bodies) world.removeBody(body);
    pieces.clear();
    field=hits=color=0;
    world.setGravity(vec(0,fields[field]));
    const fixed={type:'fixed',friction:.7,restitution:.15};
    const wall=(x,y,z,w,h,d)=>world.box({...fixed,position:vec(x,y,z),size:vec(w,h,d)});
    wall(0,-.5,0,26,1,8);
    wall(0,12.5,0,26,1,8);
    for(const side of [-1,1]){
      wall(side*12.5,6,0,1,12,8);
      if(dimensions===3) wall(0,6,side*3.5,24,12,1);
    }
    const pin=(x,y)=>add('pin',vec(x,y),.32,fixed);
    // The suspended mass starts at the left limit of its swing.
    const hook=pin(-7,11);
    weight=add('weight',vec(-11,11-Math.sqrt(7.8**2-16)),.95,{mass:6,restitution:.5});
    world.rope(hook,weight,{length:7.8});
    for(let j=0;j<3;j++) for(let i=0;i<2;i++) cargo(-5.4+i*1.57,.8+j*1.56);
    const pivot=pin(.8,2.45);
    const bar=add('beam',vec(.8,2.45),vec(6.5,.42,2.8),{mass:3,friction:.8});
    world.hinge(pivot,bar);
    add('lime',vec(-1.3,8),.88,{mass:2,restitution:.76});
    const eye=pin(7.6,11);
    const bob=add('spring',vec(7.6,5),1,{mass:2.5,restitution:.45});
    world.spring(eye,bob,{length:2.9,stiffness:37,damping:1.2});
    bob.applyImpulse(vec(-7,0,3));
    for(let i=0;i<3;i++) cargo(6+i*1.6,.8);
  }
  reset();
  function step() {
    world.step();
    for(const event of world.contacts) if(event.type==='start') hits++;
  }
  function act(key,{x,z}) {
    if(key==='r') reset();
    if(key==='g') {
      field=(field+1)%fields.length;
      world.setGravity(vec(0,fields[field]));
    }
    if(key==='k') weight.applyImpulse(vec(34,7,4));
    if(key===' ') {
      for(const body of pieces.keys()) {
        if(body.type!=='dynamic') continue;
        const [bx,y,bz=0]=body.position;
        const dx=bx-x, dz=bz-z;
        const strength=72/(4+Math.hypot(dx,y,dz)**2);
        body.applyImpulse(vec(dx*strength,(y+3)*strength,dz*strength));
      }
    }
    if(key==='c'||key==='b') {
      // Never inject a second collider inside a previous drop on a key repeat.
      if(pieces.size>=48) return 'Full bay. R resets.';
      for(const body of pieces.keys()) {
        const [bx,by,bz=0]=body.position;
        const radius=body.radius ?? Math.hypot(...body.size)/2;
        if(Math.hypot(bx-x,by-10.5,bz-z)<radius+1.35) return 'Drop blocked. Move the chute.';
      }
      if(key==='c') cargo(x,10.5,z);
      else add('lime',vec(x,10.5,z),.75,{mass:1,restitution:.92});
    }
    return '';
  }
  return {dimensions,world,pieces,step,act,get hits(){return hits;},get gravity(){return fields[field];}};
}

// Share one room explicitly between runApp calls, or let the standalone app
// own it. Exactly one attached TAF clock ticks the active bay at a time.
export async function createLab({undertow}={}) {
  const worlds=[], members=new Set(), stream=createPhysicsStream();
  let bays,factories,clock;
  try {
    for(const dimensions of [2,3,2,3,2,3,2,3]) worlds.push(await createPhysicsWorld({dimensions,tickRate:60}));
    bays=worlds.slice(0,2).map((world,i)=>makeBay(world,2+i));
    factories=await Promise.all([2,3].map(dimensions=>createPhysicsFactory({dimensions})));
    if(undertow!==undefined) {
      if(![2,3].includes(undertow?.dimensions)) throw TypeError('Invalid Undertow save');
      const i=undertow.dimensions-2;
      bays[8+i]=createUndertow(factories[i],i+2,undertow);
    }
  } catch(error) {
    for(const world of worlds) world.free();
    throw error;
  }
  let current=undertow?8+undertow.dimensions-2:0,paused=!!undertow,closed=false,dirty=true,seat=0;
  function capture() {
    if(closed) throw Error('Physics Lab is closed');
    if(!dirty) return;
    const bay=bays[current];
    stream.push(bay.world.snapshot(),labState(bay,members,paused || !!bay.ended));
    dirty=false;
  }
  function step() {
    const bay=bays[current];
    if(bay.ended) return;
    bay.step();
    dirty=true;
    // Sample at 20 Hz, plus requests between samples and paused steps.
    if(paused || bay.world.tick%3===0) capture();
  }
  function switchBay(index) {
    current=index;
    const create=current>=6?createYard:current>=4?createRally:createCourse;
    bays[current]??=current>=12?createSilkworks(factories[current&1]()):
      current>=10?createSkyline(factories[current&1](),members):current>=8?createUndertow(factories[current&1],2+(current&1)):
      create(worlds[current],members);
    const bay=bays[current];
    if(bay.skyline) bay.act(null);
    for(const member of members) {
      member.notice='';
      if(bay.course || bay.ride) bay.act(null,member);
    }
  }
  function join() {
    if(closed) throw Error('Physics Lab is closed');
    let ack=0;
    const player={
      id:++seat,x:2,z:0,notice:'',replay:null,get ack(){return ack;},
      update(){
        if(!members.has(player)) return;
        if(player.replay) advanceReplay(player.replay);
        if(!paused && clock===player) step();
      },
      // Bind this endpoint to one caller. Never look up a player from a
      // packet-supplied id. Reject gaps so a retransmission cannot double fire.
      submit(sequence,key) {
        if(!members.has(player) || !Number.isSafeInteger(sequence) || sequence!==ack+1) return false;
        const allowed=bays[current].silkworks?['left','right','c','s','enter',' ']:
          bays[current].skyline?['left','right','up','down','s','enter',' ']:
          bays[current].undertow?['left','right','up','down','s','enter',' ','f','b','c','g','w']:
          bays[current].yard?['left','right','up','down','s','enter',' ','b','c','g']:
          ['left','right','up','down','w','s','f','enter',' ','k','b','c'];
        if(!allowed.includes(key)) return false;
        if(player.replay) return false;
        player.input(key);
        if((bays[current].undertow || bays[current].skyline) && player.notice) return false;
        ack=sequence;
        return true;
      },
      input(key){
        if(!members.has(player)) return;
        player.notice='';
        if(key==='v') {
          if(player.replay) player.replay=null;
          else {capture();startReplay(player,stream.frames());}
          return;
        }
        if(player.replay){
          if(!inspectInput(key,replayView(player).room.bay,player)) scrub(player.replay,key);
          return;
        }
        if(bays[current].skyline && player.inspect && key==='j' && !bays[current].pilots.has(player)) {
          player.notice='Spectating';
          return;
        }
        if(bays[current].undertow && player.inspect && key==='j') {
          const body=selectedBody(bays[current],player);
          player.notice=body?.type==='dynamic'?bays[current].act('push:'+body.id,player):'Select a dynamic body';
          dirty=true;
          return;
        }
        if(inspectInput(key,bays[current],player)) {
          if(key==='j') dirty=true;
          return;
        }
        dirty=true;
        if(key==='d') switchBay(current^1);
        else if(key==='m') switchBay((current&1)+(bays[current].course?0:2));
        else if(key==='z') switchBay((current&1)+(bays[current].silkworks?0:12));
        else if(key==='x') switchBay((current&1)+(bays[current].skyline?0:10));
        else if(key==='u') switchBay((current&1)+(bays[current].undertow?0:8));
        else if(key==='y') switchBay((current&1)+(bays[current].yard?0:6));
        else if(key==='a') switchBay((current&1)+(bays[current].ride?0:4));
        else if(key==='p' && !bays[current].ended) paused=!paused;
        else if(key==='n' && paused) step();
        else if(bays[current].silkworks || bays[current].skyline || bays[current].undertow || bays[current].yard || bays[current].course || bays[current].ride) player.notice=bays[current].act(key,player);
        else if(key==='left'||key==='right') player.x=limit(player.x+(key==='left'?-1:1),-11,11);
        else if(key==='w'||key==='s') player.z=limit(player.z+(key==='s'?-1:1),-2,2);
        else player.notice=bays[current].act(key,player);
        if(['a','z','u','x','y','m','d','r','l','k'].includes(key) || (bays[current].skyline && key==='g')) capture();
      },
      leave(){
        if(!members.delete(player)) return;
        if(clock===player) clock=members.values().next().value;
        player.replay=null;
        for(const bay of bays) bay?.leave?.(player);
        dirty=true;
      },
    };
    members.add(player);
    clock??=player;
    if(bays[current].course || bays[current].ride || bays[current].skyline) bays[current].act(null,player);
    dirty=true;
    capture();
    return player;
  }
  return {join,get players(){return members.size;},get bay(){return bays[current];},get paused(){return paused || !!bays[current].ended;},
    saveUndertow(dimensions=bays[current].dimensions){
      if(closed) throw Error('Physics Lab is closed');
      if(![2,3].includes(dimensions)) throw TypeError('Expected 2D or 3D');
      return bays[8+dimensions-2]?.save()??null;
    },
    packet(sequence){capture();return stream.packet(sequence);},
    free(){
      if(members.size) throw Error('Physics Lab is in use');
      if(closed) return;
      closed=true;
      for(const bay of bays) bay?.free?.();
      for(const world of worlds) world.free();
    }};
}

import { canOccupy, direction, EYE, raycast, step as move } from './motion.js';

const LIMIT = 16;
const distance2 = (a,b) => (a.x-b.x)**2 + (a.y-b.y)**2 + (a.z-b.z)**2;
const onShelf = (p,s) => (p.x-s.x)**2 + (p.z-s.z)**2 <= 25;

// The same point is used for the marker, incoming attacks and outgoing aim.
// A wall between the two actors must block combat in both directions.
function visible(world,p,a) {
  const eye = p.y+EYE;
  return !raycast(world,p.x,eye,p.z,a.x-p.x,a.y+0.8-eye,a.z-p.z,1);
}

// Run this once per room tick. Population, movement and cooldowns are independent
// of draw rate, local clocks and the number of viewports watching a player.
export function createWildlife(world,seed=1701) {
  if(!Number.isSafeInteger(seed)) throw new TypeError('Expected an integer wildlife seed');
  let state = seed ^ Math.imul(Math.trunc(seed/4294967296),0x297a2d39);
  function random() {
    state = (Math.imul(state,1664525)+1013904223) >>> 0;
    return state/4294967296;
  }
  const animals = [], resting = [];
  const bitten = new WeakMap(), swung = new WeakMap();
  let time = 0, survey = 0, night = false;

  function hatch(kind,point) {
    animals.push({...point,kind,hp:kind==='Mote' ? 1 : 2,
      yaw:random()*2*Math.PI,pitch:0,vy:0,grounded:true,
      turn:time+3,ready:time+1,side:random()<.5 ? -1 : 1});
  }

  // Reserve a sighting to the left of the first crystal, clear of the build face.
  const first = {x:world.spawn.x-2,y:world.spawn.y,z:world.spawn.z+3};
  if(canOccupy(world,first) && world.get(Math.floor(first.x),first.y-1,Math.floor(first.z)))
    hatch('Mote',first);

  function populate(kind,p,players) {
    if(animals.length>=LIMIT || animals.some(a=>a.kind===kind && distance2(a,p)<144) ||
        resting.some(a=>a.kind===kind && distance2(a,p)<144)) return;
    // Look for support near the caller's feet, not just the column's top.
    // Short, bounded searches also work on ledges and in multi-level caverns.
    const start = random()*2*Math.PI;
    for(let i=0;i<12;i++) {
      const angle = start+i*2.4, radius = 5+random()*3;
      const x = Math.floor(p.x+Math.sin(angle)*radius);
      const z = Math.floor(p.z+Math.cos(angle)*radius);
      for(const offset of [0,-1,1,-2,2]) {
        const y = Math.floor(p.y)+offset;
        const point = {x:x+.5,y,z:z+.5};
        if(!world.get(x,y-1,z) || !canOccupy(world,point) ||
            (kind==='Briar' && onShelf(point,world.spawn)) ||
            players.some(other=>distance2(point,other)<16) ||
            animals.some(a=>distance2(point,a)<2) || !visible(world,p,point)) continue;
        hatch(kind,point);
        return;
      }
    }
  }

  function step(players,sky,dt=.2) {
    const victims = [];
    if(!Number.isFinite(dt) || dt<=0 || !players.length) return victims;
    dt = Math.min(.25,dt);
    time += dt;
    // Avoid an extra cooldown tick from repeated 0.2-second additions.
    const now = time+1e-9;
    const dark = sky.phase==='Night';
    for(let i=animals.length-1;i>=0;i--) {
      const a = animals[i];
      if((!dark && a.kind==='Briar') || !players.some(p=>distance2(p,a)<=24**2) ||
          !canOccupy(world,a)) animals.splice(i,1);
    }
    if(now>=survey || night!==dark) {
      survey = time+1;
      night = dark;
      for(let i=resting.length-1;i>=0;i--) if(now>=resting[i].until) resting.splice(i,1);
      for(const p of players) {
        if(dark) populate('Briar',p,players);
        populate('Mote',p,players);
      }
    }

    for(const a of animals) {
      const hostile = a.kind==='Briar';
      let target, nearest = Infinity;
      for(const p of players) {
        if(hostile && onShelf(p,world.spawn)) continue;
        const d = distance2(a,p);
        if(d<nearest) { nearest=d; target=p; }
      }
      let forward = 0;
      if(hostile && nearest<=1.8**2 && visible(world,target,a)) {
        if(now>=a.ready && now>=(bitten.get(target)??0)) {
          victims.push(target);
          bitten.set(target,time+2);
          a.ready = time+2;
        }
      } else if((hostile && nearest<14**2) || (!hostile && nearest<2.5**2)) {
        a.yaw = Math.atan2(target.x-a.x,target.z-a.z)+(hostile ? 0 : Math.PI);
        forward = hostile ? .52 : .7;
      } else if(!hostile) {
        if(time>=a.turn) {
          a.yaw = random()*2*Math.PI;
          a.turn = time+3+random()*2;
        }
        if(a.turn-time<1) forward=.2;
      }
      // Use the player collision solver, including gravity on mined floors.
      // Jump up one step or skirt a taller wall along a consistent side.
      let jump = false;
      if(forward && a.grounded) {
        const ahead = {x:a.x+.65*Math.sin(a.yaw),y:a.y,z:a.z+.65*Math.cos(a.yaw)};
        if(!canOccupy(world,ahead)) {
          if(canOccupy(world,{...ahead,y:a.y+1})) jump=true;
          else a.yaw += a.side*Math.PI/2;
        }
      }
      if(forward || !a.grounded || canOccupy(world,{...a,y:a.y-.001}))
        move(world,a,{forward,jump},dt);
    }
    return victims;
  }

  function focus(p) {
    const d = direction(p);
    let closest = Infinity, found = null;
    for(const a of animals) {
      const x=a.x-p.x, y=a.y+.8-p.y-EYE, z=a.z-p.z;
      const along = x*d.x+y*d.y+z*d.z, range2 = x*x+y*y+z*z;
      if(along<=0 || along>=closest || range2>16 || range2-along*along>.55**2 ||
          !visible(world,p,a)) continue;
      closest=along;
      found=a;
    }
    return found;
  }

  function strike(p,beforeHit) {
    if(time+1e-9<(swung.get(p)??0)) return null;
    const a = focus(p);
    if(!a) return null;
    // Let the room commit loot before spending HP or a swing. A failed
    // transaction leaves both the creature and the caller free to retry.
    const result = Object.freeze({kind:a.kind,killed:a.hp===1});
    beforeHit?.(result);
    swung.set(p,time+.4);
    if(--a.hp===0) {
      animals.splice(animals.indexOf(a),1);
      if(resting.length>=LIMIT) resting.shift();
      resting.push({...a,until:time+12});
    }
    return result;
  }

  return {animals,step,focus,strike};
}

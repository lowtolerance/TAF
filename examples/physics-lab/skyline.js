import {createPhysicsRegions} from '@lowtolerance/taf/physics';

// Metres. Each block contains one roof and one scoring volume. The player
// can visit the final district directly without constructing the intervening city.
export const block=24, district=6000, finish=4*district;
const seats=16;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));

export function createSkyline(world,members) {
  const {dimensions}=world, depth=dimensions===3;
  const v=(x,y,z=0)=>depth?[x,y,z]:[x,y];
  const pilots=new Map(), pieces=new Map(), byBody=new Map(), focus=[];
  let start=0,hits=0,regions;
  function generate(i,z) {
    if(z!==0 || i<0 || i>=finish/block) return [];
    const x=i*block, seed=Math.imul(i^0xbadc0de,0x45d9f3b)>>>0;
    const height=i===0?3:2+(seed>>>10)%5;
    const lane=i===0?12:12+((seed>>>5)%3-1)*1.75;
    return [
      {position:v(x+12,-1,12),size:v(block,2,24),friction:0},
      {position:v(x+14,height/2,12),size:v(8,height,12),friction:0},
      {position:v(x+14,height+3,lane),size:v(.5,3,3),sensor:true},
    ];
  }
  function stream(force=false) {
    // Most ticks cross no chunk boundary. Read each final pose once, then
    // skip union construction unless a pilot changed chunks or membership.
    let changed=force, i=0;
    for(const p of pilots.values()) {
      const position=p.body.position;
      const x=Math.floor(position[0]/block), z=depth?Math.floor(position[2]/block):0;
      if(x!==p.chunkX || z!==p.chunkZ) changed=true;
      p.chunkX=x;
      p.chunkZ=z;
      if(position[0]>=finish) p.done=true;
      focus[i++]=position;
    }
    focus.length=i;
    if(!changed || !regions.update(focus)) return;
    pieces.clear();
    for(const {bodies} of regions.regions) {
      if(!bodies.length) continue;
      pieces.set(bodies[0],'street');
      pieces.set(bodies[1],'roof');
      pieces.set(bodies[2],'ring');
    }
    for(const pilot of pilots.values()) pieces.set(pilot.body,'glider');
  }
  function fill() {
    if(pilots.size===seats) return;
    for(const member of members) {
      if(pilots.has(member)) continue;
      // Ghost racing. Gliders share the same rooftops, never push one
      // another and can join a busy district without finding an empty pad.
      const n=pilots.size;
      const body=world.ball({radius:.54,position:v(start+2-n%4*1.6,8.5+(n%3)*.65,12),
        velocity:v(15,0),layer:2,mask:1,ccd:true,friction:0,restitution:.1});
      pilots.set(member,{body,score:0,speed:15,lane:12,boost:0,flash:0,last:-1,done:false});
      byBody.set(body,pilots.get(member));
      pieces.set(body,'glider');
      if(pilots.size===seats) break;
    }
  }
  function leave(player) {
    const pilot=pilots.get(player);
    if(!pilot) return;
    pilots.delete(player);
    byBody.delete(pilot.body);
    pieces.delete(pilot.body);
    world.removeBody(pilot.body);
    fill();
    stream(true);
  }
  function reset(at) {
    regions?.free();
    for(const pilot of pilots.values()) world.removeBody(pilot.body);
    pilots.clear();
    byBody.clear();
    pieces.clear();
    start=at;
    hits=0;
    regions=createPhysicsRegions(world,{size:block,radius:1,maxRegions:seats*(depth?9:3),generate});
    fill();
    stream();
  }
  world.setGravity(v(0,-12));
  reset(0);
  function act(key,player) {
    if(!key) {fill();stream();return '';}
    const pilot=pilots.get(player);
    if(!pilot) return 'Spectating';
    if(key==='r') {reset(0);return '';}
    if(key==='g') {
      // A trailing spawn can be a few metres before its district entrance.
      const x=clamp(pilot.body.position[0],start,finish-1);
      reset(((Math.floor(x/district)+1)*district)%finish);
      return '';
    }
    if(pilot.done) return 'Finish. R restarts';
    if(key==='left'||key==='right') pilot.speed=key==='right'?22:9;
    if(depth && (key==='up'||key==='down')) pilot.lane=clamp(pilot.lane+(key==='up'?1:-1)*1.75,10.25,13.75);
    if([' ','s','enter'].includes(key)) {
      const {body}=pilot;
      const [,vy]=body.velocity;
      // A street-level launch clears even the tallest roof in one tap.
      const climb=Math.max(7.5,Math.sqrt(Math.max(0,24*(7.5-body.position[1]))));
      body.applyImpulse(v(0,Math.max(0,climb-vy)*body.mass));
      pilot.boost=12;
    }
    return '';
  }
  function step() {
    for(const p of pilots.values()) {
      const {body}=p,[,y,z=0]=body.position,[vx,vy,vz=0]=body.velocity;
      // Thrust servos change velocity via forces. Vertical motion, roof
      // collisions and trigger entry remain entirely in the solver.
      const lift=p.done?12+(7-y)*12-vy*7:y>10?-(y-10)*24-Math.max(0,vy)*5:0;
      body.applyForce(v(((p.done?0:p.speed)-vx)*9,lift,(p.lane-z)*28-vz*9));
      if(p.flash) p.flash--;
      if(p.boost) p.boost--;
    }
    world.step();
    for(const {type,sensor,other} of world.triggers) {
      const p=byBody.get(other);
      if(type!=='enter'||!p||pieces.get(sensor)!=='ring') continue;
      const index=Math.floor(sensor.position[0]/block);
      if(index<=p.last) continue;
      p.last=index;
      p.score++;
      p.flash=18;
      hits++;
    }
    stream();
  }
  return {skyline:true,dimensions,world,pieces,pilots,act,step,leave,
    get hits(){return hits;},get regions(){return regions;},get start(){return start;},
    free(){regions.free();world.free();}};
}

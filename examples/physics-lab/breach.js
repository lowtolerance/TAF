// A second instrument in the Lab. The host supplies a fixed clock and a set of
// participants. Input is discrete so even byte terminals can walk and aim.
import {createVoxelTerrain} from '@lowtolerance/taf/physics';
import {BLOCK,createWorld} from '@lowtolerance/taf/voxel/world';

export function createCourse(world, members) {
  const {dimensions}=world;
  const depth=dimensions===3;
  const v=(x,y,z=0)=>depth?[x,y,z]:[x,y];
  const pieces=new Map(), runners=new Map(), shots=new Map(), debris=new Map();
  const flashes=[];
  let terrain,platform,source,elapsed,hits,dug;
  function box(kind,position,size,options={}) {
    const body=world.box({type:'fixed',position,size,...options});
    if(kind) pieces.set(body,kind);
    return body;
  }
  function enter(player){
    // If all pads are busy the next tick will retry. No caller spawns inside another.
    for(const z of (depth?[0,1.5,-1.5]:[0])) {
      for(const x of [-10.9,-9.6]){
        const occupied=[...runners.values()].some(({hero})=>{
          const [px,py,pz=0]=hero.body.position;
          return Math.abs(x-px)<.9 && py<2.9 && Math.abs(z-pz)<.9;
        });
        if(occupied) continue;
        const hero=world.character({position:v(x,.96,z),size:v(.8,1.8,.8),
          speed:5,jumpSpeed:7,stepHeight:.48});
        runners.set(player,{hero,face:1,aim:0,dx:0,dz:0,jump:false,fire:false,cooldown:0,done:false});
        return;
      }
    }
  }
  function leave(player){
    const runner=runners.get(player);
    if(!runner) return;
    world.removeBody(runner.hero.body);
    runners.delete(player);
  }
  function reset(){
    terrain?.free();
    for(const body of world.bodies) world.removeBody(body);
    for(const map of [pieces,runners,shots,debris]) map.clear();
    flashes.length=elapsed=hits=dug=0;
    world.setGravity(v(0,-14));
    box(null,v(0,-.5),v(26,1,8));
    box(null,v(0,12.5),v(26,1,8));
    for(const side of [-1,1]){
      box(null,v(side*12.5,6),v(1,12,8));
      if(depth) box(null,v(0,6,side*3.5),v(24,12,1));
    }
    for(let i=0;i<3;i++) box('step',v(-8.3+i,.2*(i+1)),v(1,.4*(i+1),5.98));
    const angle=Math.atan2(1.35,3);
    // Place the top face exactly between the last tread and the landing.
    box('ramp',v(-4.3+.14*Math.sin(angle),1.875-.14*Math.cos(angle)),
      v(Math.hypot(1.35,3),.28,5.98),{rotation:depth?[0,0,Math.sin(angle/2),Math.cos(angle/2)]:angle});
    box('landing',v(-2.2,1.275),v(1.2,2.55,5.98));
    platform=box('ferry',v(-.14,2.27),v(2.8,.4,5.7),{type:'kinematic'});
    // Expose eight metres of the actual Sunspire generator above bedrock.
    // Local y=0 is world y=1. All edits go back to this room's private source.
    source=createWorld(1701);
    for(let x=5;x<7;x++) for(let y=1;y<=8;y++) for(let z=depth?-3:0;z<(depth?3:1);z++){
      if((x+y+z+6)%5===0) source.set(x,y,z,BLOCK.CRYSTAL);
    }
    terrain=createVoxelTerrain(world,{min:v(5,0,-3),size:v(2,8,6),source:{
      get:(x,y,z)=>source.get(x,y+1,z),
      set:(x,y,z,id)=>source.set(x,y+1,z,id),
    }});
    for(let i=0;i<2;i++) box(i?'rose':'gold',v(6,8.65+1.3*i),v(1.28,1.28,1.28),
      {type:'dynamic',mass:1.25,ccd:true});
    for(const player of members) enter(player);
  }
  function input(key,player) {
    if(key==='r') { reset(); return ''; }
    if(!runners.has(player)) enter(player);
    const runner=runners.get(player);
    if(!runner) return 'Waiting for spawn';
    if(key==='right'||key==='left'){
      runner.face=key==='right'?1:-1;
      runner.dx=runner.face*12;
    }
    if(key==='w'||key==='s') runner.dz=key==='w'?12:-12;
    if(key==='up'||key==='down') runner.aim=Math.max(-3,Math.min(3,runner.aim+(key==='up'?1:-1)));
    if(key===' ') runner.jump=true;
    if(key==='f'||key==='enter') runner.fire=true;
    return '';
  }
  function act(runner){
    const {hero,face,aim}=runner;
    hero.move(v(Math.sign(runner.dx),0,Math.sign(runner.dz)),runner.jump);
    runner.dx-=Math.sign(runner.dx);
    runner.dz-=Math.sign(runner.dz);
    runner.jump=false;
    if(runner.cooldown) runner.cooldown--;
    if(!runner.fire || runner.cooldown || shots.size>=12) return;
    const [x,y,z]=hero.body.position;
    const position=v(x+face*.62,y+.18+.62*Math.tan(aim*.2),z);
    const velocity=v(face*32*Math.cos(aim*.2),32*Math.sin(aim*.2));
    const shot=world.projectile({position,velocity,radius:.14,mass:.14,gravityScale:0,lifetime:1.25});
    shots.set(shot,{position,velocity});
    runner.fire=false;
    runner.cooldown=12;
  }
  function impact({position}){
    hits++;
    const removed=terrain.destroy(position,depth?3.15:2.45);
    dug+=removed.length;
    if(flashes.length===8) flashes.shift();
    flashes.push({position,tick:elapsed});
    world.explode({position,radius:4.5,impulse:10});
    for(const {position:cell} of removed){
      if(debris.size>=20) break;
      const i=debris.size;
      const shard=box(i%2?'chip':'ember',cell.map(n=>n+.5),v(.24,.24,.24),
        {type:'dynamic',mass:.25,velocity:v(i%2?3:-4,3+(i%5),i%3-1),restitution:.45,ccd:true});
      debris.set(shard,elapsed+64+i%18);
    }
  }
  function step(){
    // A smooth round trip every four seconds, with velocity evaluated from the
    // target pose to avoid accumulating drift when the host drops paints.
    elapsed++;
    const target=1.65-1.79*Math.cos(elapsed*Math.PI/120);
    platform.setVelocity(v((target-platform.position[0])*60,0));
    for(const player of members) {
      if(!runners.has(player)) enter(player);
      const runner=runners.get(player);
      if(runner) act(runner);
    }
    for(const [body,life] of debris) if(elapsed>=life){
      pieces.delete(body); debris.delete(body); world.removeBody(body);
    }
    while(flashes.length && elapsed-flashes[0].tick>=15) flashes.shift();
    world.step();
    for(const event of world.impacts) impact(event);
    const live=new Set(world.bodies);
    for(const shot of shots.keys()) if(!live.has(shot)) shots.delete(shot);
    for(const runner of runners.values()){
      const [x,y]=runner.hero.body.position;
      if(x>=9.5 && y<3 && dug) runner.done=true;
    }
  }
  reset();
  return {course:true,world,dimensions,pieces,runners,shots,flashes,step,act:input,leave,
    get terrain(){return terrain;}, get source(){return source;}, get platform(){return platform;},
    get hits(){return hits;},get dug(){return dug;},get elapsed(){return elapsed;}};
}

import {createDeformable} from '@lowtolerance/taf/physics';

const samples=['flag','jelly','metal'];
export const silkColumns=12;

// The guide and the specimen belong to the shared machine. Only the clock
// owner advances the solver. Changing specimens retires every previous node.
export function createSilkworks(world) {
  const {dimensions}=world, pieces=new Map();
  const v=(x,y,z=0)=>dimensions===2?[x,y]:[x,y,z];
  const wall=(x,y,z,w,h,d)=>world.box({type:'fixed',position:v(x,y,z),size:v(w,h,d)});
  wall(0,-.5,0,25,1,9);
  wall(0,13.5,0,25,1,9);
  for(const s of [-1,1]) {
    wall(s*12.5,6.5,0,1,13,9);
    if(dimensions===3) wall(0,6.5,s*4.5,25,13,1);
  }
  let mesh,kind,guide,gust,flash,initial,groups;
  function load(next) {
    mesh?.free();
    pieces.clear();
    kind=next;
    guide=gust=flash=0;
    const flag=kind==='flag';
    mesh=createDeformable(world,flag?
      {kind,position:v(0,7.8),size:v(16,7.2),resolution:v(silkColumns,7,1),radius:.15,mass:2,stiffness:180,
        pinned:Array.from({length:7},(_,i)=>i*silkColumns)}:
      {kind,position:v(0,8.3),size:v(7.5,4.5,3),resolution:v(6,4,3),radius:.44,mass:9,
        ...(kind==='metal' && {stiffness:dimensions===2?400:190,yieldStrain:.025,creep:35})});
    for(const node of mesh.nodes) pieces.set(node,kind);
    initial=mesh.snapshot().links.length;
    groups=mesh.groups();
  }
  load(samples[0]);

  function step() {
    if(flash) flash--;
    if(kind==='flag') {
      // A travelling crosswind applies real forces at free nodes. The loose
      // tail falls under gravity when it loses its connection to the mast.
      const time=world.tick/60;
      for(const group of groups) {
        const tied=group.some(b=>b.type==='fixed');
        for(const body of group) {
          if(body.type==='fixed') continue;
          const [x,y]=body.position,[vx,vy,vz=0]=body.velocity;
          const wave=Math.sin(4*time-x*.6+y*.19);
          const lift=tied?7+wave*4:0;
          body.applyForce(v((tied?10:2)-vx*1.6+(gust?12:0),
            lift-vy*1.6+(gust?10+wave*6:0),wave*(gust?25:6)-vz*1.6).map(n=>n*body.mass));
        }
      }
    }
    if(gust) gust--;
    world.step();
    groups=mesh.groups();
  }

  function act(key) {
    if(key==='left'||key==='right') guide=Math.max(-11,Math.min(11,guide+(key==='left'?-1:1)));
    if(key==='r') load(kind);
    if(key==='1'||key==='2'||key==='3') load(samples[Number(key)-1]);
    if(key==='up'||key==='down') load(samples[(samples.indexOf(kind)+(key==='up'?1:2))%3]);
    if(key==='c') {
      flash=mesh.cut(0,guide)?12:0;
      groups=mesh.groups();
    }
    if(key===' '||key==='s'||key==='enter') {
      if(kind==='flag') gust=40;
      else for(const body of mesh.nodes) {
        const [x,y,z=0]=body.position;
        // Off-centre launch. Limit speed even on held keys.
        const target=v(-.6*x,Math.max(1,13-y*.9+x*.65),-z*.8);
        body.setVelocity(target);
      }
    }
    return '';
  }
  return {silkworks:true,dimensions,world,pieces,act,step,free:()=>world.free(),
    get hits(){return initial-mesh.snapshot().links.length;},
    get fabric(){return {guide,gust,flash,kind,groups:groups.length};}};
}

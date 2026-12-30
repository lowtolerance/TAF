export const finishLine=82;
const profile=[[-34,0],[6,0],[11,.95],[13,.95],[19,0],[24,0],[31,1.55],[34,1.55],
  [40,0],[44,0],[51,1.8],[53,1.8],[53.01,0],[65,0],[70,.55],[74,0],[106,0]];

// Construct the track from the same sloping boxes that are drawn in track.js.
// No invisible rails carry the cars over the gaps between contacts.
export function createRally(world,members) {
  const {dimensions}=world, depth=dimensions===3;
  const vec=(x,y,z=0)=>depth?[x,y,z]:[x,y];
  const cars=new Map(), pieces=new Map();
  let elapsed=0,hits=0;
  function enter(player) {
    if(cars.has(player)) return;
    for(let row=0;row<6;row++) for(const z of depth?[0,3,-3]:[0]){
      const x=-row*5;
      if([...cars.values()].some(car=>{
        const [u,,w=0]=car.body.position;
        return Math.abs(u-x)<4 && Math.abs(w-z)<2.6;
      })) continue;
      const vehicle=world.vehicle({position:vec(x,1.55,z),maxSpeed:16,acceleration:8});
      const car={vehicle,body:vehicle.body,radius:vehicle.radius,drive:0,steer:0,brake:0,done:false,
        get speed(){return vehicle.speed;},get compression(){return vehicle.compression;},
        get wheels(){return vehicle.wheels;}};
      cars.set(player,car);
      pieces.set(car.body,'chassis');
      return;
    }
  }
  function leave(player) {
    const car=cars.get(player);
    if(!car) return;
    cars.delete(player);
    pieces.delete(car.body);
    world.removeBody(car.body);
  }
  function reset() {
    for(const body of world.bodies) world.removeBody(body);
    cars.clear(); pieces.clear();
    elapsed=hits=0;
    for(let i=1;i<profile.length;i++) {
      const [x,y]=profile[i-1], [u,v]=profile[i];
      if(u-x<.1) continue;
      const angle=Math.atan2(v-y,u-x);
      const half=.5;
      const road=world.box({type:'fixed',size:vec(Math.hypot(u-x,v-y)+.02,2*half,12),
        position:vec((x+u)/2+half*Math.sin(angle),(y+v)/2-half*Math.cos(angle)),
        rotation:depth?[0,0,Math.sin(angle/2),Math.cos(angle/2)]:angle});
      pieces.set(road,'road');
    }
    for(const x of [-33,104]) world.box({type:'fixed',position:vec(x,3),size:vec(1,8,12)});
    if(depth) for(const side of [-1,1]) world.box({type:'fixed',position:vec(36,2,side*6),size:vec(140,6,.4)});
    for(const player of members) enter(player);
  }
  function act(key,player) {
    if(key==='r') {reset();return '';}
    enter(player);
    const car=cars.get(player);
    if(!car) return 'Grid full';
    if(key==='left'||key==='right') {car.drive=key==='right'?20:-20;car.brake=0;}
    if(depth && (key==='up'||key==='down')) car.steer=key==='up'?6:-6;
    if(key==='s') {car.drive=0;car.brake=24;}
    return '';
  }
  function step() {
    elapsed++;
    for(const player of members) enter(player);
    for(const car of cars.values()){
      car.vehicle.drive({throttle:car.done?0:Math.sign(car.drive),
        steer:Math.sign(car.steer)*.25,brake:car.brake||car.done?1:0});
      car.drive-=Math.sign(car.drive);
      car.steer-=Math.sign(car.steer);
      if(car.brake) car.brake--;
    }
    world.step();
    for(const event of world.contacts) if(event.type==='start') hits++;
    for(const car of cars.values()) if(car.body.position[0]>=finishLine) car.done=true;
  }
  reset();
  return {ride:true,dimensions,world,cars,pieces,leave,step,act,
    get elapsed(){return elapsed;},get hits(){return hits;}};
}

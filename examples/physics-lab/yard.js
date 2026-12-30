import {createRagdoll} from '@lowtolerance/taf/physics';

const frame=1, cargo=2, detector=4, carriage=8;
const materials=['rubber','wood','ice','steel','stone'];
const travel=9, height=12.5;

// One shared crane per bay. The scanner sees cargo and machinery, but neither
// the carriage nor the scoring volume. The latter accepts only cargo.
export function createYard(world) {
  const {dimensions}=world, depth=dimensions===3;
  const v=(x,y,z=0)=>depth?[x,y,z]:[x,y];
  const pieces=new Map(), loads=new Map(), motors=[];
  let crane,slider,clamp,gate,held,reverse,target,hits,cuts,flash,choice;
  function mark(body,kind) {
    pieces.set(body,kind);
    return body;
  }
  function drop(x,y,ball,material,z=0) {
    const opts={layer:cargo,position:v(x,y,z),material,ccd:true,mass:2,
      restitutionCombine:material==='rubber'?'max':'average',frictionCombine:material==='ice'?'min':'average'};
    const body=ball?world.ball({...opts,radius:.69}):world.box({...opts,size:v(1.35,1.35,1.35)});
    mark(body,material);
    loads.set(body,{bodies:[body]});
  }
  function latch(x) {
    held=createRagdoll(world,{position:v(x,height-2.15),layer:cargo,scale:1.07});
    for(const [name,part] of Object.entries(held.parts)) mark(part,name);
    loads.set(held.parts.torso,{bodies:held.bodies});
    clamp=world.fixed(crane,held.parts.torso,{anchorA:v(0,-2.15),breakSpeed:4});
  }
  function drive() {
    for(const [side,hinge] of motors)
      hinge.setMotor({velocity:side*(reverse?-1.65:1.65),damping:24,maxForce:650});
  }
  function move(x) {
    target=Math.max(-travel,Math.min(travel,x));
    slider.setMotor({position:target,stiffness:74,damping:16,maxForce:760});
  }
  function reset() {
    for(const body of world.bodies) world.removeBody(body);
    pieces.clear();
    motors.length=0;
    loads.clear();
    reverse=false;
    hits=cuts=flash=choice=0;
    const fixed={type:'fixed',layer:frame,material:'steel'};
    const wall=(x,y,z,w,h,d)=>world.box({...fixed,position:v(x,y,z),size:v(w,h,d)});
    wall(0,-.55,0,26,1,6);
    wall(0,13.6,0,26,1,6);
    for(const side of [-1,1]) {
      wall(side*12.5,6.5,0,1,13,6);
      if(depth) wall(0,6.5,side*2.65,24,13,1);
      // Ice-faced triangular prisms guide the load toward the green gate.
      const points=[[2.1,0],[12,0],[12,3.9]].flatMap(([x,y])=>
        depth?[v(side*x,y,-2.15),v(side*x,y,2.15)]:[v(side*x,y)]);
      mark(world.convex({...fixed,points,material:'ice',frictionCombine:'min'}),'ramp');
      const position=v(side*4.15,4.82);
      const pin=world.ball({...fixed,position,radius:.25,mask:0});
      const wheel=mark(world.compound({position,mass:5,material:'steel',parts:[
        {shape:'box',size:v(5.75,.61,4.22)},{shape:'box',size:v(.61,5.75,4.22)},
      ]}),'rotor');
      motors.push([side,world.hinge(pin,wheel)]);
    }
    drive();
    gate=mark(world.box({...fixed,sensor:true,position:v(0,.78),size:v(3.7,1.55,4.3),
      layer:detector,mask:cargo}),'gate');
    const position=v(0,height);
    const track=world.ball({...fixed,position,mask:0,radius:.1});
    crane=mark(world.box({layer:carriage,position,size:v(2.25,.74,1.6),mass:12,mask:0}),'crane');
    slider=world.slider(track,crane,{axis:v(1,0),limits:[-travel,travel]});
    move(0);
    latch(0);
    drop(-9.3,9.15,true,'rubber',-.65);
    drop(8.65,7.85,false,'wood',.65);
    drop(-6.3,10.4,false,'ice',.7);
    drop(5.4,10.55,true,'steel',-.72);
  }
  reset();
  function step() {
    world.step();
    if(flash) flash--;
    if(clamp && world.breaks.some(e=>e.joint===clamp)) {
      cuts++;
      clamp=held=null;
    }
    for(const {sensor,other,type} of world.triggers) {
      const load=loads.get(other);
      // Count an articulated dummy once, only when the torso crosses.
      if(type!=='enter' || sensor!==gate || !load || load.removeAt) continue;
      load.removeAt=world.tick+36;
      flash=30;
      hits++;
    }
    for(const [body,load] of loads) if(load.removeAt<=world.tick) {
      for(const part of load.bodies) {
        pieces.delete(part);
        world.removeBody(part);
      }
      loads.delete(body);
    }
  }
  function act(key) {
    if(key==='r') reset();
    if(key==='left' || key==='right') move(target+(key==='left'?-1:1)*1.5);
    if(key==='g') {reverse=!reverse;drive();}
    if(key==='up' || key==='down')
      choice=(choice+materials.length+(key==='up'?1:-1))%materials.length;
    if(key===' ' || key==='s' || key==='enter' || key==='b' || key==='c') {
      if(held) {
        if(key==='b' || key==='c') return 'Space releases the dummy first';
        // A measured impulse parts the clamp on the next solver step.
        if(held.parts.torso.velocity[1]>-4) held.parts.torso.applyImpulse(v(0,-23));
        return '';
      }
      const [x]=crane.position;
      const dummy=key!=='b' && key!=='c';
      if(loads.size>=16 || pieces.size>54) return 'Full bay. R resets.';
      if(world.overlapBox({position:v(x,10.12),size:v(1.8,dummy?4.1:1.9,1.8),mask:cargo|frame}).length)
        return 'Chute blocked. Move the crane.';
      if(dummy) latch(x);
      else drop(x,10.12,key==='b',materials[choice]);
    }
    return '';
  }
  return {dimensions,world,pieces,step,act,yard:true,gravity:world.gravity[1],
    get hits(){return hits;},
    get machine(){
      const [x]=crane.position;
      const hit=world.raycast({origin:v(x,12),direction:v(0,-1),maxDistance:12,mask:cargo|frame});
      return {x,target,reverse,flash,cuts,held:!!held,material:materials[choice],
        range:hit?.distance??12};
    }};
}

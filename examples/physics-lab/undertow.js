import {createStructure,createSoftBody,createPhysicsTimeline} from '@lowtolerance/taf/physics';
import {impulseBody} from './inspector.js';

const cargo=2, stone=4, gate=8, shot=16;
const roundTicks=3600;
const actions=['left','right','up','down','fire','crate','buoy','reverse','gust'];
const valid=input=>typeof input==='string' &&
  (actions.includes(input) || /^push:[1-9][0-9]{0,6}$/.test(input));
const limit=(n,a,b)=>Math.max(a,Math.min(b,n));

// A deterministic model factory doubles as the recipe for save files and
// corrected inputs. No draw call, clock reading or seat assignment feeds it.
function build(world) {
  const d=world.dimensions, depth=d===3;
  const v=(x,y,z=0)=>depth?[x,y,z]:[x,y];
  const pieces=new Map(), loads=[], blocks=[];
  const wall=(x,y,z,w,h,l)=>world.box({type:'fixed',position:v(x,y,z),size:v(w,h,l)});
  wall(0,-.5,0,27,1,6);
  wall(0,14.5,0,27,1,6);
  for(const side of [-1,1]) {
    wall(side*13.5,7,0,1,14,6);
    if(depth) wall(0,7,side*3,26,14,1);
  }
  const dock=world.box({type:'fixed',sensor:true,position:v(11.25,6),size:v(3.4,6,5),
    layer:gate,mask:cargo});
  const water=world.environment({kind:'water',position:v(0,3),size:v(26,6,5),
    flow:v(4,0),buoyancy:2,drag:3.5,mask:cargo|stone});
  const wind=world.environment({kind:'wind',position:v(0,10),size:v(26,8,5),
    flow:v(2,0),drag:.85,mask:cargo});
  const base=wall(1,1,0,1.3,2,5);
  const bonds=[];
  for(let i=0;i<6;i++) {
    const block=world.box({position:v(1,2.68+i*1.36),size:v(1.26,1.35,4.86),
      material:'stone',mass:depth?27:7,layer:stone});
    bonds.push({a:blocks.at(-1)??base,b:block});
    blocks.push(block);
    pieces.set(block,'block');
  }
  const dam=createStructure(world,{bonds,strength:10,impactThreshold:2});
  let x=-6, aim=8, hits=0, flash=0, launch=0, gust=0, nextShot=0, blocked=0;
  function drop(soft,dx=x,y=11.9,z=0) {
    const position=v(dx,y,z);
    if(loads.length>=4 || world.overlapBox({position,size:v(2,2,2),mask:cargo|stone}).length) {
      blocked=36;
      return;
    }
    if(soft) {
      const net=createSoftBody(world,{position,size:v(1.8,1.8,1.8),material:'wood',
        mass:depth?1.48:1.65,radius:.35,layer:cargo,stiffness:120,damping:4});
      for(const part of net.nodes) pieces.set(part,'float');
      loads.push({parts:net.nodes,free:()=>net.free()});
    } else {
      const body=world.ball({position,radius:.78,mass:2.3,material:'rubber',layer:cargo});
      pieces.set(body,'buoy');
      loads.push({parts:[body],free:()=>world.removeBody(body)});
    }
  }
  drop(true,-6,9.3);
  drop(false,-10,5.7);
  function act(key) {
    if(key==='left' || key==='right') x=limit(x+(key==='right'?1:-1),-11,-2);
    if(key==='up' || key==='down') aim=limit(aim+(key==='up'?.65:-.65),4,11);
    if(key==='crate' || key==='buoy') drop(key==='crate');
    if(key==='reverse') water.setFlow(v(-water.flow[0],0));
    if(key==='gust') gust=78;
    if(key.startsWith('push:')) impulseBody({world},Number(key.slice(5)));
    if(key==='fire' && world.tick>=nextShot) {
      const ball=world.projectile({position:v(-10.55,aim),velocity:v(24,0),radius:.41,
        mass:depth?8:3,gravityScale:.62,layer:shot,mask:1|stone,lifetime:1.3});
      pieces.set(ball,'shot');
      launch=10;
      nextShot=world.tick+18;
    }
  }
  function step(commands) {
    if(flash) flash--;
    if(launch) launch--;
    if(blocked) blocked--;
    if(gust) gust--;
    for(const cmd of commands) act(cmd.input);
    const speed=(gust?15:2)*Math.sign(water.flow[0]);
    if(wind.flow[0]!==speed) wind.setFlow(v(speed,0));
    world.step();
    for(const {target} of world.impacts) if(blocks.includes(target)) dam.damage(target,10);
    for(const {sensor,other,type} of world.triggers) {
      if(sensor!==dock || type!=='enter') continue;
      const load=loads.find(l=>l.parts.includes(other));
      if(!load || load.delivered) continue;
      load.delivered=world.tick;
      hits++;
      flash=36;
    }
    for(let i=loads.length-1;i>=0;i--) {
      const load=loads[i];
      if(!load.delivered || world.tick-load.delivered<22) continue;
      for(const part of load.parts) pieces.delete(part);
      load.free();
      loads.splice(i,1);
    }
    const live=new Set(world.bodies);
    for(const body of pieces.keys()) if(!live.has(body)) pieces.delete(body);
  }
  return {world,pieces,step,get hits(){return hits;},state(){
    return {x,aim,flash,launch,gust,blocked,flow:water.flow[0],wind:wind.flow[0],
      links:dam.bonds.map(b=>b.broken?0:b.health),
      nets:loads.filter(l=>l.parts.length>1).map(l=>l.parts.map(b=>b.id))};
  }};
}

export function createUndertow(create,dimensions,saved) {
  const recipe={id:'undertow-v1-'+dimensions,create:()=>{
    const world=create();
    try { return build(world); } catch(error) {world.free();throw error;}
  },step:(model,commands)=>model.step(commands),dispose:model=>model.world.free(),
  validate:valid,maxTicks:roundTicks,maxCommands:1024};
  let line,sequence,checkpoint=saved,late=null;
  function restart(state) {
    if(state && Array.isArray(state.commands) && Array.isArray(state.rejected) &&
      [...state.commands,...state.rejected].some(c=>c?.sequence>1024))
      throw TypeError('Invalid Undertow sequence');
    const next=createPhysicsTimeline({...recipe,saved:state});
    line?.free();
    line=next;
    late=null;
    sequence=0;
    if(state) for(const cmd of [...state.commands,...state.rejected])
      sequence=Math.max(sequence,cmd.sequence);
  }
  restart(saved);
  function act(key,player) {
    if(key==='r') {restart();return '';}
    if(key==='k') {
      if(late) return 'Wait for the correction';
      checkpoint=line.save();
      return 'Saved tick '+line.tick;
    }
    if(key==='l') {
      if(!checkpoint) return 'K saves a checkpoint first';
      restart(checkpoint);
      return 'Loaded tick '+line.tick;
    }
    if(sequence>=1024) return 'Command limit. R resets.';
    if(line.tick>=roundTicks) return 'Round over. R restarts.';
    const input=({' ':'fire',enter:'fire',s:'fire',f:'fire',b:'buoy',c:'crate',g:'reverse',
      w:'gust',e:'reverse'})[key]??key;
    if(!valid(input)) return '';
    if(key==='e' && late) return 'Waiting for host';
    const cmd={tick:line.tick+1,player:player.id,sequence:sequence+1,input};
    if(key==='e') {
      // Exercise a real mismatch on loopback. The predicted current reversal
      // is corrected to a wind gust by a delayed authoritative command.
      if(line.tick+20+Math.ceil((line.tick+18)/5)>=roundTicks) return 'R restarts the round';
      if(!line.predict(cmd)) return 'Command limit. R resets.';
      late={due:line.tick+18,cmd:{...cmd,input:'gust'}};
    } else if(!line.confirm(cmd)) return 'Command limit. R resets.';
    sequence++;
    return '';
  }
  function step() {
    line.advance();
    if(!late || line.tick<late.due) return;
    if(!line.preparing) line.prepare(late.cmd);
    // Keep the live branch moving while the corrected one catches up.
    if(line.catchUp(6)) {
      line.confirm(late.cmd);
      late=null;
    }
  }
  return {undertow:true,dimensions,gravity:-9.81,act,step,
    save:()=>line.save(),free:()=>line.free(),
    get ended(){return line.tick>=roundTicks;},
    get world(){return line.model.world;},
    get pieces(){return line.model.pieces;},
    get hits(){return line.model.hits;},
    get tide(){return {...line.model.state(),remaining:roundTicks-line.tick,
      pending:line.pending,rollbacks:line.rollbacks,checkpoint:checkpoint?.tick??null};}};
}

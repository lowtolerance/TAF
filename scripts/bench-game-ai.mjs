// Fixed workload for comparing simulation state across hosts and tier changes.
// This measures one simulation and four local renderers. No sockets or timers.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createNavGrid,createWorld,canSee,canHear,updateAwareness,
  createStateMachine,resolveGridMoves,loadGameAssets,packGameAssets} from '@lowtolerance/taf/game';
import {createRenderer2D} from '@lowtolerance/taf/2d';

const width=64, height=40, count=200;
const opaque=(x,y)=>x%16===15 && y%10!==5;
const grid=createNavGrid({width,height,cost:(x,y)=>opaque(x,y) ? 0 : 1});
const patrol=createStateMachine({
  initial:'patrol',
  states:{patrol:[{to:'alert',when:s=>!!s.target}],alert:[{to:'patrol',when:s=>!s.target}]},
});
const assets=loadGameAssets(packGameAssets({version:1,sprites:{
  patrol:{glyph:'g',fg:11,variants:{truecolor:{fg:0x28ebc7}}},
  alert:{glyph:'!',fg:12,variants:{truecolor:{fg:0xe65238}}},
}}));
const tiers=['ansi16','indexed256','truecolor','graphics'];
const views=tiers.map(tier=>createRenderer2D({width,height,tier}));
const world=createWorld();
for (let i=0;i<count;i++) {
  const x=(i%20)*3, y=Math.floor(i/20)*4;
  world.spawn({pos:{x:opaque(x,y) ? x+1 : x,y},mind:patrol.start(),memory:null});
}
const agents=world.query('pos');
let target, flow, moves=0, alerts=0, audible=0;
world.system('guards',w=>{
  const batch=[];
  for (const id of agents) {
    const from=w.get(id,'pos'), to=flow.next(from);
    const seen=canSee(from,target,{range:9,opaque});
    const heard=w.tick%8===0 && canHear(from,target,{range:18,opaque});
    const memory=updateAwareness(w.get(id,'memory'),{
      tick:w.tick,ttl:6,seen:seen?target:null,heard:heard?target:null,
    });
    const state=patrol.step(w.get(id,'mind'),memory);
    if (state.state==='alert') alerts++;
    if (heard) audible++;
    w.set(id,'mind',state);
    w.set(id,'memory',memory);
    batch.push({id,from,to:to??from,priority:(id+w.tick)%count});
  }
  for (const {id,x,y,moved} of resolveGridMoves(batch)) {
    if (moved) { moves++; w.set(id,'pos',{x,y}); }
  }
});
const ordered=values=>values.toSorted((a,b)=>a-b);
const summary=values=>{
  const sorted=ordered(values);
  const at=q=>Number(sorted[Math.ceil(q*sorted.length)-1].toFixed(3));
  return {p50:at(.5),p95:at(.95),p99:at(.99),max:at(1)};
};
const samples=[], render=views.map(()=>[]), rebuild=[];
const trace=createHash('sha256');
for (let tick=0;tick<220;tick++) {
  if (tick%20===0) {
    target={x:(tick/20)%2 ? 4 : 59,y:5+(tick/20)%3*10};
    const start=performance.now();
    flow=grid.flow(target);
    rebuild.push(performance.now()-start);
  }
  const before=performance.now();
  world.step();
  if (tick>=20) samples.push(performance.now()-before);
  const occupied=new Set();
  for (const id of agents) {
    const {x,y}=world.get(id,'pos');
    assert.ok(!opaque(x,y));
    occupied.add(y*width+x);
  }
  assert.equal(occupied.size,count);
  trace.update(JSON.stringify(world.snapshot()));
  for (const [i,view] of views.entries()) {
    const start=performance.now();
    view.begin();
    for (const id of agents) {
      const {x,y}=world.get(id,'pos');
      view.sprite(assets.sprite(world.get(id,'mind').state,tiers[i]),x,y);
    }
    const frame=view.finish();
    if (tick>=20) render[i].push(performance.now()-start);
    assert.equal(frame.pixels.reduce((n,color)=>n+(color!==0),0),count);
  }
}
assert.ok(moves>0 && alerts>0 && audible>0);
console.log(JSON.stringify({os:process.platform,node:process.version,agents:count,ticks:world.tick,
  moves,alerts,audible,trace:trace.digest('hex'),stepMs:summary(samples),rebuildMs:summary(rebuild),
  renderMs:Object.fromEntries(tiers.map((name,i)=>[name,summary(render[i])]))}));

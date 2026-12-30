import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK, EYE, canOccupy, createPlayer, createVoxelViewport, createWildlife, createWorld, daylight,
} from '@lowtolerance/taf/voxel';

const day = daylight(120), night = daylight(480);
function aim(p,a) {
  p.yaw = Math.atan2(a.x-p.x,a.z-p.z);
  p.pitch = Math.atan2(a.y+.8-p.y-EYE,Math.hypot(a.x-p.x,a.z-p.z));
}

test('opening Mote is visible in all four tiers, and transactional strikes need clear aim',()=>{
  const w=createWorld(), p=createPlayer(w), life=createWildlife(w);
  const [a]=life.animals;
  assert.equal(a.kind,'Mote');
  for(const tier of ['ansi16','indexed256','truecolor','graphics']) {
    const view=createVoxelViewport({tier,cols:32,rows:10});
    assert.ok(view.project(w,p,{...a,y:a.y+.8}));
  }
  assert.equal(life.strike(p),null);
  aim(p,a);
  assert.equal(life.focus(p),a);
  assert.equal(life.focus({...p,z:p.z-2}),null);
  assert.throws(()=>life.strike(p,result=>{
    assert.deepEqual(result,{kind:'Mote',killed:true});
    throw Error('save failed');
  }),/save failed/);
  assert.equal(a.hp,1);
  assert.deepEqual(life.strike(p),{kind:'Mote',killed:true});
  assert.equal(life.animals.length,0);
  for(let i=0;i<59;i++) assert.deepEqual(life.step([p],day,.2),[]);
  assert.equal(life.animals.length,0);
  for(let i=0;i<6;i++) life.step([p],day,.2);
  assert.equal(life.animals[0].kind,'Mote');
});

test('underground Briar respects approach time, two-second damage spacing and strike recovery',()=>{
  const w=createWorld(), p={...createPlayer(w),y:5,z:-21.5}, life=createWildlife(w);
  const hits=[];
  for(let i=0;i<36;i++) {
    const victims=life.step([p],night,.2);
    if(victims.length) {
      assert.deepEqual(victims,[p]);
      hits.push(i);
    }
  }
  assert.equal(hits.length,3);
  assert.ok(hits[0]>=5);
  assert.equal(hits[1]-hits[0],10);
  assert.equal(hits[2]-hits[1],10);
  const briar=life.animals.find(a=>a.kind==='Briar');
  aim(p,briar);
  assert.deepEqual(life.strike(p),{kind:'Briar',killed:false});
  assert.equal(briar.hp,1);
  life.step([p],night,.2);
  assert.equal(life.strike(p),null);
  life.step([p],night,.2);
  assert.deepEqual(life.strike(p),{kind:'Briar',killed:true});
  assert.equal(life.animals.includes(briar),false);
});

test('the shelf is safe at night and dawn clears hostiles',()=>{
  const w=createWorld(), p=createPlayer(w), life=createWildlife(w);
  life.step([p],night,.2);
  const briar=life.animals.find(a=>a.kind==='Briar');
  Object.assign(briar,{x:p.x,y:p.y,z:p.z+1});
  for(let i=0;i<20;i++) assert.deepEqual(life.step([p],night,.2),[]);
  life.step([p],daylight(10),.2);
  assert.ok(life.animals.every(a=>a.kind==='Mote'));
});

test('building a wall blocks attacks in both directions and prevents tunneling',()=>{
  const w=createWorld(), p={...createPlayer(w),y:5,z:-20.7}, life=createWildlife(w);
  life.step([p],night,.2);
  const briar=life.animals.find(a=>a.kind==='Briar');
  Object.assign(briar,{x:p.x,y:p.y,z:-22.3});
  aim(p,briar);
  assert.equal(life.focus(p),briar);
  for(let x=-6;x<=6;x++) for(let y=5;y<=10;y++) w.set(x,y,-22,BLOCK.WOOD);
  assert.ok(canOccupy(w,p) && canOccupy(w,briar));
  assert.equal(life.strike(p),null);
  for(let i=0;i<20;i++) {
    assert.deepEqual(life.step([p],night,.2),[]);
    assert.ok(canOccupy(w,briar) && briar.z<=-22);
  }
});

test('a shared seeded population is bounded, repeatable and follows distant explorers',()=>{
  const w={spawn:{x:.5,y:1,z:.5},get:(x,y,z)=>y<=0 ? BLOCK.BEDROCK : BLOCK.AIR};
  const players=Array.from({length:20},(_,i)=>({...createPlayer(w),x:i*60+.5}));
  function sample(seed) {
    const life=createWildlife(w,seed);
    assert.deepEqual(life.step(players,night,.2),[]);
    const census=structuredClone(life.animals);
    assert.equal(census.length,16);
    for(let i=0;i<10;i++) life.step([players.at(-1)],night,.2);
    assert.ok(life.animals.length>0 && life.animals.every(a=>Math.abs(a.x-players.at(-1).x)<24));
    return census;
  }
  assert.deepEqual(sample(42),sample(42));
  assert.notDeepEqual(sample(42),sample(43));
});

test('two converging Briars cannot bypass a caller damage cooldown',()=>{
  const w={spawn:{x:.5,y:1,z:.5},get:(x,y,z)=>y<=0 ? BLOCK.BEDROCK : BLOCK.AIR};
  const p={...createPlayer(w),x:12.5}, other={...p,x:42.5}, life=createWildlife(w);
  life.step([p,other],night,.2);
  const pair=life.animals.filter(a=>a.kind==='Briar');
  assert.equal(pair.length,2);
  for(const [index,a] of pair.entries()) Object.assign(a,{x:p.x,y:p.y,z:p.z+(index ? 1 : -1)});
  const hits=[];
  for(let i=0;i<19;i++) hits.push(...life.step([p],night,.2));
  assert.deepEqual(hits,[p,p]);
});

test('digging under a Mote drops it onto the newly exposed floor',()=>{
  const w=createWorld(), p=createPlayer(w), life=createWildlife(w);
  const [a]=life.animals;
  assert.ok(w.set(Math.floor(a.x),a.y-1,Math.floor(a.z),BLOCK.AIR));
  life.step([p],day,.2);
  life.step([p],day,.2);
  assert.equal(a.y,11);
  assert.ok(canOccupy(w,a));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createSpatialIndex,canSee,canHear,updateAwareness,createWorld} from '@lowtolerance/taf/game';

const center = {x:0,y:0}, east = {x:1,y:0};
test('spatial queries detach input and update membership across negative and fractional cells',()=>{
  const index=createSpatialIndex({cellSize:2});
  const pos={x:-2.5,y:0};
  index.set(5,pos);
  pos.x=0;
  index.set(9,pos);
  index.set(2,{x:2.5,y:0});
  index.set(1,{x:2.5,y:1});
  assert.deepEqual(index.nearby(center,2.5),[9,2,5]);
  index.set(5,{x:-2.25,y:0});
  assert.deepEqual(index.nearby(center,2.5),[9,5,2]);
  index.set(5,{x:0,y:0});
  assert.equal(index.size,4);
  assert.deepEqual(index.nearby(center,0),[5,9]);
  assert.ok(index.remove(5));
  assert.equal(index.remove(5),false);
  assert.deepEqual(index.nearby(center,Number.MAX_VALUE),[9,2,1]);
  index.clear();
  assert.equal(index.size,0);
  assert.deepEqual(index.nearby(center,0),[]);
});

test('sparse index matches brute force after 2,048 moving entities cross buckets',()=>{
  const index=createSpatialIndex({cellSize:5});
  const positions = new Map();
  for (const offset of [0,1,2]) {
    for (let id=2048;id>0;id--) {
      const p={x:((id*17+offset*id)%271-135)/2,y:((id*89+offset)%313-156)/2};
      positions.set(id,p);
      index.set(id,p);
    }
    for (let j=0;j<24;j++) {
      const q={x:j-32,y:10-j}, radius=j+1;
      const distance=p=>(p.x-q.x)**2+(p.y-q.y)**2;
      const expected=[...positions].filter(([,p])=>distance(p)<=radius**2)
        .sort(([i,a],[k,b])=>distance(a)-distance(b) || i-k).map(([id])=>id);
      assert.deepEqual(index.nearby(q,radius),expected);
    }
  }
});

test('vision includes range and cone boundaries, excluding blind spots before casting',()=>{
  const options={range:5,facing:{x:3,y:0},fov:90};
  assert.equal(canSee(center,{x:3,y:3},options),true);
  assert.equal(canSee(center,{x:4,y:-3},options),true);
  assert.equal(canSee(center,{x:3,y:-4},options),false);
  assert.equal(canSee(center,{x:4,y:4},options),false);
  assert.equal(canSee(center,center,{range:0}),true);
  assert.equal(canSee(center,{x:120,y:35},{range:125}),true);
  const opaque=()=>assert.fail('outside cone or range');
  assert.equal(canSee(center,{x:-2,y:1},{...options,opaque}),false);
  assert.equal(canSee(center,{x:7,y:2},{...options,opaque}),false);
  assert.equal(canSee(center,{x:-2,y:1},{range:5}),true);
});

test('grid corner occlusion is symmetric and consecutive queries see opening doors',()=>{
  const goal={x:2,y:2};
  for (const [a,b] of [[1,0],[0,1],[1,1],[2,1],[1,2]]) {
    let closed=true;
    const options={range:5,opaque:(x,y)=>closed && x===a && y===b};
    assert.equal(canSee(center,goal,options),false);
    assert.equal(canSee(goal,center,options),false);
    closed=false;
    assert.equal(canSee(center,goal,options),true);
  }
  for (const x of [-8,-1,0,1,8]) for (const y of [-7,-2,0,2,7]) {
    const trace=(from,to)=>{
      const cells=[];
      canSee(from,to,{range:20,opaque:(i,j)=>{cells.push([i,j]);return false;}});
      return cells.reverse();
    };
    assert.deepEqual(trace(center,{x,y}),trace({x,y},center).reverse());
  }
});

test('hearing spends a distance budget on intervening material and counts each corner once',()=>{
  const goal={x:0,y:-5};
  const opaque=(_,y)=>y===-1 || y===-3;
  assert.equal(canHear(center,goal,{range:11,opaque}),true);
  assert.equal(canHear(center,goal,{range:5.1,opaque,wallCost:.05}),true);
  assert.equal(canHear(center,{x:120,y:35},{range:125}),true);
  assert.equal(canHear(goal,center,{range:10,opaque}),false);
  assert.equal(canHear(center,goal,{range:5,opaque,wallCost:0}),true);
  assert.equal(canHear(center,goal,{range:4}),false);
  const wall=()=>true;
  assert.equal(canHear(center,{x:1,y:1},{range:5,opaque:wall}),true);
  assert.equal(canHear(center,{x:1,y:1},{range:4,opaque:wall}),false);
  assert.equal(canHear(center,east,{range:1,opaque:wall}),true);
});

test('awareness retains last known locations independently through ECS save and replay',()=>{
  const world=createWorld(), guard=world.spawn();
  world.system('perceive',(w,input)=>{
    const memory=updateAwareness(w.get(guard,'memory'),{tick:w.tick,ttl:2,...input});
    w.set(guard,'memory',memory);
  });
  const read=()=>world.get(guard,'memory');
  const actor={x:2,y:4};
  world.step({seen:actor,heard:east});
  actor.x=9;
  assert.deepEqual(read().target,{x:2,y:4,tick:0});
  assert.equal(read().sense,'sight');
  const save=JSON.stringify(world.snapshot());
  function search() {
    world.step({heard:actor});
    assert.equal(read().sense,'sound');
    assert.deepEqual(read().target,{x:9,y:4,tick:1});
    world.step();
    assert.deepEqual(read().lastSeen,{x:2,y:4,tick:0});
    world.step();
    assert.equal(read().lastSeen,null);
    assert.ok(read().lastHeard);
    world.step();
    assert.deepEqual(read(),{lastSeen:null,lastHeard:null,target:null,sense:null});
    return world.snapshot();
  }
  const expected=search();
  world.restore(JSON.parse(save));
  assert.deepEqual(search(),expected);
});

test('invalid sensor configuration fails before tracing or mutating the index',()=>{
  assert.throws(()=>createSpatialIndex({cellSize:0}));
  const index=createSpatialIndex();
  index.set(1,east);
  assert.throws(()=>index.set(1,{x:NaN,y:0}));
  assert.throws(()=>index.set(0,east));
  assert.throws(()=>index.nearby(center,-1));
  assert.deepEqual(index.nearby(east,0),[1]);
  for (const opts of [{range:65537},{range:-1},{range:Infinity},{opaque:true},
      {fov:361},{fov:60},{facing:center}])
    assert.throws(()=>canSee(center,east,{range:3,...opts}));
  assert.throws(()=>canHear(center,{x:1.5,y:0},{range:3}));
  assert.throws(()=>canHear(center,east,{range:3,wallCost:-1}));
  assert.throws(()=>updateAwareness(null,{tick:3,ttl:-1}));
  const memory=updateAwareness(null,{tick:3,seen:east});
  assert.throws(()=>updateAwareness(memory,{tick:2}));
});

test('a target on a fractional range boundary is in both the spatial query and sight cone',()=>{
  const index=createSpatialIndex(), target={x:2,y:3}, range=Math.sqrt(13);
  index.set(1,target);
  assert.equal(canSee(center,target,{range}),true);
  assert.deepEqual(index.nearby(center,range),[1]);
});

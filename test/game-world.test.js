import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld} from '@lowtolerance/taf/game';

test('components belong to one entity, reads are live, queries are stable snapshots',()=>{
  const world = createWorld(), source = {position:{x:3,y:4},visible:false};
  const a = world.spawn(source), b = world.spawn(source), c = world.spawn({visible:null});
  source.position.x = 12;
  world.get(a,'position').x++;
  assert.equal(world.get(a,'position').x,4);
  assert.equal(world.get(b,'position').x,3);
  assert.equal(world.has(c,'visible'),true);
  assert.equal(world.has(c,'position'),false);
  assert.equal(world.get(c,'toString'),undefined);
  const found = world.query('visible','position');
  assert.ok(world.remove(a,'visible'));
  assert.ok(!world.remove(a,'visible'));
  assert.deepEqual(found,[a,b]);
  assert.deepEqual(world.query('visible','position'),[b]);
  world.set(a,'visible',true);
  assert.deepEqual(world.query('visible','position','visible'),found);
  for (const id of world.query('visible')) {
    assert.ok(world.destroy(id));
    assert.ok(!world.destroy(id));
    world.spawn({visible:true});
  }
  assert.deepEqual(world.query(),[4,5,6]);
  assert.deepEqual(world.query('position'),[]);
  assert.equal(world.size,3);
  assert.ok(!world.has(a));
  assert.throws(()=>world.set(a,'visible',false));
});

test('parent edits are acyclic, destroy cascades and deep trees need no recursion',()=>{
  const world = createWorld(), root = world.spawn();
  const a = world.spawn({tag:1},{parent:root}), b = world.spawn({tag:2},{parent:a});
  const later = world.spawn();
  world.reparent(a,later);
  assert.equal(world.parent(a),later);
  assert.deepEqual(world.children(root),[]);
  assert.deepEqual(world.children(later),[a]);
  for (const bad of [a,b,999]) assert.throws(()=>world.reparent(a,bad));
  assert.throws(()=>world.spawn({},{parent:999}));
  assert.equal(world.parent(a),later);
  world.reparent(b,null);
  assert.equal(world.parent(b),null);
  let parent = a;
  for (let i=0;i<10000;i++) parent = world.spawn({tag:i},{parent});
  world.restore(world.snapshot());
  world.destroy(later);
  assert.deepEqual(world.query('tag'),[b]);
  assert.deepEqual(world.query(),[root,b]);
});

test('priority, registration order and system edits are deterministic at tick boundaries',()=>{
  const world = createWorld(), events = [];
  const stop = world.system('after',w=>events.push(w.tick+' after'));
  world.system('end',w=>events.push(w.tick+' end'));
  world.system('before',(w,action)=>{
    assert.equal(w,world);
    assert.ok(w.stepping);
    events.push(w.tick+' '+action);
    stop();
    if (!w.tick) w.system('after',w=>events.push(w.tick+' replacement'));
  },{priority:-1});
  assert.throws(()=>world.system('after',()=>{}));
  assert.throws(()=>world.system('bad',async ()=>{}));
  assert.throws(()=>world.system('bad',()=>{},{priority:Infinity}));
  world.step('left');
  world.step('right');
  world.step('stop');
  assert.deepEqual(events,['0 left','0 after','0 end','1 right','1 end','1 replacement',
    '2 stop','2 end','2 replacement']);
  assert.equal(world.tick,3);
});

test('failed or reentrant systems release the step guard and do not count partial ticks',()=>{
  const world = createWorld(), save = world.snapshot();
  for (const fn of [w=>w.step(),w=>w.restore(save),w=>w.snapshot(),
    ()=>Promise.resolve(),()=>{throw Error('fail');}]) {
    const stop = world.system('bad',fn);
    assert.throws(()=>world.step());
    assert.ok(!world.stepping);
    assert.equal(world.tick,0);
    stop();
  }
  world.step();
  assert.equal(world.tick,1);
});

test('JSON restore preserves the next ID, order and systems, with no shared save references',()=>{
  const world = createWorld(), hero = world.spawn({stats:{items:['key'],hp:5}});
  const lamp = world.spawn({light:true},{parent:hero});
  world.destroy(world.spawn());
  world.system('damage',(w,n)=>{ w.get(hero,'stats').hp-=n; });
  world.step(1);
  const save = JSON.parse(JSON.stringify(world.snapshot()));
  save.entities.reverse();
  world.step(3);
  world.get(hero,'stats').items.push('gem');
  const expected = world.snapshot();
  assert.deepEqual(save.entities[1].components.stats,{items:['key'],hp:4});
  world.destroy(hero);
  world.restore(save);
  save.entities[1].components.stats.hp = 999;
  assert.deepEqual(world.children(hero),[lamp]);
  world.step(3);
  world.get(hero,'stats').items.push('gem');
  assert.deepEqual(world.snapshot(),expected);
  assert.equal(world.spawn(),4);
});

test('rejecting a bad save does not change the live forest, IDs or component index',()=>{
  const world = createWorld(), a = world.spawn({alpha:1}), b = world.spawn({beta:2},{parent:a});
  const good = world.snapshot();
  for (const corrupt of [
    s=>s.tick=-1, s=>s.version=2, s=>s.nextId=b, s=>s.entities[1].id=a,
    s=>s.entities[1].id=1.5, s=>s.entities[0].parent=b, s=>s.entities[1].parent=0,
    s=>s.entities[1].components.beta=Infinity, s=>s.entities[0].components={bad:[undefined]},
  ]) {
    const bad = structuredClone(good);
    corrupt(bad);
    assert.throws(()=>world.restore(bad));
    assert.deepEqual(world.snapshot(),good);
    assert.deepEqual(world.query('beta'),[b]);
  }
});

test('lossy or unsafe component writes fail without changing IDs or existing values',()=>{
  const world = createWorld(), id = world.spawn({health:10});
  const loop = {};
  loop.self = loop;
  let read = false;
  for (const value of [NaN,undefined,1n,()=>{},new Date(),Array(4),loop,Symbol('x'),
    {get x(){read=true;}}, JSON.parse('{"__proto__":{"danger":1}}')]) {
    assert.throws(()=>world.spawn({bad:value}));
    assert.throws(()=>world.set(id,'health',value));
    assert.equal(world.get(id,'health'),10);
  }
  assert.equal(read,false);
  assert.throws(()=>world.spawn({'':1}));
  assert.throws(()=>world.set(id,'constructor',0));
  assert.equal(world.spawn(),2);
  world.set(id,'inventory',[]);
  world.get(id,'inventory').push(undefined);
  assert.throws(()=>world.snapshot());
});

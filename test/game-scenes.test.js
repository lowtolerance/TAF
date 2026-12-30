import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '@lowtolerance/taf/game';

function adventure() {
  return createGame({
    prefabs:{
      pilot:{prefab:'person',components:{persistent:'leader'},children:[{components:{gear:'rope'}}]},
      person:{components:{hp:5},children:[{components:{gear:'lamp'}}]},
    },
    scenes:{
      pier:{entities:[{prefab:'pilot'},{prefab:'person'}]},
      hold:{entities:[{components:{crate:true}}]},
    },
  });
}

test('persistent roots travel with descendants, identity, tick and installed systems',()=>{
  const game = adventure(), {world} = game;
  world.system('damage',(w,n)=>{
    for (const id of w.query('hp')) w.set(id,'hp',w.get(id,'hp')-n);
  });
  game.enter('pier');
  const [hero,other] = world.query('hp');
  const gear = world.children(hero);
  assert.deepEqual(gear.map(id=>world.get(id,'gear')),['lamp','rope']);
  game.step(1);
  game.enter('hold');
  assert.equal(world.has(other),false);
  assert.deepEqual(world.children(hero),gear);
  assert.equal(world.size,4);
  game.leave();
  assert.equal(game.scene,null);
  assert.equal(world.size,3);
  game.enter('pier');
  game.step(2);
  assert.equal(world.tick,2);
  assert.deepEqual(world.query('persistent'),[hero]);
  assert.deepEqual(world.query('hp').map(id=>world.get(id,'hp')),[2,3]);
});

test('definitions and spawned trees are detached, overrides replace components, worlds are independent',()=>{
  const spec = {components:{stats:{x:3,y:4}},children:[{components:{item:[]}}]};
  const game = createGame({prefabs:{base:spec}}), {world} = game;
  spec.components.stats.x = 7;
  const a = game.spawn({prefab:'base'});
  const b = game.spawn({prefab:'base',components:{stats:{x:9}}},{parent:a});
  assert.deepEqual(world.get(a,'stats'),{x:3,y:4});
  assert.deepEqual(world.get(b,'stats'),{x:9});
  const [one,two] = world.query('item');
  world.get(one,'item').push(1);
  assert.deepEqual(world.get(two,'item'),[]);
  assert.equal(adventure().world.size,0);
  world.destroy(a);
  assert.equal(world.size,0);
});

test('preload deduplicates, retries bad data and never auto-enters',async ()=>{
  const game = adventure();
  game.enter('pier');
  const before = game.snapshot();
  await assert.rejects(game.preload('cave',()=>({entities:[{prefab:'missing'}]})),/Unknown prefab/);
  assert.throws(()=>game.enter('cave'),/not loaded/);
  const load = game.preload('cave',async name=>({entities:[{components:{room:name}}]}));
  assert.equal(game.preload('cave',()=>assert.fail()),load);
  await load;
  assert.deepEqual(game.snapshot(),before);
  game.enter('cave');
  assert.equal(game.world.get(game.world.query('room')[0],'room'),'cave');
});

test('paused JSON saves resume in an independent game and invalid restores are atomic',()=>{
  const game = adventure();
  game.enter('pier');
  game.pause();
  game.step();
  const save = JSON.parse(JSON.stringify(game.snapshot()));
  const other = adventure();
  other.restore(save);
  other.step();
  assert.equal(other.world.tick,0);
  assert.deepEqual(other.snapshot(),save);
  other.resume();
  other.step();
  assert.equal(other.world.tick,1);
  const before = other.snapshot();
  for (const bad of [{...save,version:2},{...save,scene:'missing'},{...save,paused:1},
      {...save,world:{...save.world,nextId:1}}]) {
    assert.throws(()=>other.restore(bad));
    assert.deepEqual(other.snapshot(),before);
  }
});

test('transitions reject partial steps and failed spawns leave the current scene intact',()=>{
  const game = adventure();
  game.enter('pier');
  game.world.system('trap',()=>{
    assert.throws(()=>game.enter('hold'),/between steps/);
    assert.throws(()=>game.pause(),/between steps/);
  });
  game.step();
  const save = game.snapshot();
  save.world.nextId = Number.MAX_SAFE_INTEGER;
  game.restore(save);
  assert.throws(()=>game.enter('hold'),/limit/);
  assert.deepEqual(game.snapshot(),save);
});

test('reject malformed, cyclic and explosively branching prefab graphs before allocation',()=>{
  assert.throws(()=>createGame({prefabs:{a:{children:[{prefab:'b'}]},b:{prefab:'a'}}}),/cycle/);
  assert.throws(()=>createGame({scenes:{a:{entity:[]}}}),/field/);
  const item = {components:{persistent:'only'}};
  assert.throws(()=>createGame({scenes:{a:{entities:[item,item]}}}),/Duplicate persistent/);
  const prefabs = {p0:{}};
  for (let i=1;i<14;i++) prefabs['p'+i]={children:Array(2).fill({prefab:'p'+(i-1)})};
  assert.throws(()=>createGame({prefabs}),/expansion/);
  const game = adventure();
  assert.throws(()=>game.spawn({children:[{prefab:'pilot'},{prefab:'missing'}]}));
  assert.equal(game.world.size,0);
});

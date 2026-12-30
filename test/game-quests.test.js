import test from 'node:test';
import assert from 'node:assert/strict';
import {createQuests} from '@lowtolerance/taf/game/quests';
import {createWorld} from '@lowtolerance/taf/game';

const needs=(...requires)=>({requires,objectives:{ore:1}});
const catalog={
  forge:needs('north','south'),
  north:{objectives:{ore:2,coal:1}},
  south:needs(),
};
const wire=data=>JSON.parse(JSON.stringify(data));

test('shared quest events fan out once and do not credit future prerequisites',()=>{
  const q=createQuests(catalog);
  const empty=q.start();
  assert.equal(q.status(empty,'north'),'available');
  assert.equal(q.status(empty,'forge'),'locked');
  assert.throws(()=>q.accept(empty,'forge'));
  assert.equal(q.trigger(empty,'ore'),empty);
  const log=q.accept(q.accept(empty,'north'),'south');
  assert.throws(()=>q.accept(log,'north'));
  const mined=q.trigger(log,'ore');
  assert.equal(q.status(mined,'north'),'active');
  assert.equal(q.status(mined,'south'),'complete');
  assert.equal(q.status(mined,'forge'),'locked');
  const full=q.trigger(q.trigger(mined,'coal'),'ore',6);
  assert.equal(q.status(full,'forge'),'available');
  assert.deepEqual(q.objectives(full,'forge'),[{event:'ore',count:0,goal:1}]);
  assert.deepEqual(q.objectives(full,'north'),[
    {event:'ore',count:2,goal:2},{event:'coal',count:1,goal:1},
  ]);
  assert.equal(q.trigger(full,'ore'),full);
  assert.equal(q.trigger(full,'unrelated'),full);
  assert.throws(()=>q.accept(full,'south'));
  const accepted=q.accept(q.restore(wire(full)),'forge');
  assert.equal(q.status(accepted,'forge'),'active');
  assert.equal(q.status(q.trigger(accepted,'ore'),'forge'),'complete');
  assert.equal(q.status(empty,'south'),'available');
  assert.equal(log.progress.north.ore,0);
  assert.throws(()=>{mined.progress.north.ore=7;});
});

test('quest saves resume in the ECS with the same objective counts',()=>{
  const q=createQuests(catalog);
  function install() {
    const world=createWorld();
    world.system('harvest',(w,event)=>{
      for (const id of w.query('log')) w.set(id,'log',q.trigger(w.get(id,'log'),event));
    });
    return world;
  }
  const first=install(),second=install();
  const player=first.spawn({log:q.accept(q.start(),'north')});
  first.step('ore');
  second.restore(wire(first.snapshot()));
  for (const game of [first,second]) {
    game.step('coal');
    game.step('ore');
    assert.equal(q.status(game.get(player,'log'),'north'),'complete');
  }
  assert.deepEqual(first.snapshot(),second.snapshot());
});

test('quest catalogs reject missing, duplicate or cyclic prerequisites before play',()=>{
  for (const defs of [{},null,{a:needs('a')},{a:needs('b')},{a:needs('b'),b:needs('a')},
    {a:needs(),b:needs('a','a')},{a:needs(),b:needs('c'),c:needs('a','b')},
    {a:{objectives:{}}},{a:{objectives:{ore:0}}},{a:{objectives:{ore:1.1}}},
    {a:{...needs(),when:'no'}},{a:{objectives:[]}},
    Object.fromEntries(Array.from({length:257},(_,i)=>['n'+i,needs()]))]) {
    assert.throws(()=>createQuests(defs));
  }
  const defs=wire(catalog),q=createQuests(defs);
  defs.north.objectives.ore=0;
  assert.equal(q.objectives(q.start(),'north')[0].goal,2);
  assert.throws(()=>q.status(q.start(),'toString'));
  assert.throws(()=>q.accept(q.start(),'missing'));
  for (const n of [0,NaN,-1,1.5,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>q.trigger(q.start(),'ore',n));
});

test('quest logs validate objective limits and prerequisites at restoration',()=>{
  const q=createQuests(catalog);
  for (const progress of [{forge:{ore:0}},{extra:{}},{north:{ore:1}},
    {north:{ore:2,coal:0},south:{ore:1},forge:{ore:0}},
    {south:{ore:0,other:0}},{south:{ore:-1}},{south:{ore:1.5}},{south:{ore:2}}]) {
    assert.throws(()=>q.restore({version:1,progress}));
  }
  const strict=createQuests({south:{objectives:{ore:2}}});
  const saved=strict.trigger(strict.accept(strict.start(),'south'),'ore',2);
  assert.throws(()=>q.restore(saved));
  let called=false;
  assert.throws(()=>q.restore({version:1,get progress(){called=true;return {};}}));
  assert.equal(called,false);
});

test('large event amounts saturate exactly, even when the sum exceeds safe integers',()=>{
  const max=Number.MAX_SAFE_INTEGER;
  const q=createQuests({haul:{objectives:{fish:max}}});
  const half=q.trigger(q.accept(q.start(),'haul'),'fish',max-1);
  const full=q.trigger(half,'fish',max);
  assert.equal(full.progress.haul.fish,max);
  assert.equal(q.status(full,'haul'),'complete');
});

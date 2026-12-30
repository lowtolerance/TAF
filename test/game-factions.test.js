import test from 'node:test';
import assert from 'node:assert/strict';
import {createFactions} from '@lowtolerance/taf/game/factions';

const ids=['forge','fleet','wolves'];
const wire=data=>JSON.parse(JSON.stringify(data));

test('faction reputation changes at both inclusive thresholds and saturates at both extremes',()=>{
  const f=createFactions(ids),start=f.start();
  for (const [amount,result,label] of [
    [-Number.MAX_SAFE_INTEGER,-100,'hostile'],[-25,-25,'hostile'],[-24,-24,'neutral'],
    [24,24,'neutral'],[25,25,'allied'],[Number.MAX_SAFE_INTEGER,100,'allied'],
  ]) {
    const record=f.adjust(start,'forge',amount);
    assert.equal(f.score(record,'forge'),result);
    assert.equal(f.stance(record,'forge'),label);
    assert.equal(f.score(record,'fleet'),0);
    assert.throws(()=>{record.scores.forge=2;});
  }
  const full=f.adjust(start,'forge',100);
  assert.equal(f.adjust(full,'forge',15),full);
  assert.equal(f.score(start,'forge'),0);
  const custom=createFactions(ids,{hostileAt:-5,alliedAt:15});
  assert.equal(custom.stance(custom.adjust(start,'forge',15),'forge'),'allied');
  assert.equal(custom.stance(custom.adjust(start,'forge',-5),'forge'),'hostile');
});

test('bilateral treaties survive serialization, can be withdrawn, and do not change personal standing',()=>{
  const f=createFactions(ids),first=f.adjust(f.start(),'forge',-70);
  const friends=f.relate(first,'fleet','forge','allied');
  const enemies=f.relate(friends,'wolves','fleet','hostile');
  const restored=f.restore(wire(enemies));
  assert.equal(f.relation(restored,'fleet','wolves'),'hostile');
  assert.equal(f.relation(restored,'forge','fleet'),'allied');
  assert.equal(f.relation(restored,'forge','wolves'),'neutral');
  assert.equal(f.relation(restored,'forge','forge'),'allied');
  assert.equal(f.stance(restored,'forge'),'hostile');
  assert.equal(f.relate(restored,'forge','fleet','allied'),restored);
  assert.deepEqual(f.relate(restored,'fleet','wolves','neutral'),friends);
  assert.deepEqual(f.relate(friends,'forge','fleet','neutral'),first);
  assert.equal(f.relation(first,'fleet','forge'),'neutral');
  assert.throws(()=>{restored.relations['fleet|forge']='hostile';});
});

test('rosters and reputation commands reject unknown or ambiguous identities and invalid points',()=>{
  for (const list of [[],[1],['a','a'],['a|b'],['__proto__'],['constructor'],['x y'],
    Array.from({length:65},(_,i)=>String(i))]) assert.throws(()=>createFactions(list));
  for (const options of [{alliedAt:0},{hostileAt:1},{alliedAt:101},{hostileAt:-101},{hostileAt:-2.2},{other:true}])
    assert.throws(()=>createFactions(ids,options));
  const input=[...ids],f=createFactions(input),start=f.start();
  input.pop();
  assert.equal(f.score(start,'wolves'),0);
  for (const n of [1.2,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>f.adjust(start,'fleet',n));
  assert.throws(()=>f.adjust(start,'missing',1));
  assert.throws(()=>f.score(start,'toString'));
  assert.throws(()=>f.relate(start,'forge','fleet','bad'));
  assert.throws(()=>f.relate(start,'forge','forge','hostile'));
  assert.throws(()=>f.relation(start,'unknown','unknown'));
});

test('faction restoration rejects invalid or reversed treaty keys and missing scores',()=>{
  const f=createFactions(ids),start=f.start();
  for (const relations of [{'forge|fleet':'allied'},{'fleet|forge':'neutral'},{'fleet|unknown':'hostile'},
    {'fleet|forge|x':'allied'},{'fleet|fleet':'hostile'},{fleet:'hostile'},[]])
    assert.throws(()=>f.restore({...start,relations}));
  for (const scores of [{fleet:0},{...start.scores,wolves:101},{...start.scores,wolves:0.5},{...start.scores,new:0}])
    assert.throws(()=>f.restore({...start,scores}));
  const wireCopy=wire(start),restored=f.restore(wireCopy);
  wireCopy.scores.forge=30;
  assert.equal(restored.scores.forge,0);
  assert.throws(()=>createFactions(['forge']).restore(start));
});

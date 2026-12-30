import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInventory,inventoryCount} from '@lowtolerance/taf/game/inventory';
import {createWorkshop} from '@lowtolerance/taf/game/crafting';

const recipe={ingredients:{ore:2},products:{blade:1}};
const forge=createWorkshop({cast:recipe,temper:{...recipe,ticks:4}});
const open=(slots=3)=>forge.open(createInventory({containers:{bag:slots},items:{ore:{stack:6},blade:{}},stock:{bag:{ore:4}}}));
const units=(s,id)=>inventoryCount(s.inventory,'bag',id);

test('instant crafting accounts for the space freed by consuming ingredients',()=>{
  const s=open(1);
  assert.equal(forge.start(s,'bag','cast'),null);
  assert.equal(forge.start(s,'bag','cast',3),null);
  assert.equal(forge.start(s,'bag','temper',2),null);
  assert.equal(units(s,'ore'),4);
  const made=forge.start(open(),'bag','cast',2);
  assert.equal(units(made,'blade'),2);
  assert.equal(units(made,'ore'),0);
  assert.equal(made.job,null);
});

test('a timed batch reserves ingredients once, can refund or finish across a save',()=>{
  const s=open(),job=forge.start(s,'bag','temper',2);
  assert.equal(job.job.remaining,8);
  assert.equal(units(job,'ore'),0);
  assert.equal(forge.start(job,'bag','cast'),null);
  assert.deepEqual(forge.cancel(job),s);
  const saved=forge.restore(JSON.parse(JSON.stringify(forge.advance(job,7))));
  assert.equal(forge.collect(saved),null);
  const done=forge.advance(saved,12);
  assert.equal(forge.cancel(done),null);
  const result=forge.collect(done);
  assert.equal(units(result,'blade'),2);
  assert.equal(forge.collect(result),null);
  assert.ok(Object.isFrozen(result));
});

test('restore rejects a reserved batch without space to deliver or refund',()=>{
  const s=forge.start(open(),'bag','temper');
  for (const stock of [{ore:2},{blade:1}]) {
    const snapshot=JSON.parse(JSON.stringify(s));
    snapshot.inventory.containers.bag=1;
    snapshot.inventory.stock.bag=stock;
    assert.throws(()=>forge.restore(snapshot),/Invalid crafting data/);
  }
});

test('recipe books and production saves reject malformed amounts, IDs and clocks',()=>{
  const s=open();
  for (const n of [0,-2,1.5,Number.MAX_SAFE_INTEGER]) assert.throws(()=>forge.start(s,'bag','cast',n));
  assert.throws(()=>createWorkshop({cast:{...recipe,products:{blade:0}}}));
  assert.throws(()=>forge.start(s,'bag','toString'));
  assert.throws(()=>forge.advance(s,-1));
  const job=forge.start(s,'bag','temper');
  for (const fix of [{count:0},{recipe:'cast'},{remaining:5},{remaining:-1},{extra:2}])
    assert.throws(()=>forge.restore({...job,job:{...job.job,...fix}}));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {regressions} from '../../scripts/load-budget.js';
import {exercise} from '../../scripts/caller-load.js';

test('multiple callers preserve order and coalesce burst updates with or without motion',async()=>{
  for (const mode of ['off','full']) {
    const report = await exercise({callers:12,sequential:4,burst:64,mode});
    assert.equal(report.sequentialMs.samples,48);
    assert.equal(report.burstMs.samples,768);
    assert.ok(report.coalesced>0);
    assert.ok(report.highWater<=64);
  }
});

test('a repeated p95 regression trips the matched baseline, a single outlier does not',()=>{
  const mock = times=>({schema:1,node:'mock',platform:'mock',arch:'mock',cpu:'mock',
    callers:10,sequential:100,burst:128,cols:80,rows:25,gc:true,
    runs:times.flatMap(p95=>['off','full'].map(mode=>({mode,sequentialMs:{p95:10},burstMs:{p95:mode==='off'?10:p95}})))});
  const baseline = mock([10,20,10]);
  assert.deepEqual(regressions(mock([11,11,30]),baseline),[]);
  const [failure] = regressions(mock([10,12,13]),baseline);
  assert.equal(failure.mode,'full');
  assert.equal(failure.phase,'burstMs');
  assert.throws(()=>regressions({...baseline,callers:12},baseline),/differs/);
  assert.throws(()=>regressions(mock([12]),baseline),/three/);
});

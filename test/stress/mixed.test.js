import test from 'node:test';
import assert from 'node:assert/strict';
import {mixedLoad} from '../../scripts/mixed-load.js';

test('200 callers drain overlapping chat, navigation, combat and spectator updates',async()=>{
  // Compress think times for CI. This checks accounting, never host speed.
  const report = await mixedLoad({cycles:2,seed:73,paced:false});
  assert.equal(report.callers,200);
  assert.equal(report.inputs,1960);
  const {menu,mail,chat,game,watch} = report.stats;
  assert.deepEqual([menu,mail,chat,game,watch].map(s=>s.callers),[40,40,40,60,20]);
  for (const [s,count] of [[menu,320],[mail,160],[chat,640],[game,840]]) {
    assert.equal(s.inputMs.samples,count);
    assert.equal(s.scheduledMs.samples,count);
    assert.ok(s.scheduledMs.p95>=s.inputMs.p95);
    assert.ok(s.inputMs.p99<=s.inputMs.max);
  }
  assert.equal(watch.inputMs,null);
  assert.equal(watch.feedMs.samples+watch.superseded,600);
  assert.equal(chat.feedMs.samples+chat.superseded,80);
  assert.ok(watch.feedMs.samples>=watch.callers);
  assert.ok(chat.feedMs.samples>=chat.callers);
  assert.ok(report.highWater<=18);
});

test('mixed workload bounds caller count, duration and seed before connecting',async()=>{
  for (const options of [{groups:21},{groups:0},{cycles:0},{cycles:11},{seed:-1},{seed:1.5}])
    await assert.rejects(mixedLoad(options),RangeError);
});

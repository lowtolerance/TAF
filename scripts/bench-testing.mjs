// Test runner workload. Compare each concurrent caller with the same
// interaction recorded in isolation. This measures SDK replay work, including
// validation and frame comparisons. It is not a network latency benchmark.
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
import {setImmediate as turn} from 'node:timers/promises';
import {recordApp,replayApp,assertAccessible,assertCleanCapture,assertCaptureBudget}
  from '@lowtolerance/taf/testing';
import harbor from '../examples/harbor/app.js';
import {checklist} from '../examples/checklist/app.js';

const {quick,debug=false} = parseArgs({options:{quick:{type:'boolean'},debug:{type:'boolean'}}}).values;
const callers = quick ? 8 : 200;
// Always record without debugging. Both modes must match the same startup,
// intermediate frames, exit, byte transcript and application result.
const fixtures = [];
for (const app of [harbor,checklist]) {
  for (const [profile,reducedMotion] of [['ansi',false],['ansi',true],['modern',false],['web',true]]) {
    const steps = app===harbor
      ? [{advance:6000},{key:'d'},{advance:900},{resize:[64,18]},{key:'q'}]
      : [{key:'down'},{key:'enter'},{resize:[60,18]},{key:'escape'}];
    const {capture,trace} = await recordApp(app,{profile,cols:64,rows:20,reducedMotion,steps,inspect:true});
    assertCleanCapture(capture);
    assert.ok(capture.exited);
    assertAccessible(capture,{
      motion:reducedMotion ? 'reduced' : 'full',
      actions:app===harbor ? ['D Night','Q Quit'] : ['Filter tasks','Task list','Task actions'],
    });
    if (app===harbor) assert.match(capture.text,/Dawn/);
    else assert.deepEqual(capture.result.map(task=>task.done),[true,true,false,false]);
    fixtures.push({app,trace,result:capture.result});
  }
}

async function batch() {
  let maxEvents = 0, droppedEvents = 0;
  const reports = await Promise.all(Array.from({length:callers},async (_,i)=>{
    const {app,trace,result} = fixtures[i%fixtures.length];
    const report = await replayApp(app,trace,{timeoutMs:60000,debug});
    assertCleanCapture(report);
    assert.equal(report.exited,true);
    assert.deepEqual(report.result,result);
    if (debug) {
      const d = report.debug;
      assert.equal(d.step,trace.steps.length);
      assert.equal(d.frames,report.diagnostics.flushes);
      assert.equal(d.closed,true);
      assert.equal(d.depth,0);
      assert.equal(d.subscriptions,0);
      assert.equal(d.transport.queueDepth,0);
      assert.ok(d.events.length>0 && d.events.length<=64);
      assert.equal(d.events[0].seq,d.dropped+1);
      assert.equal(d.events.at(-1).seq,d.dropped+d.events.length);
      maxEvents = Math.max(maxEvents,d.events.length);
      droppedEvents += d.dropped;
    } else assert.equal(report.debug,undefined);
    return report;
  }));
  const summary = assertCaptureBudget(reports,{
    overflows:0,blockedWrites:0,deferredFlushes:0,queueHighWater:1,
    flushes:callers*5,wireBytes:callers*32768,
  });
  return {debug,...(debug && {maxEvents,droppedEvents}),...summary};
}

for (let round=1;round<=(quick ? 1 : 5);round++) {
  const start = performance.now();
  const summary = await batch();
  const elapsedMs = Math.round(performance.now()-start);
  await turn();
  global.gc?.();
  const heapMiB = global.gc ? Math.round(process.memoryUsage().heapUsed/10485.76)/100 : undefined;
  console.log(JSON.stringify({round,elapsedMs,heapMiB,...summary}));
}

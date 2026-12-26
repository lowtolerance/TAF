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

const {quick} = parseArgs({options:{quick:{type:'boolean'}}}).values;
const callers = quick ? 8 : 200;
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
    fixtures.push({app,trace});
  }
}

async function batch() {
  const reports = await Promise.all(Array.from({length:callers},async (_,i)=>{
    const {app,trace} = fixtures[i%fixtures.length];
    const report = await replayApp(app,trace,{timeoutMs:60000});
    assertCleanCapture(report);
    return report;
  }));
  return assertCaptureBudget(reports,{
    overflows:0,blockedWrites:0,deferredFlushes:0,queueHighWater:1,
    flushes:callers*5,wireBytes:callers*32768,
  });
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

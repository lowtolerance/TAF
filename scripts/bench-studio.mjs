// Synthetic Studio step previews and inspectors in one process. Live workers,
// compilers and actual network or terminal latency are outside this workload.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {assertAccessible,assertCaptureBudget,assertCleanCapture,captureApp,summarizeCaptures}
  from '@lowtolerance/taf/testing';
import studio from '../examples/studio/app.js';

const {quick} = parseArgs({options:{quick:{type:'boolean'}}}).values;
const callers = quick ? 4 : 200;
let active=0, peak=0;
async function run(ui) {
  peak = Math.max(peak,++active);
  try { return await studio(ui); }
  finally { active--; }
}

async function caller(i) {
  const profile = i%2 ? 'web' : 'ansi', reducedMotion = i%4>=2;
  // Swap quit and disconnect every four callers. Each profile and motion
  // combination visits both scenes in a full group of eight.
  const quit = i%8<4 ? profile==='web' : profile==='ansi';
  const night = quit!==reducedMotion;
  const steps = [
    ...(profile==='ansi' ? [{key:'c'}] : []),
    {key:'enter'},...(night ? [] : [{key:'enter'}]),
    {key:'3'},{resize:[40,14]},{key:'4'},{key:'5'},{key:'2'},{resize:[80,25]},
    ...(quit ? [{key:'3'},{key:'q'}] : []),
  ];
  const report = await captureApp(run,{profile,reducedMotion,cols:80,rows:25,steps,
    seed:42,inspect:true,timeoutMs:60000});
  assertCleanCapture(report);
  assertAccessible(report,{actions:['Studio views'],motion:reducedMotion?'reduced':'full'});
  assert.equal(report.exited,quit);
  assert.match(report.text,profile==='ansi'?/ANSI16 \/ CP437/:/Web RGB/);
  assert.match(report.text,night?/Night +\/ +Summit/:/Dawn +\/ +Summit/);
  assert.equal(report.text.includes('M Still'),!reducedMotion);
  if (quit) assert.match(report.text,/Panorama +38x10/);
  else assert.match(report.text,night?/Step 1 +\/ +enter/:/Step 2 +\/ +enter/);
  const {cols,rows,diagnostics,wireBase64} = report;
  return {profile,cols,rows,diagnostics,wireBase64};
}

async function batch() {
  const reports = await Promise.all(Array.from({length:callers},(_,i)=>caller(i)));
  assert.equal(peak,callers);
  assert.equal(active,0);
  const total = assertCaptureBudget(reports,{overflows:0,blockedWrites:0,deferredFlushes:0,
    queueHighWater:1,flushes:callers*12,wireBytes:callers/2*32768});
  const profiles = {};
  for (const profile of ['ansi','web']) {
    const {captures,flushes,wireBytes} = summarizeCaptures(reports.filter(r=>r.profile===profile));
    assert.equal(captures,callers/2);
    profiles[profile] = {captures,flushes,wireBytes};
  }
  return {...total,profiles};
}

const start = performance.now();
const result = await batch();
const elapsedMs = Math.round(performance.now()-start);
await turn();
global.gc?.();
const heapMiB = global.gc ? Math.round(process.memoryUsage().heapUsed/10485.76)/100 : undefined;
console.log(JSON.stringify({peak,active,elapsedMs,heapMiB,...result}));

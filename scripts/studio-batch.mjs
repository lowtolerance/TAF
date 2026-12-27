// Shared workload for the standalone gallery and the W9 paired diagnostic.
// Load all framework and application code from the checkout being measured.
import assert from 'node:assert/strict';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {setImmediate as turn} from 'node:timers/promises';

export function distribution(ms,detailed=true) {
  ms.sort((a,b)=>a-b);
  const rank=p=>ms[Math.ceil(ms.length*p)-1] ?? null;
  const result={count:ms.length,p95Ms:rank(.95),maxMs:ms.at(-1) ?? null};
  if (detailed) {
    result.p99Ms=rank(.99);
    result.over500ms=ms.filter(n=>n>500).length;
  }
  return result;
}

export async function studioBatch({root=new URL('../',import.meta.url),callers=200,diagnose=false,detailed=false}) {
  const {assertAccessible,assertCaptureBudget,assertCleanCapture,captureApp,summarizeCaptures}=
    await import(new URL('src/testing/index.js',root));
  const {default:studio}=await import(new URL('examples/studio/app.js',root));
  const {runCapture}=await import(new URL('src/testing/capture.js',root));
  const phases = new Map();

  // Observe the same flush boundary as the aggregate. Do not time the wait
  // for the entire cohort to settle, or retain caller input or screen data.
  function observe(profile,steps) {
    let count=0;
    return (_,index,{inputSamples,lastInputToFlushMs})=>{
      if (inputSamples!==count) {
        count++;
        assert.equal(inputSamples,count);
        const {key,resize}=steps[index-1];
        const action=resize ? 'resize' : ({c:'profile',enter:'replay',2:'preview',3:'tree',4:'trace',5:'stats'})[key];
        assert.ok(action);
        const phase=profile+'-'+action;
        if (!phases.has(phase)) phases.set(phase,[]);
        phases.get(phase).push(lastInputToFlushMs);
      }
      return steps[index];
    };
  }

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
    const options={profile,reducedMotion,cols:80,rows:25,steps,seed:42,inspect:true,timeoutMs:60000};
    const report = diagnose ? await runCapture(run,options,observe(profile,steps)) : await captureApp(run,options);
    assertCleanCapture(report);
    assertAccessible(report,{actions:['Studio views'],motion:reducedMotion?'reduced':'full'});
    assert.equal(report.exited,quit);
    // Only the final Q exits without another frame.
    assert.equal(report.diagnostics.inputSamples,steps.length-Number(quit));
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
    if (detailed) {
      const maxima=distribution(reports.map(r=>r.diagnostics.maxInputToFlushMs));
      assert.equal(maxima.p95Ms,total.p95CallerMaxMs);
      total.p99CallerMaxMs=maxima.p99Ms;
    }
    return {...total,profiles};
  }

  // Measure scheduling stalls separately. The session clock starts only
  // when the host dispatches an input, after any delay in reaching that turn.
  const lag = diagnose && monitorEventLoopDelay({resolution:5});
  if (lag) {
    lag.enable();
    await turn();
  }
  const start = performance.now();
  const result = await batch();
  const end = performance.now();
  const elapsedMs = Math.round(end-start);
  await turn();
  if (lag) {
    lag.disable();
    result.eventLoop={samples:lag.count,p95Ms:lag.count?lag.percentile(95)/1e6:null,
      maxMs:lag.count?lag.max/1e6:null};
    if (detailed) {
      result.startMs=start;
      result.endMs=end;
      result.eventLoop.p99Ms=lag.count?lag.percentile(99)/1e6:null;
    }
  }

  if (diagnose) {
    result.phases=Object.fromEntries([...phases].map(([phase,ms])=>[phase,distribution(ms,detailed)]));
    assert.equal(Object.values(result.phases).reduce((n,p)=>n+p.count,0),result.inputSamples);
    assert.equal(Math.max(...Object.values(result.phases).map(p=>p.maxMs)),result.maxInputToFlushMs);
    if (detailed) result.inputs=distribution([...phases.values()].flat());
  }
  return {peak,active,elapsedMs,...result};
}

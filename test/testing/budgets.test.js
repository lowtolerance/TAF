import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {assertCaptureBudget,assertCleanCapture,captureApp,createTestClock,summarizeCaptures}
  from '@lowtolerance/taf/testing';

async function echo(ui) {
  ui.screen.put(0,0,'Private text');
  ui.flush();
  const key = await ui.key(500);
  ui.screen.put(0,1,key.ch);
  ui.flush();
  return 'Private return value';
}

test('teardown checks run after cancellation, async cleanup and natural exit',async () => {
  const clock = createTestClock();
  const existing = clock.setTimeout(() => {},5000);
  const waiting = await captureApp(async ui => {
    const timer = clock.setTimeout(() => {},100);
    try { await ui.push(child => child.key(300)); }
    finally { await turn(); clock.clearTimeout(timer); }
  },{clock});
  assert.equal(waiting.exited,false);
  assertCleanCapture(waiting);
  assert.equal(waiting.lifecycle.timersBefore,1);
  assert.equal(waiting.lifecycle.timersAfter,1);
  clock.clearTimeout(existing);
  const done = await captureApp(echo,{profile:'ansi',steps:[{text:'ab'}]});
  assert.equal(done.exited,true);
  assert.equal(done.diagnostics.queueDepth,1); // Unused typeahead before disconnect.
  assertCleanCapture(done);
  await assert.rejects(captureApp(async ui => {
    try { await ui.key(); } finally { await turn(); throw Error('teardown failed'); }
  }),/teardown failed/);
});

test('a leaked test timer is detected even if a pre-existing timer fired',async () => {
  const clock = createTestClock();
  clock.setTimeout(() => {},10);
  let timer;
  const capture = await captureApp(async ui => {
    timer = clock.setTimeout(() => {},100);
    await ui.key(500);
  },{clock,steps:[{advance:10}]});
  assert.equal(capture.lifecycle.timersBefore,capture.lifecycle.timersAfter);
  assert.throws(() => assertCleanCapture(capture),{
    code:'TAF_CAPTURE_LIFECYCLE',failures:[{metric:'newTimers',actual:1,limit:0}],
  });
  clock.clearTimeout(timer);
});

test('resource and queue failures are structured without capturing caller data',async () => {
  const report = await captureApp(echo,{steps:[{key:'x'}]});
  const lifecycle = {...report.lifecycle,settled:false,reading:true,transportListeners:1,timersAfter:2};
  delete lifecycle.newTimers; // A custom clock has only total counts.
  const diagnostics = {...report.diagnostics,overflows:1};
  assert.throws(() => assertCleanCapture({...report,lifecycle,diagnostics}),error => {
    assert.equal(error.code,'TAF_CAPTURE_LIFECYCLE');
    assert.deepEqual(error.failures.map(f=>f.metric).sort(),
      ['newTimers','overflows','reading','settled','transportListeners']);
    assert.doesNotMatch(JSON.stringify(error),/Private/);
    return true;
  });
});

test('byte counts, flush totals and maximum queue depth cover mixed callers',async () => {
  const reports = await Promise.all(['ansi','modern','web'].map(profile =>
    captureApp(echo,{profile,cols:16,rows:3,steps:[{text:'abc'}]})));
  reports.forEach(assertCleanCapture);
  const bytes = reports.reduce((sum,r)=>sum+Buffer.from(r.wireBase64,'base64').length,0);
  assert.ok(bytes > 0);
  const summary = assertCaptureBudget(reports,{wireBytes:bytes,flushes:6,overflows:0,queueHighWater:2});
  assert.equal(summary.timedCaptures,3);
  assert.equal(summary.inputSamples,3);
  assert.equal(summary.queueHighWater,2);
  assert.equal(summary.wireBytes,bytes);
  assert.equal(summary.flushes,6);
  assert.doesNotMatch(JSON.stringify(summary),/Private/);
  assert.throws(() => assertCaptureBudget(reports,{wireBytes:bytes-1,flushes:5}),{
    code:'TAF_CAPTURE_BUDGET', failures:[
      {metric:'wireBytes',actual:bytes,limit:bytes-1},
      {metric:'flushes',actual:6,limit:5},
    ],
  });
});

test('relative budgets compare matched p95 caller maxima, excluding idle captures',async () => {
  const active = await captureApp(echo,{steps:[{key:'x'}]});
  const idle = await captureApp(echo);
  // Replace wall time with known values to make the boundary deterministic.
  const measured = ms => ({...active,diagnostics:{...active.diagnostics,maxInputToFlushMs:ms}});
  const batch = ms => [idle,measured(150),...Array.from({length:19},()=>measured(ms))];
  const baseline = JSON.parse(JSON.stringify(summarizeCaptures(batch(10))));
  assert.equal(baseline.captures,21);
  assert.equal(baseline.timedCaptures,20);
  assert.equal(baseline.p95CallerMaxMs,10);
  assert.equal(baseline.maxInputToFlushMs,150);
  const budget = {baseline,maxRegressionPct:10};
  assertCaptureBudget(batch(11).reverse(),budget);
  assert.throws(() => assertCaptureBudget(batch(12),budget),{
    code:'TAF_CAPTURE_BUDGET',failures:[{metric:'p95CallerMaxMs',actual:12,limit:11}],
  });
  assert.throws(() => assertCaptureBudget(batch(10),{maxInputToFlushMs:100}),/maxInputToFlushMs/);
  const mismatched = batch(10);
  mismatched[0] = {...idle,cols:45};
  assert.throws(() => assertCaptureBudget(mismatched,budget),/mix/);
  assert.throws(() => assertCaptureBudget(batch(10).slice(1),budget),/mix/);
});

test('missing samples, malformed limits and incomplete reports cannot pass a budget',async () => {
  const idle = await captureApp(echo);
  assert.equal(summarizeCaptures([idle]).p95CallerMaxMs,null);
  assert.throws(() => assertCaptureBudget([idle],{p95CallerMaxMs:100}),/requires input/);
  for (const limits of [{},{bytes:100},{flushes:NaN},{wireBytes:-1},{overflows:0.5},{maxRegressionPct:5}])
    assert.throws(() => assertCaptureBudget([idle],limits));
  assert.throws(() => assertCleanCapture({diagnostics:idle.diagnostics}),/lifecycle/);
  assert.throws(() => summarizeCaptures([]),/nonempty/);
  assert.throws(() => summarizeCaptures([{...idle,diagnostics:{}}]),/measurement/);
});

test('caller-scoped probes detect orphaned subscriptions and voices after actual teardown',async () => {
  const {createHub} = await import('@lowtolerance/taf/interop');
  const {createAudio} = await import('@lowtolerance/taf/audio');
  const {recordApp,replayApp} = await import('@lowtolerance/taf/testing');
  const hub = createHub();
  const voices = new Set();
  const adapter = {start:token=>voices.add(token),stop:token=>voices.delete(token)};
  const resources = {subscriptions:()=>hub.stats().subscriptions,voices:()=>voices.size};
  let port,audio;
  const open = scoped => async ui => {
    const signal = scoped ? ui.signal : undefined;
    port = hub.open({user:'test',app:'check',subscribe:['test.news.v1'],signal});
    port.subscribe('test.news.v1',()=>{});
    audio = createAudio({granted:true,consent:true,effects:true,adapter,assets:['click'],signal});
    assert.ok(audio.play('click').active);
    await ui.key();
  };
  const {capture,trace} = await recordApp(open(true),{resources});
  assertCleanCapture(capture);
  assert.deepEqual(capture.lifecycle.resources,{subscriptions:0,voices:0});
  assert.doesNotMatch(JSON.stringify(trace),/voices|subscriptions/);
  try {
    const leaked = await replayApp(open(false),trace,{resources});
    assert.throws(()=>assertCleanCapture(leaked),{
      code:'TAF_CAPTURE_LIFECYCLE',failures:[
        {metric:'resources.subscriptions',actual:1,limit:0},{metric:'resources.voices',actual:1,limit:0},
      ],
    });
  } finally { audio.dispose(); port.close(); }
  await assert.rejects(captureApp(()=>{}, {resources:{invalid:()=>NaN}}),/resource count/);
  await assert.rejects(captureApp(()=>{ throw Error('app failed'); },{resources:{bad:()=>NaN}}),/app failed/);
});

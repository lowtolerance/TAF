import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h, runView, Timeline} from '@lowtolerance/taf';
import {recordApp,replayApp,captureApp,assertAccessible,assertCleanCapture,createTestRandom,
  snapshotCapture,assertSnapshot} from '@lowtolerance/taf/testing';

const profiles = ['web','ansi','modern'];
const copy = value => JSON.parse(JSON.stringify(value));

function counter(ui) {
  let count = 0;
  return runView(ui,({exit}) => h('column',{},
    h('text',{},'Count '+count),
    h('button',{onActivate:()=>count++},'Add'),
    h('button',{onActivate:()=>exit(count)},'Done')),{pointer:true});
}

test('the same normalized tap, click and keyboard action agree across responsive callers',async () => {
  const options = {cols:24,rows:5,inspect:true,reducedMotion:true};
  const runs = await Promise.all(profiles.map(profile => recordApp(counter,{...options,profile,
    steps:[profile==='web' ? {tap:[11,1]} : profile==='ansi' ? {click:[11,1]} : {key:'enter'},
      {resize:[40,8]},{key:'tab'}]})));
  for (const {capture,trace} of runs) {
    assertCleanCapture(capture);
    assertAccessible(capture,{labels:['Count 1'],actions:['Add','Done'],focus:'Done',motion:'reduced'});
    assertSnapshot(snapshotCapture(runs[0].capture),snapshotCapture(capture));
    assert.equal(trace.checkpoints.length,4);
    assert.equal(trace.checkpoints[0].snapshot.cols,24);
    assert.equal(trace.checkpoints[2].snapshot.cols,40);
    assert.equal(trace.checkpoints[0].snapshot.wireBase64,undefined);
    const replayed = await replayApp(counter,copy(trace));
    assertCleanCapture(replayed);
    assert.equal(replayed.text,capture.text);
    assert.equal(replayed.wireBase64,capture.wireBase64);
  }
  await assert.rejects(recordApp(counter,{profile:'ansi',steps:[{tap:[0,0]}]}),/web profile/);
});

test('a response-driven recording stores only dispatched actions and detached visible checkpoints',async () => {
  const {capture,trace} = await recordApp(counter,{services:{token:'not in the trace'},inspect:true,
    next(snapshot,i) {
      const focused = snapshot.semantics.find(item=>item.focused);
      snapshot.runs[0][0] = -1;
      return {key:focused.label==='Add' && i ? 'tab' : 'enter'};
    }});
  assert.equal(capture.result,1);
  assert.deepEqual(trace.steps,[{key:'enter'},{key:'tab'},{key:'enter'}]);
  assert.doesNotMatch(JSON.stringify(trace),/result|services|not in the trace|inspector|diagnostics|token/);
  assert.equal((await replayApp(counter,trace)).result,1);
  await assert.rejects(recordApp(counter,{steps:[{key:'enter'}],next:()=>{}}),/either steps/);
  await assert.rejects(recordApp(counter,{next:async()=>undefined}),/synchronous/);
});

test('divergence reports the first transient change even if the final frame would match',async () => {
  const demo = middle => async ui => {
    for (const label of ['First',middle,'Last']) {
      ui.screen.clear();
      ui.screen.put(1,0,label);
      ui.flush();
      await ui.key();
    }
  };
  const {trace} = await recordApp(demo('a'),{steps:[{key:'a'},{key:'b'}]});
  await assert.rejects(replayApp(demo('b'),trace),error=>{
    assert.equal(error.code,'TAF_REPLAY');
    assert.equal(error.step,1);
    assert.equal(error.diff.changedCells,1);
    assert.equal(error.diff.cells[0].col,1);
    return true;
  });
  const exited = await recordApp(ui=>ui.flush());
  await assert.rejects(replayApp(ui=>{ ui.flush(); return ui.key(); },exited.trace),
    {code:'TAF_REPLAY',step:0,expectedExit:true,actualExit:false});
});

test('each caller gets an independent seeded sequence without replacing global random or grants',async () => {
  const original = Math.random;
  const app = async ui => {
    ui.screen.put(0,0,String(ui.services.random()));
    ui.flush();
    await ui.key();
    return ui.services.random();
  };
  const services = Object.freeze({token:'never serialized'});
  const [a,b,c] = await Promise.all([0,0,42].map(seed => recordApp(app,{services,seed,steps:[{key:'enter'}]})));
  assert.deepEqual(a.trace,b.trace);
  assert.notEqual(a.capture.text,c.capture.text);
  assert.equal(Math.random,original);
  assert.equal(a.capture.result,(await replayApp(app,copy(a.trace))).result);
  assert.ok(a.capture.text.startsWith(String(createTestRandom(0)())));
  await assert.rejects(captureApp(app,{seed:-1}),/seed/);
  await assert.rejects(recordApp(app,{seed:1,services:{random:original}}),/random service/);
});

test('logical advance drives real runView wakes, with independent motion and plain-mode policy',async () => {
  const spec = {id:'arrival',tracks:[{target:'title',property:'x',from:-4,to:0,durationMs:200}]};
  const app = ui=>runView(ui,()=>h(Timeline,{spec},h('text',{id:'title'},'ABCDEFGH')));
  await Promise.all(profiles.map(async profile=>{
    const settings = {cols:12,rows:1,inspect:true,profile};
    const {trace,capture} = await recordApp(app,{...settings,steps:[{advance:200}]});
    assert.equal(trace.checkpoints[0].snapshot.runs[0][1],'E');
    assert.equal(capture.inspector.motion.timelines[0].positionMs,200);
    assert.equal(capture.text.trim(),'ABCDEFGH');
    assertCleanCapture(capture);
    assertCleanCapture(await replayApp(app,trace));
    const still = await captureApp(app,{...settings,reducedMotion:true});
    assertAccessible(still,{motion:'reduced'});
    assert.equal(still.text,capture.text);
    assert.equal(still.diagnostics.flushes,1);
    assertCleanCapture(still);
  }));
  const plain = await recordApp(app,{profile:'ansi',plain:true,inspect:true});
  assertAccessible(plain.capture,{motion:'off'});
  await replayApp(app,plain.trace);
});

test('a manual screen after JSX does not retain the old focus, semantics or inspector',async () => {
  async function app(ui) {
    await runView(ui,({exit})=>h('button',{onActivate:()=>exit()},'Before'));
    ui.screen.clear();
    ui.screen.put(0,0,'After');
    ui.flush();
    await ui.key();
  }
  for (const profile of profiles) {
    const {capture,trace} = await recordApp(app,{profile,steps:[{key:'enter'}],inspect:true});
    assert.equal(trace.checkpoints[0].snapshot.semantics[0].label,'Before');
    assert.match(capture.text,/After/);
    assert.deepEqual(capture.semantics,[]);
    assert.equal(capture.inspector,undefined);
    await replayApp(app,trace);
  }
});

test('reject malformed or oversized recordings before calling the app and detect wire-only differences',async () => {
  const {trace} = await recordApp(counter,{profile:'ansi',steps:[{key:'enter'}]});
  let started = 0;
  for (const corrupt of [
    t=>t.schema=2, t=>t.options.services={}, t=>t.options.cols=0, t=>t.options.profile='custom',
    t=>t.steps[0]={text:'\x1b'}, t=>t.steps[0]={resize:[301,1]}, t=>t.checkpoints[0].exited=true,
    t=>t.checkpoints.pop(), t=>t.checkpoints[1].snapshot.runs[0][0]=1e9,
    t=>t.checkpoints[1].snapshot.wireBase64='invalid',t=>t.steps[0]={text:'a'.repeat(12*1024*1024)},
  ]) {
    const input = copy(trace);
    corrupt(input);
    await assert.rejects(replayApp(()=>started++,input));
  }
  assert.equal(started,0);
  trace.checkpoints[1].snapshot.wireBase64 = '';
  await assert.rejects(replayApp(counter,trace),error=>{
    assert.equal(error.code,'TAF_REPLAY');
    assert.equal(error.step,1);
    assert.equal(error.diff.wire.offset,0);
    return true;
  });
});

test('a newly failing action retains its original cause and reports the failing step',async () => {
  const {trace} = await recordApp(counter,{steps:[{key:'enter'}]});
  const fault = Error('unavailable');
  function broken(ui) {
    return runView(ui,()=>h('column',{},h('text',{},'Count 0'),
      h('button',{onActivate:()=>{ throw fault; }},'Add'),
      h('button',{},'Done')),{pointer:true});
  }
  await assert.rejects(replayApp(broken,trace),e=>e.code==='TAF_REPLAY' && e.step===1 && e.cause===fault);
});

import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createElement as h,runView,useState} from '@lowtolerance/taf';
import {assertCleanCapture,captureApp,recordApp,replayApp,snapshotCapture} from '@lowtolerance/taf/testing';
import {manifest,root} from '../../src/dev/project.js';

function Counter() {
  const [count,setCount] = useState(0);
  return h('button',{id:'private-id',onActivate:()=>setCount(c=>c+1)},'Private label '+count);
}
const counter = ui=>runView(ui,()=>h(Counter),{pointer:true});

test('debug correlates startup and inputs without changing W4 traces, frame goldens or byte transcripts',async ()=>{
  for (const profile of ['web','ansi','modern']) {
    const options = {profile,cols:30,rows:6,steps:[{key:'enter'},{resize:[32,8]}]};
    const plain = await recordApp(counter,options);
    const {trace,capture} = await recordApp(counter,{...options,debug:true});
    const replay = await replayApp(counter,trace,{debug:true});
    assert.deepEqual(plain.trace,trace);
    assert.ok(!('debug' in plain.capture));
    assert.ok(!('debug' in await replayApp(counter,trace)));
    for (const report of [capture,replay]) {
      assertCleanCapture(report);
      assert.equal(report.inspector.tree[0].label,'Counter');
      assert.equal(report.debug.schema,1);
      assert.equal(report.debug.step,2);
      assert.equal(report.debug.closed,true);
      assert.equal(report.debug.frames,3);
      const [component] = report.debug.components;
      assert.equal(component.name,'Counter');
      assert.ok(!('props' in component) && !('state' in component));
      const boundaries = report.debug.events.filter(e=>e.kind==='step' || e.kind==='input' || e.kind==='frame');
      assert.deepEqual(boundaries.map(e=>[e.step,e.phase ?? e.input ?? e.kind]),[
        [0,'begin'],[0,'frame'],[0,'settled'],
        [1,'begin'],[1,'enter'],[1,'frame'],[1,'settled'],
        [2,'begin'],[2,'resize'],[2,'frame'],[2,'settled'],
      ]);
      assert.doesNotMatch(JSON.stringify(report.debug),/private-id|Private label/);
      assert.deepEqual(snapshotCapture(plain.capture),snapshotCapture(report));
      assert.equal(plain.capture.wireBase64,report.wireBase64);
    }
    assert.notEqual(capture.debug,replay.debug);
  }
  await assert.rejects(captureApp(counter,{debug:'yes'}),/boolean debug/);
});

test('mismatches carry a bounded report through the first divergent step, including final wire checks',async ()=>{
  const demo = change => async ui=>{
    for (let i=0;i<3;i++) {
      ui.screen.put(0,0,i===change ? 'x' : 'y');
      ui.flush();
      await ui.key();
    }
  };
  const {trace} = await recordApp(demo(-1),{profile:'ansi',steps:[{key:'enter'},{key:'enter'}]});
  for (const step of [0,1,2]) {
    await assert.rejects(replayApp(demo(step),trace,{debug:true}),error=>{
      assert.equal(error.code,'TAF_REPLAY');
      assert.equal(error.step,step);
      assert.equal(error.diff.changedCells,1);
      assert.equal(error.debug.step,step);
      assert.equal(error.debug.closed,true);
      assert.ok(error.debug.events.every(e=>e.step<=step));
      return true;
    });
  }
  trace.checkpoints.at(-1).snapshot.wireBase64 = '';
  await assert.rejects(replayApp(demo(-1),trace,{debug:true}),error=>
    error.code==='TAF_REPLAY' && error.debug.step===2 && error.diff.wire.offset===0);
  const many = await captureApp(async ui=>{while (true) await ui.key();},
    {debug:true,steps:Array(50).fill({key:'a'})});
  assert.equal(many.debug.step,50);
  assert.equal(many.debug.events.length,64);
  assert.ok(many.debug.dropped>0);
  assert.equal(many.debug.events[0].seq,many.debug.dropped+1);
});

test('faults from simultaneous callers cannot mutate or reuse app-owned evidence',async ()=>{
  const fault = Object.freeze(Object.assign(Error('unavailable'),{code:'TAF_REPLAY',debug:'private value'}));
  const broken = async ui=>{ ui.flush(); await ui.key(); throw fault; };
  const steps = [{key:'enter'}];
  const {trace} = await recordApp(async ui=>{ ui.flush(); await ui.key(); },{steps});
  const errors = await Promise.allSettled([
    captureApp(broken,{steps,debug:true}),replayApp(broken,trace,{debug:true}),
  ]);
  for (const [i,{status,reason}] of errors.entries()) {
    assert.equal(status,'rejected');
    assert.equal(reason.code,i ? 'TAF_REPLAY' : 'TAF_CAPTURE');
    assert.equal(reason.cause,fault);
    assert.equal(reason.debug.step,1);
    assert.equal(reason.debug.closed,true);
    assert.doesNotMatch(JSON.stringify(reason.debug),/private value|unavailable/);
  }
  assert.notEqual(errors[0].reason.debug,errors[1].reason.debug);
  assert.equal(fault.debug,'private value');
  const teardown = Object.freeze(Error('cleanup failed'));
  await assert.rejects(captureApp(async ui=>{
    try { ui.flush(); await ui.key(); } finally { throw teardown; }
  },{debug:true}),e=>e.cause===teardown && e.debug.step===0 && e.debug.closed);
});

test('CLI reports a capture fault, formats metadata and detects a project SDK without debug',t=>{
  const cwd = mkdtempSync(join(tmpdir(),'taf capture '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:3}));
  writeFileSync(join(cwd,'app.mjs'),
    "export default async ui=>{ui.screen.put(0,0,'Private label');ui.flush();await ui.key();throw Error('fixture failure')}");
  const run = (...args)=>spawnSync(process.execPath,[join(root,manifest.bin.taf),'capture','app.mjs','--debug',...args],
    {cwd,encoding:'utf8',timeout:30000});
  const result = run('--key','enter','--json');
  assert.equal(result.status,1,result.stderr);
  const {ok,error} = JSON.parse(result.stdout);
  assert.equal(ok,false);
  assert.equal(error.code,'TAF_CAPTURE');
  assert.equal(error.debug.step,1);
  assert.equal(error.debug.closed,true);
  assert.match(error.message,/fixture failure/);
  assert.doesNotMatch(result.stdout,/Private label/);
  const human = run('--key','enter');
  assert.equal(human.status,1);
  assert.match(human.stderr,/TAF debug.*step 1/);
  assert.doesNotMatch(human.stderr,/Private label/);
  const peer = join(cwd,'node_modules','@lowtolerance','taf');
  mkdirSync(peer,{recursive:true});
  writeFileSync(join(peer,'package.json'),JSON.stringify({exports:{'./testing':'./testing.mjs'}}));
  writeFileSync(join(peer,'testing.mjs'),'export const captureApp = () => ({text:"incomplete"})');
  const stale = run('--json');
  assert.equal(stale.status,1);
  assert.match(JSON.parse(stale.stdout).error.message,/project SDK with debugging support/);
});

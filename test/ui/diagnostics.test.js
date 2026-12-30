import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h, runView } from '@lowtolerance/taf';
import { createViewDiagnostics } from '@lowtolerance/taf/ui/diagnostics';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

test('frame timings use only the recent window while totals survive wraparound', () => {
  for (const capacity of [0, -1, 1.5, 4097, Infinity, '20'])
    assert.throws(()=>createViewDiagnostics({capacity}),RangeError);
  const {onFrame,snapshot} = createViewDiagnostics({capacity:20});
  assert.deepEqual(snapshot(),{sampled:0,p95Ms:0,maxMs:0,frames:0,coalesced:0,yieldDue:0,
    started:0,active:0,completed:0,failed:0,cancelled:0});
  for (const durationMs of [NaN, Infinity, -1, 'SECRET']) onFrame({durationMs});
  onFrame({durationMs:500, yieldDue:true, coalesced:false, label:'SECRET'});
  const prior = snapshot();
  for (let n=20; n>0; n--) onFrame({durationMs:n, coalesced:n%2===0, yieldDue:false});
  const result = snapshot();
  assert.equal(prior.maxMs,500);
  assert.ok(Object.isFrozen(result));
  assert.deepEqual(result,{sampled:20,p95Ms:19,maxMs:20,frames:21,coalesced:10,yieldDue:1,
    started:0,active:0,completed:0,failed:0,cancelled:0});
  // Taking a snapshot must not sort the live ring or change the oldest sample.
  onFrame({durationMs:0.125, coalesced:false, yieldDue:false});
  assert.equal(snapshot().maxMs,19);
});

test('explicitly tracked parent and child preserve grants, input ownership and return values', async t => {
  const wire = new MemoryTransport({cells:true});
  const session = new TerminalSession(wire);
  t.after(()=>session.close());
  const stats = createViewDiagnostics({capacity:1}), other = createViewDiagnostics();
  const answer = {body:'PRIVATE'};
  const child = stats.track(ui=>{
    assert.equal(stats.snapshot().active,2);
    assert.deepEqual(ui.services,{});
    return runView(ui,({exit})=>h('button',{id:'PRIVATE',onActivate:()=>exit(answer)},'PRIVATE'),
      {onFrame:stats.onFrame});
  });
  const parent = stats.track(async ui=>{
    assert.equal(ui.services.token,'PRIVATE');
    const result = await ui.push(child);
    assert.equal(stats.snapshot().active,1);
    assert.equal(result,answer);
    return runView(ui,({exit})=>h('button',{onActivate:()=>exit(result)},'Return'),
      {onFrame:stats.onFrame});
  });
  const done = runApp(session,parent,{token:'PRIVATE'});
  wire.send({name:'enter'});
  wire.send({name:'enter'});
  assert.equal(await done,answer);
  const report = stats.snapshot();
  assert.equal(report.active,0);
  assert.equal(report.started,2);
  assert.equal(report.completed,2);
  assert.equal(report.sampled,1);
  assert.ok(report.frames>=2);
  assert.ok(Object.values(report).every(Number.isFinite));
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE/);
  assert.equal(session.reading,false);
  assert.equal(session.diagnostics,undefined);
  assert.equal(other.snapshot().started,0);
  assert.equal(other.snapshot().frames,0);
});

test('failures propagate unchanged and disconnects count as cancellation', async t => {
  const wire = new MemoryTransport();
  const session = new TerminalSession(wire);
  t.after(()=>session.close());
  const stats = createViewDiagnostics();
  const failure = Error('PRIVATE');
  await assert.rejects(runApp(session,stats.track(()=>{throw failure;})),error=>error===failure);
  assert.equal(stats.snapshot().failed,1);
  const done = runApp(session,stats.track(ui=>ui.push(stats.track(child=>child.key()))));
  assert.equal(stats.snapshot().active,2);
  wire.close();
  await assert.rejects(done,Disconnected);
  assert.deepEqual(stats.snapshot(),{frames:0,sampled:0,p95Ms:0,maxMs:0,coalesced:0,yieldDue:0,
    started:3,active:0,completed:0,failed:1,cancelled:2});
  assert.deepEqual(wire.eventNames(),[]);
});

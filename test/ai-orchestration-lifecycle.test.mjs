import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createInvocation} from '@lowtolerance/taf/host';
import {createOrchestrator} from '@lowtolerance/taf/ai/orchestration';

function fixture(t,workers,options={}) {
  const host=createInvocation({tenant:'board',user:'caller',app:'desk',generation:1});
  const grant=new AbortController();
  t.after(host.dispose);
  const pool=createOrchestrator({identity:host.identity,grant:grant.signal,workers,...options});
  t.after(pool.dispose);
  return {pool,host,grant};
}
const plan=(input,worker='desk')=>({input,steps:[{id:'first',worker}]});

test('scheduled, queued and running jobs share the budget, cancelled workers keep their slots until exit',async t=>{
  const gate=Promise.withResolvers(),starts=[];
  const {pool}=fixture(t,[{id:'desk',run:ctx=>{
    starts.push(ctx);
    return ctx.input==='hold' ? gate.promise : 'next';
  }}],{concurrency:2,maxJobs:3});
  const hold=pool.submit(plan('hold'));
  const queued=pool.submit(plan('second'));
  const later=pool.submit({...plan('later'),delayMs:60000});
  await turn();
  assert.deepEqual([hold,queued,later].map(j=>j.snapshot().status),['running','queued','scheduled']);
  assert.throws(()=>pool.submit(plan('overflow')),RangeError);
  hold.cancel();
  hold.cancel();
  assert.equal((await hold.done).status,'cancelled');
  assert.equal(starts[0].signal.aborted,true);
  const next=pool.submit(plan('third'));
  await turn();
  assert.equal(starts.length,1);
  later.cancel();
  assert.equal((await later.done).status,'cancelled');
  gate.resolve('obsolete reply');
  assert.deepEqual((await Promise.all([queued.done,next.done])).map(j=>j.status),['succeeded','succeeded']);
  assert.deepEqual(starts.map(c=>c.input),['hold','second','third']);
  assert.deepEqual(hold.snapshot(),await hold.done);
  assert.ok(!('output' in hold.snapshot().steps[0]));
});

test('a full dispatch round gives each runnable plan one turn before its next independent step',async t=>{
  const starts=[];
  const {pool}=fixture(t,['desk','copy','edit'].map(id=>({id,run:ctx=>{
    starts.push(ctx.input+ctx.step);
    return 'ok';
  }})),{concurrency:1});
  const jobs=['A','B','C'].map(input=>pool.submit({
    input,steps:['desk','copy','edit'].map((worker,i)=>({id:'s'+i,worker}))
  }));
  assert.ok((await Promise.all(jobs.map(j=>j.done))).every(s=>s.status==='succeeded'));
  assert.deepEqual(starts,['As0','Bs0','Cs0','As1','Bs1','Cs1','As2','Bs2','Cs2']);
});

test('a blocked worker does not hold the other slots, and total running workers stay bounded',async t=>{
  const gates=[Promise.withResolvers(),Promise.withResolvers()], order=[];
  const {pool}=fixture(t,['desk','copy','edit'].map(id=>({id,run:ctx=>{
    order.push(ctx.input);
    return gates[order.length-1]?.promise??'ok';
  }})),{concurrency:2});
  const jobs=[plan('A'),plan('B'),plan('C','copy'),plan('D','edit')].map(pool.submit);
  await turn();
  assert.deepEqual(order,['A','C']);
  gates[1].resolve('ok');
  await turn();
  assert.deepEqual(order,['A','C','D']);
  gates[0].resolve('ok');
  assert.ok((await Promise.all(jobs.map(j=>j.done))).every(s=>s.status==='succeeded'));
  assert.deepEqual(order,['A','C','D','B']);
});

for (const revocation of ['identity','grant','dispose']) {
  test(revocation+' revocation cancels every active and future run and redacts retained output',async t=>{
    t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
    const gate=Promise.withResolvers(), starts=[];
    const {pool,host,grant}=fixture(t,[{id:'desk',run:ctx=>{
      starts.push(ctx);
      return ctx.input==='done' ? 'private' : gate.promise;
    }}]);
    const prior=pool.submit(plan('done'));
    assert.equal((await prior.done).steps[0].output,'private');
    const jobs=[pool.submit(plan('hold')),pool.submit(plan('queued')),
      pool.submit({...plan('later'),delayMs:20,repeat:{count:3,everyMs:5}})];
    await turn();
    if (revocation==='identity') host.dispose();
    if (revocation==='grant') grant.abort();
    if (revocation==='dispose') pool.dispose();
    assert.ok(pool.signal.aborted && starts[1].signal.aborted);
    assert.throws(()=>pool.submit(plan('late')),{name:'AbortError'});
    assert.ok((await Promise.all(jobs.map(j=>j.done))).every(s=>s.status==='cancelled'));
    gate.reject(Error('late rejected promise'));
    t.mock.timers.tick(60000);
    await turn();
    assert.deepEqual(starts.map(c=>c.input),['done','hold']);
    for (const job of [prior,...jobs]) assert.ok(job.snapshot().steps.every(s=>!('output' in s)));
  });
}

test('a worker can revoke its grant synchronously before a sibling or a queued job starts',async t=>{
  const starts=[];
  const {pool,grant}=fixture(t,['desk','copy'].map(id=>({id,run:ctx=>{
    starts.push(ctx.input+id);
    grant.abort();
    return 'too late';
  }})));
  const first=pool.submit({input:'A',steps:[{id:'a',worker:'desk'},{id:'b',worker:'copy'}]});
  const second=pool.submit(plan('B','copy'));
  assert.deepEqual((await Promise.all([first.done,second.done])).map(s=>s.status),['cancelled','cancelled']);
  assert.deepEqual(starts,['Adesk']);
  assert.ok(first.snapshot().steps.every(s=>s.status==='cancelled' && !('output' in s)));
});

test('plan cancellation before dispatch survives an earlier listener stopping abort event propagation',async t=>{
  const controller=new AbortController(), starts=[];
  controller.signal.addEventListener('abort',event=>event.stopImmediatePropagation());
  const {pool}=fixture(t,[{id:'desk',run:ctx=>{starts.push(ctx.input);return 'ok';}}]);
  const job=pool.submit({...plan('cancel'),signal:controller.signal});
  controller.abort();
  assert.equal((await job.done).status,'cancelled');
  assert.throws(()=>pool.submit({...plan('stale'),signal:controller.signal}),{name:'AbortError'});
  assert.equal((await pool.submit(plan('active')).done).status,'succeeded');
  assert.deepEqual(starts,['active']);
});

test('deadlines include time waiting for a slot and reject late results without oversubscribing',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
  const gate=Promise.withResolvers(), starts=[];
  const {pool}=fixture(t,['desk','copy'].map(id=>({id,run:ctx=>{
    starts.push(ctx);
    return ctx.input==='hold' ? gate.promise : 'ok';
  }})),{concurrency:1,timeoutMs:60000});
  const hold=pool.submit(plan('hold'));
  const wait=pool.submit(plan('waiting','copy'));
  await turn();
  t.mock.timers.tick(60000);
  assert.deepEqual([hold,wait].map(j=>j.snapshot().status),['timed-out','timed-out']);
  assert.equal(starts[0].signal.aborted,true);
  assert.equal((await hold.done).steps[0].status,'timed-out');
  assert.equal((await wait.done).steps[0].status,'cancelled');
  const fresh=pool.submit(plan('fresh','copy'));
  await turn();
  assert.equal(starts.length,1);
  gate.resolve('too late');
  assert.equal((await fresh.done).steps[0].output,'ok');
  assert.deepEqual(starts.map(c=>c.input),['hold','fresh']);
  assert.deepEqual(hold.snapshot(),await hold.done);
});

test('immutable queued plans and bindings survive source mutation and sibling execution',async t=>{
  const gate=Promise.withResolvers(),contexts=[],receivers=[];
  const workers=[{id:'desk',run(ctx){
    contexts.push(ctx);
    receivers.push(this);
    return ctx.input==='hold' ? gate.promise : ctx.step==='first' ? ctx.input : ctx.results.first+'!';
  }}];
  const {pool}=fixture(t,workers);
  const hold=pool.submit(plan('hold'));
  const source=plan('draft');
  source.steps.push({id:'second',worker:'desk',needs:['first']});
  const job=pool.submit(source);
  const before=job.snapshot();
  source.input='changed';
  source.steps[1].needs[0]='unknown';
  source.steps[0].id='new';
  source.steps.length=0;
  workers[0].run=assert.fail;
  gate.resolve('ok');
  await hold.done;
  const after=await job.done;
  assert.deepEqual(after.steps.map(s=>s.output),['draft','draft!']);
  assert.deepEqual(before.steps.map(s=>s.status),['waiting','waiting']);
  assert.equal(before.status,'queued');
  assert.ok([before,after].every(s=>Object.isFrozen(s) && Object.isFrozen(s.steps) && s.steps.every(Object.isFrozen)));
  assert.ok(contexts.every(c=>Object.isFrozen(c) && Object.isFrozen(c.results) && Object.isFrozen(c.identity)));
  assert.ok(receivers.every(value=>value===undefined));
});

test('a synchronous worker that runs past the deadline cannot publish before the timer fires',async t=>{
  // Advance the wall clock, leaving the timer callback pending until the event loop can run.
  t.mock.timers.enable({apis:['Date'],now:1000});
  const starts=[];
  const {pool}=fixture(t,[{id:'desk',run:ctx=>{
    starts.push(ctx.input);
    t.mock.timers.tick(60001);
    return 'expired';
  }}],{timeoutMs:60000,concurrency:1});
  const first=pool.submit(plan('work'));
  const queued=pool.submit(plan('queued'));
  assert.equal((await first.done).status,'timed-out');
  assert.equal((await queued.done).status,'timed-out');
  assert.deepEqual(starts,['work']);
  assert.ok(!('output' in first.snapshot().steps[0]));
});

test('aborting a running plan clears partial results, stops repeats and leaves sibling jobs live',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
  const stop=new AbortController(), starts=[];
  const {pool}=fixture(t,[{id:'desk',run:ctx=>{
    starts.push(ctx.step);
    if (ctx.step==='second') stop.abort();
    return 'partial';
  }}]);
  const source=plan('work');
  source.steps.push({id:'second',worker:'desk',needs:['first']});
  const job=pool.submit({...source,signal:stop.signal,repeat:{everyMs:1,count:3}});
  assert.equal((await job.done).status,'cancelled');
  t.mock.timers.tick(100);
  await turn();
  assert.deepEqual(starts,['first','second']);
  assert.ok(job.snapshot().steps.every(s=>!('output' in s)));
  assert.equal((await pool.submit(plan('other')).done).status,'succeeded');
});

test('revoking during plan capture cannot leave a scheduled job after shutdown',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
  const starts=[];
  const {pool,grant}=fixture(t,[{id:'desk',run:ctx=>{starts.push(ctx.input);return 'ok';}}]);
  const job=pool.submit({...plan('prior'),delayMs:60});
  assert.throws(()=>pool.submit({...plan('next'),get delayMs(){grant.abort();return 30;}}),{name:'AbortError'});
  assert.equal((await job.done).status,'cancelled');
  t.mock.timers.tick(100);
  await turn();
  assert.ok(pool.signal.aborted);
  assert.deepEqual(starts,[]);
});

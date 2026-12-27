import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import test from 'node:test';
import {createStudioPreviews} from '../../examples/studio/previews.js';

const signal=new AbortController().signal;
const allow=()=>{};
const never=()=>assert.fail('Withdrawn preview started');
const idle={running:0,queued:0,closed:false};

test('Studio admits live and capture in one FIFO with one place per owner and a bounded wait list',async()=>{
  const queue=createStudioPreviews({previewConcurrency:1,maxPreviewQueued:2});
  const first=Promise.withResolvers(), next=Promise.withResolvers(), order=[];
  const a=queue.run('a','live',signal,allow,()=>({finished:first.promise}));
  const b=queue.run('b','capture',signal,allow,()=>{order.push('b'); return next.promise;});
  const c=queue.run('c','capture',signal,allow,()=>order.push('c'));
  assert.deepEqual(queue.stats(),{running:1,queued:2,closed:false});
  await assert.rejects(queue.run('a','capture',signal,allow,never),{code:'TAF_JOB_BUSY'});
  await assert.rejects(queue.run('b','live',signal,allow,never),{code:'TAF_JOB_BUSY'});
  await assert.rejects(queue.run('d','live',signal,allow,never),{code:'TAF_JOB_FULL'});
  const session=await a;
  assert.deepEqual(order,[]);
  first.resolve();
  await session.finished;
  const again=queue.run('a','capture',signal,allow,()=>order.push('a'));
  next.resolve();
  await Promise.all([b,c,again]);
  assert.deepEqual(order,['b','c','a']);
  assert.deepEqual(queue.stats(),idle);
  assert.equal(getEventListeners(signal,'abort').length,0);
});

test('Studio withdraws waiting previews immediately and rechecks authority before dispatch',async()=>{
  const queue=createStudioPreviews({previewConcurrency:1,maxPreviewQueued:1});
  const exit=Promise.withResolvers(), grant=new AbortController();
  const active=queue.run('a','capture',signal,allow,()=>exit.promise);
  const waiting=assert.rejects(queue.run('b','live',grant.signal,allow,never),{name:'AbortError'});
  grant.abort();
  assert.equal(queue.stats().queued,0);
  const revoked=assert.rejects(queue.run('b','capture',signal,()=>{throw Error('revoked');},never),/revoked/);
  exit.resolve();
  await Promise.all([waiting,revoked,active]);
  await assert.rejects(queue.run('a','live',signal,allow,()=>{throw Error('startup');}),/startup/);
  assert.deepEqual(queue.stats(),idle);
});

test('Studio denies retained controls and frames on revocation and holds capacity until exit',async()=>{
  const queue=createStudioPreviews({previewConcurrency:1});
  const exit=Promise.withResolvers();
  let enabled=true, guard, worker;
  const live=await queue.run('a','live',signal,()=>{if (!enabled) throw Error('revoked');},(cancel,check)=>{
    worker=cancel;
    guard=check;
    return {finished:exit.promise,key:key=>key.name==='enter',click:never};
  });
  const key=live.key;
  assert.equal(key({name:'enter'}),true);
  enabled=false;
  assert.equal(live.click(1,2),false);
  assert.throws(guard,/revoked/);
  assert.equal(worker.aborted,true);
  enabled=true;
  assert.equal(key({name:'enter'}),false);
  const next=queue.run('b','capture',signal,allow,()=>42);
  assert.deepEqual(queue.stats(),{running:1,queued:1,closed:false});
  exit.resolve();
  assert.equal(await next,42);
  assert.equal(key({name:'enter'}),false);
  await live.close();
  assert.deepEqual(queue.stats(),idle);
});

test('Studio periodically rechecks idle and waiting grants and expires long-running previews',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const queue=createStudioPreviews({previewConcurrency:1,previewRefreshMs:100,previewTimeoutMs:150});
  const exit=Promise.withResolvers();
  const auth=()=>{if (!enabled) throw Error('withdrawn');};
  let enabled=true, worker;
  const live=await queue.run('a','live',signal,auth,cancel=>{
    worker=cancel;
    return {finished:exit.promise};
  });
  const blocked=assert.rejects(queue.run('b','capture',signal,auth,never),/withdrawn/);
  enabled=false;
  t.mock.timers.tick(100);
  await blocked;
  assert.equal(worker.aborted,true);
  assert.deepEqual(queue.stats(),{running:1,queued:0,closed:false});
  exit.resolve();
  await live.finished;
  const start=Promise.withResolvers();
  const late=assert.rejects(queue.run('b','capture',signal,allow,cancel=>{
    start.resolve();
    return new Promise(resolve=>cancel.addEventListener('abort',()=>resolve('late report')));
  }),{code:'TAF_JOB_TIMEOUT'});
  await start.promise;
  t.mock.timers.tick(151);
  await late;
  assert.deepEqual(queue.stats(),idle);
});

test('Studio expires a waiting preview without charging its queue deadline to active work',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const queue=createStudioPreviews({previewConcurrency:1,maxPreviewQueued:1,queueTimeoutMs:50,previewTimeoutMs:200});
  const exit=Promise.withResolvers(), start=Promise.withResolvers(), report=Promise.withResolvers();
  const live=await queue.run('a','live',signal,allow,()=>({finished:exit.promise}));
  const expired=assert.rejects(queue.run('b','capture',signal,allow,never),{code:'TAF_JOB_WAIT'});
  t.mock.timers.tick(51);
  await expired;
  assert.deepEqual(queue.stats(),{running:1,queued:0,closed:false});
  const next=queue.run('b','capture',signal,allow,cancel=>{
    start.resolve(cancel);
    return report.promise;
  });
  t.mock.timers.tick(30);
  exit.resolve();
  await live.finished;
  const worker=await start.promise;
  t.mock.timers.tick(100);
  assert.equal(worker.aborted,false);
  report.resolve(42);
  assert.equal(await next,42);
  assert.deepEqual(queue.stats(),idle);
});

test('Studio shutdown denies new work and waits for an interrupted startup to retire',async()=>{
  for (const limits of [{previewConcurrency:0},{maxPreviewQueued:9},{previewTimeoutMs:0},{previewRefreshMs:NaN},{queueTimeoutMs:0}])
    assert.throws(()=>createStudioPreviews(limits),{code:'TAF_JOB_OPTIONS'});
  const queue=createStudioPreviews({previewConcurrency:1});
  const start=Promise.withResolvers(), exit=Promise.withResolvers(), closed={code:'TAF_JOB_CLOSED'};
  const running=assert.rejects(queue.run('a','live',signal,allow,cancel=>{
    start.resolve(cancel);
    return exit.promise;
  }),closed);
  const waiting=assert.rejects(queue.run('b','capture',signal,allow,never),closed);
  const worker=await start.promise;
  let ended=false;
  const closing=queue.close().then(()=>{ended=true;});
  await waiting;
  assert.equal(worker.aborted,true);
  assert.equal(ended,false);
  assert.deepEqual(queue.stats(),{running:1,queued:0,closed:true});
  await assert.rejects(queue.run('c','capture',signal,allow,never),closed);
  exit.reject(Error('Startup interrupted'));
  await Promise.all([running,closing]);
  assert.deepEqual(queue.stats(),{...idle,closed:true});
  assert.equal(getEventListeners(signal,'abort').length,0);
});

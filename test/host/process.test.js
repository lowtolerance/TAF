import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createProcessHost } from '@lowtolerance/taf/runtime/process';

const entry = new URL('../../scripts/fixtures/app-process.js',import.meta.url);
function fixture(t,options={}) {
  const events=[];
  const host = createProcessHost(entry,{
    probe:()=>'',validate:(output,input,source)=>output===source.prefix+input,
    onEvent:e=>events.push(e), ...options,
  });
  t.after(()=>host.close());
  return {host,events};
}
async function until(fn) {
  for (let i=0; i<500; i++) { if (fn()) return; await delay(10); }
  assert.fail('worker failed to reach expected state');
}
test('stage and rollback real processes with pinned revisions, isolated environment and bounded JSON',async t=>{
  process.env.TAF_TEST_PRIVATE = 'private';
  t.after(()=>{delete process.env.TAF_TEST_PRIVATE;});
  const {host,events}=fixture(t,{maxBytes:128});
  const source={prefix:'old-'};
  const a=await host.stage(source);
  source.prefix='mutated';
  await assert.rejects(a.request('invalid'),/unavailable/);
  host.commit(a);
  const b=await host.stage({prefix:'new-'});
  assert.notEqual(b.pid,a.pid);
  assert.ok(b.ready);
  assert.throws(()=>host.commit(a),/Stale/);
  await assert.rejects(host.stage({prefix:'extra'}));
  await assert.rejects(a.request('x'.repeat(180)),/large/);
  const slow=a.request('slow');
  host.commit(b);
  assert.equal(await b.request('one'),'new-one');
  assert.equal(await slow,'old-slow');
  await assert.rejects(a.request('late'),/unavailable/);
  const c=await host.stagePrevious();
  host.commit(c);
  assert.equal(await c.request('two'),'old-two');
  assert.equal(host.version,3);
  assert.equal(events.filter(e=>e.type==='published').length,3);
  assert.ok(events.every(e=>Object.keys(e).sort().join()==='pid,type,version'));
  await host.close();
  await assert.rejects(host.stage({prefix:'no'}));
});
test('bad startup, failed probe and discard keep the current worker serving',async t=>{
  const {host}=fixture(t);
  host.commit(await host.stage({prefix:'ok'}));
  for(const prefix of ['refuse','invalid']) {
    await assert.rejects(host.stage({prefix}));
    assert.equal(host.pending,undefined);
    assert.equal(await host.current.request('1'),'ok1');
  }
  const old=await host.stage({prefix:'discard'});
  host.discard(old);
  assert.throws(()=>host.commit(old));
  assert.equal(host.version,1);
  const hung=fixture(t,{startMs:150}).host;
  await assert.rejects(hung.stage({prefix:'stall'}),/timeout/);
});
test('bounded FIFO rejects excess work, cancels individual callers and drains by deadline',async t=>{
  const {host}=fixture(t,{capacity:2,timeoutMs:3000,drainMs:100});
  const a=await host.stage({prefix:'a'});
  host.commit(a);
  const signal=new AbortController();
  const slow=a.request('slow');
  const queued=a.request('second',{signal:signal.signal});
  await assert.rejects(a.request('full'),/overloaded/);
  signal.abort();
  await assert.rejects(queued,/abort/i);
  const last=a.request('last');
  assert.deepEqual(await Promise.all([slow,last]),['aslow','alast']);
  const reader=new AbortController();
  const cancelled=a.request('slow',{signal:reader.signal});
  reader.abort();
  await assert.rejects(cancelled,/abort/i);
  assert.equal(await a.request('third'),'athird');
  const b=await host.stage({prefix:'b'});
  const hanging=assert.rejects(a.request('hang'),/deadline/);
  host.commit(b);
  assert.equal(await b.request('ok'),'bok');
  await hanging;
  assert.equal(b.load,0);
});
for(const fault of ['exit','seq','malformed','hang']) {
  test('active '+fault+' rejects outstanding work, recovers once and never loops', async t=>{
    const {host,events}=fixture(t,{timeoutMs:350});
    const a=await host.stage({prefix:'active'});
    host.commit(a);
    const pid=a.pid;
    await Promise.all([assert.rejects(a.request(fault)),assert.rejects(a.request('outstanding'))]);
    await until(()=>events.some(e=>e.type==='recovered'));
    assert.notEqual(a.pid,pid);
    assert.equal(await a.request('ok'),'activeok');
    await assert.rejects(a.request('exit'));
    assert.equal(a.ready,false);
    await assert.rejects(a.request('another'));
    assert.equal(events.filter(e=>e.type==='recovered').length,1);
  });
}
test('shutdown during startup cannot admit an orphaned generation', async t=>{
  const {host}=fixture(t,{drainMs:50});
  const preparing=assert.rejects(host.stage({prefix:'stall'}));
  await until(()=>host.pending?.pid);
  await host.close();
  await preparing;
  assert.equal(host.current,undefined);
  assert.equal(host.pending,undefined);
});

import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

test('one terminal owns queued input, resize and blocked output across a real handover',async t=>{
  const {host}=fixture(t);
  host.commit(await host.stage({prefix:'A'}));
  const wire=new MemoryTransport({cells:true,capacity:1});
  const session=new TerminalSession(wire,{diagnostics:true});
  t.after(()=>session.close());
  const candidate=await host.stage({prefix:'B'});
  const task=runApp(session,async ui=>{
    ui.screen.put(0,0,await host.current.request('before'));
    ui.flush();
    const result=await host.current.request('slow');
    assert.equal(result,'Aslow');
    let keys='';
    for (;;) {
      if (ui.canCheckpoint && host.pending) host.commit(candidate);
      const key=await ui.key();
      if (key.name==='enter') break;
      if (key.name==='char') keys+=key.ch;
    }
    ui.screen.put(0,0,await host.current.request(String(keys.length)));
    ui.flush();
    return keys;
  });
  await until(()=>session.diagnostics.blockedWrites===1);
  const chars='abcdefgh'.repeat(32);
  for (const ch of chars) wire.send({name:'char',ch});
  wire.resize(132,43);
  await until(()=>host.version===2);
  wire.send({name:'enter'});
  assert.equal(await task,chars);
  assert.equal(session.diagnostics.overflows,0);
  assert.equal(session.queue.length,0);
  assert.equal(session.cols,132);
  assert.equal(session.diagnostics.deferredFlushes,1);
  assert.match(wire.take()[0].ch.join(''),/^Abefore/);
  assert.match(wire.take()[0].ch.join(''),/^B256/);
});

import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

test('two installed entry files support a real code change and pinned rollback', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'taf-process-'));
  t.after(()=>rm(dir,{force:true,recursive:true,maxRetries:3}));
  const primary=pathToFileURL(join(dir,'primary.mjs'));
  const alternate=pathToFileURL(join(dir,'alternate.mjs'));
  const install=(url,version)=>writeFile(url,
    'import {serveWorker} from '+JSON.stringify(new URL('../../src/runtime/process.js',import.meta.url).href)+
    '; serveWorker(config=>n=>[config.title,n,'+version+']);');
  await install(primary,1);
  await install(alternate,2);
  const host=createProcessHost(primary,{alternate,probe:()=>0,validate:(out,n)=>out[1]===n});
  try {
    const source={title:'screen'};
    host.commit(await host.stage(source));
    const old=host.current;
    assert.deepEqual(await old.request(1),['screen',1,1]);
    await assert.rejects(host.stage(source,'../unknown'),/Unknown/);
    const candidate=await host.stage(source,'alternate');
    assert.notEqual(candidate.build,old.build);
    host.commit(candidate);
    assert.deepEqual(await host.current.request(2),['screen',2,2]);
    await install(primary,3);
    await assert.rejects(host.stagePrevious(),/changed/);
    assert.equal(host.current,candidate);
    await install(primary,1);
    host.commit(await host.stagePrevious());
    assert.equal(host.current.release,'primary');
    assert.equal(host.current.build,old.build);
    assert.deepEqual(await host.current.request(3),['screen',3,1]);
  } finally { await host.close(); }
});

const heapEntry = new URL('../../scripts/fixtures/heap-process.js',import.meta.url);
const heapOptions = {
  probe:()=>'heap',
  validate:report=>Number.isSafeInteger(report.heap) && report.heap>0 && Array.isArray(report.flags),
};

test('worker old-space limit accepts only the documented integer range',async()=>{
  for (const maxOldSpaceMiB of [null,0,31,32.5,4097,Infinity,NaN,'64','64 --inspect',{}])
    assert.throws(()=>createProcessHost(heapEntry,{...heapOptions,maxOldSpaceMiB}),RangeError);
  const largest = createProcessHost(heapEntry,{...heapOptions,maxOldSpaceMiB:4096});
  await largest.close();
});

test('V8 old-space setting constrains the child and survives recovery after blocking work',async t=>{
  const events = [];
  const start = async maxOldSpaceMiB=>{
    const host = createProcessHost(heapEntry,{...heapOptions,maxOldSpaceMiB,onEvent:e=>events.push(e)});
    t.after(()=>host.close());
    host.commit(await host.stage({}));
    return host;
  };
  const larger = await start(256);
  const high = await larger.current.request('heap');
  assert.deepEqual(high.flags,['--max-old-space-size=256']);
  await larger.close();

  const host = await start(32);
  const worker = host.current, pid = worker.pid;
  const low = await worker.request('heap');
  assert.deepEqual(low.flags,['--max-old-space-size=32']);
  // V8 includes young-generation space in its heap limit, which varies
  // between Node versions. Check that the actual reported limit responds.
  assert.ok(low.heap<high.heap);
  await assert.rejects(worker.request('block'),/Worker timeout/);
  await until(()=>events.some(e=>e.type==='recovered'));
  assert.notEqual(worker.pid,pid);
  assert.deepEqual(await worker.request('heap'),low);
  assert.equal(worker.load,0);
  await host.close();
  assert.equal(worker.ready,false);
});

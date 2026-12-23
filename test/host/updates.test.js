import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createUpdateManager, readJsonFile } from '@lowtolerance/taf/runtime';

const demo = {
  describe:raw => [raw.label],
  prepare(raw) {
    if (!Number.isInteger(raw.n)) throw TypeError('Invalid step');
    const schema = raw.n;
    raw.n = -1; // a host must not mutate the retained rollback source
    return {schema, start:()=>({x:0}), validate:s=>Number.isInteger(s.x),
      save:s=>s.x, restore:x=>({x})};
  },
};
const first = {n:1, label:'one'}, second = {n:2, label:'two'};

test('operator review is per app, immutable and single use, including rollback', t => {
  const events=[], disposed=[];
  const manager = createUpdateManager({onEvent:e=>events.push(e)});
  t.after(manager.close);
  const a = manager.register('a', first, {...demo, policy:'resume', dispose:g=>disposed.push(g.schema)});
  const b = manager.register('b', first, demo);
  const caller = a.open(null, {canMigrate:()=>true}), other = b.open(null, {canMigrate:()=>true});
  caller.state.x = 7;
  const raw = {...second};
  const preview = a.stage(raw, a.inspect().revision);
  raw.n = 42;
  assert.deepEqual(preview.pending, ['two']);
  assert.throws(()=>preview.pending.push('injected'));
  assert.throws(()=>b.apply(preview.revision), /Stale/);
  assert.equal(caller.checkpoint(), false);
  b.apply(b.stage(second, b.inspect().revision).revision);
  const published = a.apply(preview.revision);
  assert.throws(()=>a.apply(preview.revision), /Stale/);
  assert.equal(other.checkpoint(), false);
  assert.equal(other.version, 1);
  assert.deepEqual(disposed, []);
  assert.ok(caller.checkpoint());
  assert.equal(caller.implementation.schema, 2);
  assert.deepEqual(disposed, [1]);
  assert.deepEqual(published.previous,['one']);
  assert.equal(a.rollback(published.revision).version, 3);
  assert.ok(caller.checkpoint());
  assert.equal(caller.state.x, 7);
  assert.equal(caller.implementation.schema, 1);
  assert.throws(()=>a.rollback(a.inspect().revision));
  assert.deepEqual(manager.inspect().map(x=>[x.active,x.version]), [[1,3],[1,2]]);
  assert.deepEqual(events.map(e=>e.type), ['staged','staged','published','published','migrated','rolledBack','migrated','invalid']);
  assert.ok(events.every(e=>Object.keys(e).sort().join() === 'from,name,to,type'));
  manager.close();
  assert.throws(()=>a.stage(first, a.inspect().revision),/closed/);
  assert.throws(()=>b.open(),/closed/);
  caller.close(); other.close();
  assert.deepEqual(disposed,[1,2,1]);
});

test('stale approvals, malformed replacements and failed rollback cannot publish', () => {
  const released=[];
  let fail = false;
  const m = createUpdateManager({sourceBytes:48, onEvent(){ throw Error('observer'); }});
  const a = m.register('list', first, {...demo, dispose:g=>released.push(g.schema),
    prepare(raw) {
      if (fail && raw.n === 1) throw Error('Unavailable');
      return demo.prepare(raw);
    }});
  const old = a.stage(second, a.inspect().revision);
  const latest = a.stage({n:3,label:'three'}, old.revision);
  assert.deepEqual(released, [2]);
  assert.throws(()=>a.stage(first, old.revision),/Stale/);
  assert.throws(()=>a.apply(old.revision),/Stale/);
  assert.throws(()=>a.stage({label:'broken'}, latest.revision));
  assert.deepEqual(released, [2,3]);
  assert.equal(a.inspect().pending,null);
  assert.throws(()=>a.apply(latest.revision),/Stale/);
  for (const bad of [{n:2,label:'\x1b[2J'}, {n:2,label:'a'.repeat(60)}, new Date(), {get n(){ throw Error('getter'); }}])
    assert.throws(()=>a.stage(bad, a.inspect().revision),/Invalid|large|plain|fields/);
  const next = a.apply(a.stage(second, a.inspect().revision).revision);
  const pending = a.stage(first, next.revision);
  assert.throws(()=>a.rollback(pending.revision));
  const req = a.discard(a.inspect().revision);
  fail = true;
  assert.throws(()=>a.rollback(req.revision), /Unavailable/);
  assert.deepEqual(a.inspect().current, req.current);
  assert.throws(()=>a.rollback(req.revision),/Stale/);
  fail = false;
  assert.equal(a.rollback(a.inspect().revision).version, 3);
  m.close();
});

test('an explicit review reads one bounded, regular UTF-8 JSON file', async t => {
  const dir=await mkdtemp(join(tmpdir(),'taf-review-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'app.json');
  await writeFile(path, JSON.stringify(first));
  assert.deepEqual(await readJsonFile(path), first);
  await assert.rejects(readJsonFile(dir));
  await assert.rejects(readJsonFile(path,{maxBytes:1}));
  await writeFile(path, Buffer.from([34,255,34]));
  await assert.rejects(readJsonFile(path));
});

function fixture(t, hooks = {}) {
  const log = [], events = [];
  const manager = createUpdateManager({onEvent:e=>events.push(e)});
  t.after(manager.close);
  let writer = 'a', data = 0;
  const service = manager.registerService('store',{name:'a',format:1},{
    describe:r=>[r.name],
    compatible:(a,b)=>b.format===a.format,
    canCommit:()=>true,active:()=>3,
    checkpoint() { log.push(['save',writer,data]); return 'copy-'+data; },
    release() { log.push(['release',writer]); writer=null; return true; },
    acquire(next,receipt,recovering) {
      assert.equal(writer,null);
      assert.equal(receipt,'copy-'+data);
      log.push(['open',next.name,recovering]);
      if (next.name==='bad') return false;
      writer=next.name;
      return true;
    }, ...hooks,
  });
  return {manager,service,log,events,write:()=>{ assert.ok(writer); data++; },
    stage:(name,format=1)=>service.stage({name,format}, service.inspect().revision)};
}
test('service review changes exactly one writer and rollback retains later writes',t=>{
  const {service,stage,write,log,events,manager}=fixture(t);
  const review=stage('b');
  assert.equal(manager.inspect()[0].active,3);
  assert.throws(()=>manager.register('store',first,demo),/duplicate/);
  write();
  const live=service.apply(review.revision);
  assert.equal(live.receipt,'copy-1');
  assert.throws(()=>service.apply(review.revision),/Stale/);
  write();
  const restored=service.rollback(live.revision);
  assert.deepEqual(restored.current,['a']);
  assert.equal(restored.receipt,'copy-2');
  assert.equal(restored.previous,null);
  assert.deepEqual(log,[['save','a',1],['release','a'],['open','b',false],
    ['save','b',2],['release','b'],['open','a',false]]);
  assert.deepEqual(events.map(e=>e.type),['staged','published','rolledBack']);
});
test('incompatible, busy, discarded and failed checkpoints cannot retire the writer',t=>{
  let safe=false;
  const {stage,service,log}=fixture(t,{canCommit:()=>safe,checkpoint:()=>''});
  const stale=stage('ok');
  assert.throws(()=>stage('unsupported',2),/Incompatible/);
  assert.equal(service.inspect().pending,null);
  assert.throws(()=>service.apply(stale.revision),/Stale/);
  service.discard(stage('discard').revision);
  assert.throws(()=>service.apply(stage('b').revision),/busy/);
  safe=true;
  assert.throws(()=>service.apply(service.inspect().revision),/receipt/);
  assert.equal(service.inspect().fenced,false);
  assert.deepEqual(log,[]);
});
test('failed clean acquisition reopens only the known good writer',t=>{
  const {stage,service,log,write}=fixture(t);
  assert.throws(()=>service.apply(stage('bad').revision),/recovered/);
  assert.equal(service.inspect().version,1);
  assert.deepEqual(log.slice(-2),[['open','bad',false],['open','a',true]]);
  write();
  assert.equal(service.apply(stage('ok').revision).version,2);
});
test('ambiguous writer outcomes fence the service without a blind retry',t=>{
  for (const hooks of [{release:()=>false},{acquire:()=>{throw Error('unknown');}},
    {acquire:()=>false},{acquire:()=>Promise.resolve(true)}]) {
    const {stage,service,events}=fixture(t,hooks);
    assert.throws(()=>service.apply(stage('b').revision));
    assert.ok(service.inspect().fenced);
    assert.equal(events.at(-1).type,'fenced');
    assert.throws(()=>stage('another'),/fenced/);
  }
  assert.throws(()=>fixture(t,{release:async()=>true}),/synchronous/);
});

test('probe before durable commit and recover a failed downgrade without losing a write',t=>{
  let fail = false;
  const {service,log,stage,events,write}=fixture(t,{
    healthy(next,id,recovering) {
      log.push(['probe',next.name,id,recovering]);
      return !fail || next.name!=='a';
    },
    commit(next,id) { log.push(['commit',next.name,id]); return true; },
  });
  assert.equal(service.inspect().health,'unchecked');
  const changed=service.apply(stage('b').revision);
  assert.equal(changed.health,'healthy');
  assert.deepEqual(log.slice(-2),[['probe','b','copy-0',false],['commit','b','copy-0']]);
  write();
  fail=true;
  assert.throws(()=>service.rollback(changed.revision),/previous writer recovered/);
  const recovered=service.inspect();
  assert.equal(recovered.health,'recovered');
  assert.equal(recovered.version,changed.version);
  assert.deepEqual(recovered.current,['b']);
  assert.deepEqual(recovered.previous,['a']);
  assert.equal(events.at(-1).type,'rejected');
  assert.deepEqual(log.slice(-7),[['save','b',1],['release','b'],['open','a',false],
    ['probe','a','copy-1',false],['release','a'],['open','b',true],['probe','b','copy-1',true]]);
  assert.throws(()=>service.rollback(changed.revision),/Stale/);
  fail=false;
  write();
  assert.equal(service.rollback(recovered.revision).health,'healthy');
  assert.deepEqual(log.at(-1),['commit','a','copy-2']);
});
test('a throwing read-only probe rejects the candidate and rechecks the original',t=>{
  const {service,stage,log,write}=fixture(t,{
    healthy(next,id,recovering) {
      if (!recovering) throw Error('private diagnostic');
      return next.name==='a';
    },
    commit:()=>assert.fail('no durable selection on probe failure'),
  });
  assert.throws(()=>service.apply(stage('b').revision),/previous writer recovered/);
  assert.equal(service.inspect().health,'recovered');
  assert.deepEqual(log.slice(-2),[['release','b'],['open','a',true]]);
  write();
});
test('ambiguous health, unconfirmed release, failed recovery and commit faults fence updates',t=>{
  let releases=0;
  for (const hooks of [
    {healthy:()=>Promise.resolve(true)},
    {healthy:()=>false, release:()=>++releases===1},
    {healthy:()=>false, expectedRecovery:1},
    {healthy:()=>true, commit:()=>false},
    {healthy:()=>true, commit:()=>{ throw Error('storage failure'); }},
    {commit:()=>Promise.reject(Error('async commit'))},
  ]) {
    const {service,stage,events,log}=fixture(t,hooks);
    assert.throws(()=>service.apply(stage('b').revision));
    assert.equal(service.inspect().health,'fenced');
    assert.equal(events.at(-1).type,'fenced');
    assert.throws(()=>stage('c'),/fenced/);
    assert.equal(log.filter(e=>e[0]==='open' && e[2]).length,
      hooks.expectedRecovery ?? 0);
  }
  for (const key of ['healthy','commit']) assert.throws(()=>fixture(t,{[key]:async()=>true}),/synchronous/);
});

test('review lines must be data and never execute a getter',t=>{
  const m=createUpdateManager();
  t.after(m.close);
  let reads=0;
  const lines=['ok'];
  Object.defineProperty(lines,0,{get(){reads++;return 'ok';}});
  assert.throws(()=>m.register('review',first,{...demo,describe:()=>lines}),/fields/);
  assert.equal(reads,0);
});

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
  assert.deepEqual(events.map(e=>e.type), ['staged','staged','published','published','migrated','rolledBack','migrated']);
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
  const req = a.discard(pending.revision);
  fail = true;
  assert.throws(()=>a.rollback(req.revision), /Unavailable/);
  assert.deepEqual(a.inspect(), req);
  fail = false;
  assert.equal(a.rollback(req.revision).version, 3);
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

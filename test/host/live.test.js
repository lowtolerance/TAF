import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { createLiveResource, createLiveApp, watchJsonFile, runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

test('prepare, validate, coalesce and retire only after the last reader', () => {
  const released = [], aborted = [], failures = [];
  const live = createLiveResource(1, {
    prepare(n, signal) {
      signal.addEventListener('abort', () => aborted.push(n));
      if (n < 1) throw Error('invalid');
      return Object.freeze({n});
    },
    dispose({n}) {
      released.push(n);
      if (n === 1) throw Error('cleanup');
    },
    onError: error => failures.push(error.message),
  });
  const a = live.acquire(), b = live.acquire();
  assert.equal(live.commit(), false);
  live.stage(2);
  assert.throws(() => live.stage(-1), /invalid/);
  assert.equal(live.current.n, 1);
  assert.equal(live.pending, true);
  live.stage(3);
  assert.deepEqual(aborted, [-1, 2]);
  assert.equal(live.commit(), true);
  assert.equal(live.current.n, 3);
  assert.equal(live.version, 2);
  assert.equal(a.value.n, 1);
  a.release(); a.release();
  assert.deepEqual(released, [2]);
  b.release();
  assert.deepEqual(failures, ['cleanup']);
  live.stage(4);
  live.close(); live.close();
  assert.deepEqual(released, [2, 1, 4, 3]);
  assert.throws(() => live.acquire(), /closed/);
  assert.throws(() => live.stage(5), /closed/);
  assert.throws(() => createLiveResource(1, {prepare:async n => n}), /synchronous/);
});

test('swap while a dialog owns input preserves its grants, ordered typeahead and session', async t => {
  function client() {
    const wire = new MemoryTransport({cells:true});
    const session = new TerminalSession(wire);
    t.after(() => session.close());
    return {wire, session};
  }
  const old = client(), fresh = client(), ended = [];
  const active = createLiveApp('v1', {
    prepare(id, signal) {
      signal.addEventListener('abort', () => ended.push(id));
      return async ui => {
        const key = await ui.push(async child => {
          assert.deepEqual(child.services, {});
          return (await child.key()).name;
        });
        return [id, ui.services.id, key, (await ui.key()).name];
      };
    },
  });
  const first = runApp(old.session, active.app, {id:1});
  active.stage('v2');
  active.commit();
  const second = runApp(fresh.session, active.app, {id:2});
  fresh.wire.send({name:'up'}); fresh.wire.send({name:'down'});
  assert.deepEqual(await second, ['v2', 2, 'up', 'down']);
  assert.deepEqual(ended, []);
  old.wire.send({name:'left'}); old.wire.send({name:'right'}); old.wire.send({name:'enter'});
  assert.deepEqual(await first, ['v1', 1, 'left', 'right']);
  assert.deepEqual(ended, ['v1']);
  assert.equal((await old.session.key()).name, 'enter');
  const waiting = runApp(fresh.session, active.app, {id:3});
  active.close();
  fresh.session.close();
  await assert.rejects(waiting);
  assert.deepEqual(ended, ['v1', 'v2']);
});

test('unusable handler leaves active app callable and errors still release it', async () => {
  const live = createLiveApp(() => { throw Error('app error'); });
  assert.throws(() => live.stage(null), /application function/);
  await assert.rejects(live.app({}), /app error/);
  live.stage(() => 'ok');
  assert(live.commit());
  assert.equal(await live.app({}), 'ok');
  live.close();
});

test('bounded file staging survives invalid text, oversize, rename, removal and stop', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'live-'));
  const file = join(dir, 'presentation.json');
  const live = createLiveResource('original');
  const errors = [];
  let ready = 0;
  async function until(predicate) {
    for (let i=0; i<300 && !predicate(); i++) await wait(10);
    assert.ok(predicate());
  }
  await writeFile(file, '"before"');
  const stop = watchJsonFile(file, live, {intervalMs:15, maxBytes:16,
    onError:e => errors.push(e), onStage:() => ready++});
  t.after(async () => { stop(); live.close(); await rm(dir, {recursive:true, force:true, maxRetries:3}); });
  await until(() => ready === 1);
  assert.equal(live.current, 'original');
  live.commit();
  await writeFile(file, '{');
  await until(() => errors.some(e => e instanceof SyntaxError));
  await writeFile(file, '"longer than sixteen bytes"');
  await until(() => errors.some(e => /file or size/.test(e.message)));
  assert.equal(live.commit(), false);
  assert.equal(live.current, 'before');
  await rm(file);
  await until(() => errors.some(e => e.code === 'ENOENT'));
  await writeFile(file+'.tmp', '"after"');
  await rename(file+'.tmp', file);
  await until(() => ready === 2);
  live.commit();
  assert.equal(live.current, 'after');
  stop(); stop();
  await writeFile(file, '"stopped"');
  await wait(75);
  assert.equal(ready, 2);
  assert.equal(live.pending, false);
});

test('rapid staged replacements publish only the latest valid snapshot to new readers',()=>{
  const live=createLiveResource({title:'initial'},{prepare:raw=>{
    if (typeof raw.title!=='string') throw TypeError('title');
    return Object.freeze({...raw});
  }});
  const a=live.acquire(), b=live.acquire();
  for(let i=1;i<=100;i++) live.stage({title:String(i)});
  assert.throws(()=>live.stage({title:null}),/title/);
  live.commit();
  assert.equal(live.version,2);
  assert.equal(a.value.title,'initial');
  assert.equal(b.value.title,'initial');
  assert.equal(live.current.title,'100');
  live.stage(a.value);
  live.commit();
  assert.equal(live.current.title,'initial');
  a.release(); b.release(); live.close();
});

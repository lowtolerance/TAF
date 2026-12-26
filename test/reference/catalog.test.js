import assert from 'node:assert/strict';
import test from 'node:test';
import { runApp } from '@lowtolerance/taf/runtime';
import { Disconnected, TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { createInvocation } from '@lowtolerance/taf/host';
import { createSettings } from '@lowtolerance/taf/settings';
import { parseManifest } from '@lowtolerance/taf/manifest';
import catalogDemo, { catalogApp } from '../../examples/catalog/app.js';

function start(t, app = catalogDemo, {cells = true,cols = 80,rows = 25,catalogPreferences} = {}) {
  const caps = makeCaps('ansi');
  const transport = new MemoryTransport({cells,cols,rows,caps,capacity:64});
  const session = new TerminalSession(transport,{mouse:cells});
  const done = runApp(session,app,{privateHostService:'never forward',catalogPreferences});
  t.after(async () => {
    session.close();
    try { await done; } catch (error) { if (!(error instanceof Disconnected)) throw error; }
  });
  let frame;
  async function read() {
    for (let i = 0; i < 64; i++) {
      await new Promise(resolve => setImmediate(resolve));
      if (!session.reading || session.queue.length) continue;
      const output = transport.take();
      if (!cells) return Buffer.concat(output);
      frame = output.at(-1);
      assert.ok(frame,'expected a presented frame');
      return frame.ch.join('');
    }
    assert.fail('Catalog did not return to input');
  }
  function key(name) {
    transport.send(name.length === 1 ? {name:'char',ch:name} : {name});
    return read();
  }
  function click(label) {
    const i = frame.ch.join('').indexOf(label);
    assert.ok(i >= 0);
    for (const action of ['press','release']) {
      transport.send({kind:'pointer',action,col:i%frame.cols,row:Math.floor(i/frame.cols),
        revision:frame.pointerRevision,button:0,deltaRows:0,alt:false,shift:false,ctrl:false});
    }
    return read();
  }
  return {read,key,click,transport,caps,quit() { session.post({name:'escape'}); return done; }};
}

test('catalog opens both examples, survives a child resize and restores selection and focus', async t => {
  const host = start(t);
  assert.match(await host.read(),/APPLICATION CATALOG.*> Workbench.*example.workbench/);
  assert.match(await host.key('enter'),/SESSION TIMERS/);
  host.transport.resize(40,16);
  assert.match(await host.read(),/Design/);
  assert.match(await host.key('escape'),/> Workbench/);
  assert.match(await host.key('down'),/> Community board.*example.reader/);
  assert.match(await host.click('Next'),/Details +2 \/ 2.*Plain text +yes/);
  assert.match(await host.click('Open'),/Print swap/);
  assert.match(await host.key('escape'),/> Community board/);
  // Open still has the focus, so Down cannot silently change the selection.
  assert.match(await host.key('down'),/> Community board/);
  assert.match(await host.click('Workbench'),/> Workbench.*example.workbench/);
  assert.match(await host.key('pagedown'),/Source +Built in/);
  assert.match(await host.key('pageup'),/ID +example.workbench/);
  host.transport.resize(30,10);
  assert.match(await host.read(),/40x16/);
  await host.quit();
});

const manifest = parseManifest(JSON.stringify({
  schema:1,id:'test.notes',label:'Notes',entry:'notes',taf:'^1.3.0',version:'1.2.3',
  requires:['settings'],optional:['audio'],storageSchema:1,
}));

test('catalog checks the displayed ID at launch, drops stale records and keeps errors private', async t => {
  let allowed = true, listed = true, discoveries = 0, reads = 0, launches = 0;
  let received;
  const record = {manifest,grants:['settings'],sha256:'a'.repeat(32)+'b'.repeat(32)};
  const catalog = {
    discover() {
      discoveries++;
      return listed ? [{id:manifest.id,label:manifest.label}] : [];
    },
    describe(id) {
      reads++;
      assert.equal(id,manifest.id);
      return allowed ? record : undefined;
    },
    launch(id,push) {
      assert.equal(id,manifest.id);
      launches++;
      if (!allowed) throw Error('private rejection reason');
      return push(child => { received = child.services; },{settings:42});
    },
  };
  const host = start(t,ui => catalogApp(ui,catalog),{cols:40,rows:16});
  assert.match(await host.read(),/Version +1.2.3.*Package grants +settings.*Optional +audio/);
  assert.match(await host.key('pagedown'),/SHA-256.*a{32}.*b{32}/);
  await host.key('pageup');
  host.transport.resize(80,25);
  await host.read();
  assert.deepEqual([discoveries,reads],[1,1]);
  await host.key('enter');
  assert.deepEqual([discoveries,reads,launches],[2,2,1]);
  assert.deepEqual(received,{settings:42});
  allowed = false;
  const revoked = await host.key('enter');
  assert.match(revoked,/App unavailable/);
  assert.doesNotMatch(revoked,/Notes|test.notes|settings|private rejection/);
  await host.key('enter');
  assert.equal(launches,2);
  listed = false;
  assert.doesNotMatch(await host.key('r'),/Notes/);
  listed = allowed = true;
  assert.match(await host.click('Refresh'),/test.notes/);
  await host.quit();
});

test('ANSI callers launch by keyboard without mouse reporting or graphics extensions', async t => {
  const host = start(t,catalogDemo,{cells:false,cols:40,rows:16});
  const first = await host.read();
  assert.ok(first.includes(host.caps.encode('╔')));
  assert.ok(first.includes('APPLICATION CATALOG'));
  assert.ok(!first.includes('\x1b[?1000h'));
  host.transport.send(host.caps.encode('\x1b[B\r'));
  assert.ok((await host.read()).includes('Print swap'));
  host.transport.send(host.caps.encode('q'));
  assert.ok((await host.read()).includes('example.reader'));
  await host.quit();
});

test('plain catalog follows the host account across visits without changing other callers', async t => {
  const preferences = createSettings();
  const scope = {tenant:'city',app:'example.catalog',user:'account-73',generation:1};
  const visit = (changes = {}) => {
    const call = createInvocation({...scope,...changes},{preferences});
    t.after(call.dispose);
    return start(t,catalogDemo,{cols:40,rows:16,catalogPreferences:call.services.preferences});
  };
  const first = visit(), stale = visit();
  await first.read();
  await stale.read();
  await first.key('down');
  const plain = await first.key('p');
  assert.match(plain,/APPLICATION CATALOG  Plain.*> Community board.*example.reader.*P Panel/);
  assert.doesNotMatch(plain,/[╔║═╗]/);
  assert.match(await first.key('enter'),/Print swap/);
  assert.match(await first.key('escape'),/APPLICATION CATALOG  Plain.*> Community board/);
  await first.quit();
  assert.deepEqual(preferences.open(scope).read(),{revision:1,schema:1,data:{plain:true}});
  assert.match(await stale.click('P Plain'),/this visit only/);
  await stale.click('P Panel');
  await stale.quit();
  assert.equal(preferences.open(scope).read().revision,1);
  for (const changes of [{user:'other'},{tenant:'another'}]) {
    const other = visit(changes);
    assert.match(await other.read(),/╔.*P Plain/);
    await other.quit();
  }
  const next = visit({generation:2});
  assert.match(await next.read(),/APPLICATION CATALOG  Plain/);
  assert.match(await next.click('P Panel'),/╔.*P Plain/);
  await next.quit();
  assert.deepEqual(preferences.open(scope).read(),{revision:2,schema:1,data:{plain:false}});
});

test('plain layout stays available when preferences are private, unavailable or from a future schema', async t => {
  for (const read of [()=>{ throw Error('private'); },()=>({schema:2,revision:8,data:{plain:true}})]) {
    let writes = 0;
    const catalogPreferences = {read,update:()=>++writes};
    const host = start(t,catalogDemo,{catalogPreferences});
    assert.match(await host.read(),/╔.*P Plain/);
    const frame = await host.key('p');
    assert.match(frame,/APPLICATION CATALOG  Plain.*this visit only/);
    assert.doesNotMatch(frame,/private/);
    assert.equal(writes,0);
    await host.quit();
  }
});

test('selection reads one description, escapes controls and fails closed when the catalog changes', async t => {
  let scans = 0, stale = false;
  const catalog = {
    discover() {
      scans++;
      return [{id:'test.notes',label:'Notes'},{id:'test.demo',label:'Untrusted\x1b[2J'}];
    },
    describe(id) {
      if (stale) throw Error('private catalog path');
      return {manifest:{...manifest,id},grants:['line\nbreak','\x1b[31m'],sha256:'c'.repeat(64)};
    },
    launch() { throw Error('private launch details'); },
  };
  const host = start(t,ui => catalogApp(ui,catalog));
  assert.match(await host.read(),/Untrusted\?\[2J.*line\?break, \?\[31m/);
  assert.match(await host.key('down'),/test.demo/);
  assert.equal(scans,1);
  stale = true;
  const changed = await host.key('up');
  assert.match(changed,/Catalog unavailable/);
  assert.doesNotMatch(changed,/private|test.demo|test.notes|Untrusted/);
  stale = false;
  assert.match(await host.key('r'),/test.notes/);
  assert.equal(scans,2);
  await host.quit();
});

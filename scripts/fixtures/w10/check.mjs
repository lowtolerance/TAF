// Trusted host for Bird count. Run outside the checkout with locally reviewed archives.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync} from 'node:fs';
import {setImmediate, setTimeout} from 'node:timers/promises';
import {createPackageStore, PackageError} from '@lowtolerance/taf/packages';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {createSettings} from '@lowtolerance/taf/settings';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

const [mode] = process.argv.slice(2);
const engine = mode === 'audio' ? await import('@lowtolerance/taf-audio') : undefined;
if (!engine) assert.throws(() => import.meta.resolve('@lowtolerance/taf-audio'), {code:'ERR_MODULE_NOT_FOUND'});
const bank = engine?.defineBank({click:{synth:{wave:'noise', decay:0.04}}});
const {kit, first, next} = JSON.parse(readFileSync('approved.json'));
const store = createPackageStore(mkdtempSync('approved-'), {target:'1.4.0'});
const settings = createSettings();
const output = createHash('sha256');
const id = 'example.watch';
const grants = engine ? ['preferences','audio'] : ['preferences'];
const otherRecords = [
  {tenant:'park', app:'example.kit-guide', user:'pat'},
  {tenant:'park', app:id, user:'pat', kind:'data'},
  {tenant:'lake', app:id, user:'pat'},
];
otherRecords.forEach((scope, i) => settings.open(scope).update(1, () => ({marker:i})));

function install({file, sha256}) {
  const plan = store.install(file, {sha256, grants, dryRun:true});
  assert.equal(plan.manifest.id, id);
  assert.deepEqual(store.install(file, {sha256, grants}), plan);
}

function installGuide() {
  const {manifest} = store.install(kit.file, {sha256:kit.sha256});
  assert.equal(manifest.id, 'example.kit-guide');
  assert.equal(manifest.version, '0.1.1');
}

async function visit({dir, sha256, version}, cells, user, expected) {
  // Bind only the prebuilt module after checking its bytes and the active release.
  const bytes = store.readFile(id, sha256, 'app.js');
  assert.deepEqual(Buffer.from(bytes), readFileSync(dir + '/app.js'));
  const {default:app} = await import('./' + dir + '/app.js');
  const wire = new MemoryTransport({cells, cols:40, rows:14, caps:makeCaps('ansi')});
  const session = new TerminalSession(wire);
  const preferences = settings.open({tenant:'park', app:id, user, signal:session.signal});
  const services = new Map([['preferences', preferences]]);
  const starts = [];
  const audio = engine?.createRemoteAudio({bank, send({messages}) {
    for (const item of messages) if (item.op === 'start') starts.push(item.asset);
    queueMicrotask(() => audio.drain());
  }});
  if (audio) {
    audio.configure({enabled:true, nonce:1});
    services.set('audio', audio.service);
  }
  const catalog = store.catalog(new Map([[id, {app, sha256, version, entry:'watch'}]]),
    key => key === id ? services : undefined);
  async function frame(count) {
    for (let i = 0; i < 64; i++) {
      await setImmediate();
      if (session.reading && !session.queue.length) break;
    }
    assert.ok(session.reading && !session.queue.length);
    const text = session.screen.ch.join('');
    assert.ok(text.includes('Herons ' + count) && text.includes('Look near the reeds'), text);
    const frames = wire.take();
    assert.ok(frames.length);
    output.update(JSON.stringify(frames));
  }
  try {
    const done = catalog.launch(id, (run, allowed) => runApp(session, run, allowed));
    await frame(expected);
    wire.send(cells ? {name:'enter'} : '\r');
    await frame(expected + 1);
    for (let i = 0; audio && !starts.length && i < 200; i++) await setTimeout(10);
    assert.deepEqual(starts, audio ? ['click'] : []);
    wire.resize(132,43);
    await frame(expected + 1);
    assert.deepEqual(starts, audio ? ['click'] : []);
    wire.send(cells ? {name:'char', ch:'q'} : 'q');
    await done;
    assert.equal(preferences.read().data, expected + 1);
  } finally {
    audio?.dispose();
    session.close();
  }
}

installGuide();
assert.throws(() => store.install(first.file, {sha256:next.sha256, grants}), PackageError);
assert.throws(() => store.install(first.file, {sha256:first.sha256, grants:[]}), PackageError);
assert.equal(store.list().length, 1);
install(first);
await visit(first, false, 'pat', 0);
install(next);
await visit(next, true, 'pat', 1);
await visit(next, false, 'lee', 0);
store.rollback(id, {sha256:first.sha256, grants});
await visit(first, true, 'pat', 2);
store.remove(id);
store.remove('example.kit-guide');
assert.deepEqual(store.list(), []);
installGuide();
install(first);
await visit(first, false, 'pat', 3);
await visit(first, true, 'lee', 1);
otherRecords.forEach((scope, i) => {
  assert.deepEqual(settings.open(scope).read(), {schema:1, revision:1, data:{marker:i}});
});
console.log(output.digest('hex'));

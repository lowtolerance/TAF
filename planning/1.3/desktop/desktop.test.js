import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { decodeCP437, encodeCP437 } from '@lowtolerance/taf/term/cp437';
import { makeCaps } from "@lowtolerance/taf/term/caps";
import desktop from './app.js';

function launch(t, options = {}) {
  t.mock.timers.enable({apis:['setTimeout']});
  const transport = new MemoryTransport({cells:true});
  const session = new TerminalSession(transport);
  t.after(() => session.close());
  let now = 0;
  const done = runApp(session, ui => desktop(ui,{...options,now:() => now}));
  let text;
  function read() {
    const frame = transport.take().at(-1);
    if (frame) text = frame.ch.join('');
    return text;
  }
  async function key(name) {
    transport.send(name.length === 1 ? {name:'char',ch:name} : {name});
    await turn();
    return read();
  }
  async function advance(ms) {
    now += ms;
    t.mock.timers.tick(ms);
    await turn();
    return read();
  }
  async function quit() {
    await key('q');
    await done;
    assert.equal(session.reading,false);
    t.mock.timers.tick(500);
    await turn();
    assert.equal(transport.take().length,0);
  }
  return {transport,read,key,advance,quit};
}

test('Nightline admits one guest during motion, accepts early return and releases the view', async t => {
  const {read,key,advance,quit} = launch(t);
  const initial = read();
  assert.match(initial,/Finch +Offline/);
  assert.equal(decodeCP437(encodeCP437(initial)),initial);
  assert.match(await key('j'),/No active invitation/);
  assert.match(await key('s'),/Finch entered DCC. Press J to join/);
  const first = await key('j');
  assert.match(first,/Joined Finch/);
  assert.match(first,/VIRGINIA BEACH/);
  assert.notEqual(await advance(150),first);
  assert.match(await key('b'),/Returned to Nightline/);
  assert.match(await advance(350),/VIRGINIA BEACH/);
  assert.match(await key('j'),/No active invitation/);
  await quit();
});

test('plain commands, collapsed friends and reduced motion work at 40x20', async t => {
  const {transport,read,key,quit} = launch(t);
  transport.resize(40,20);
  await turn();
  assert.match(read(),/M Motion full/);
  assert.match(await key('m'),/M Motion reduced/);
  assert.match(await key('p'),/Motion off/);
  assert.match(await key('tab'),/> Friends/);
  assert.match(await key('enter'),/Finch entered DCC/);
  assert.match(await key('f'),/Friends \(collapsed\)/);
  assert.match(await key('tab'),/> Activity/);
  assert.match(await key('enter'),/Party joined/);
  assert.match(await key('p'),/M Motion reduced/);
  assert.match(read(),/DUNGEON CALLER CRAWL/);
  assert.match(await key('b'),/VIRGINIA BEACH/);
  await quit();
});

test('a hidden or expired prompt cannot admit a guest', async t => {
  const {transport,key,advance,read,quit} = launch(t);
  await key('s');
  transport.resize(30,12);
  await turn();
  assert.match(await key('j'),/Resize to 40x20/);
  transport.resize(80,25);
  await turn();
  assert.match(read(),/Press J to join/);
  await advance(3600001);
  assert.match(await key('j'),/No active invitation/);
  assert.match(read(),/Finch +Offline/);
  await quit();
});

test('CP437 byte session uses a low-cadence wipe and accepts commands mid-frame', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const transport = new MemoryTransport({caps:makeCaps('ansi')});
  const session = new TerminalSession(transport);
  t.after(() => session.close());
  let now = 0;
  const done = runApp(session, ui => desktop(ui,{now:() => now}));
  const screen = () => session.screen.ch.join('');
  async function send(ch) {
    transport.send(Buffer.from(ch));
    await turn();
    assert.ok(transport.take().length);
  }
  await send('s');
  await send('j');
  assert.match(screen(), /VIRGINIA BEACH/);
  now = 200;
  t.mock.timers.tick(200);
  await turn();
  assert.match(screen(), /DUNGEON CALLER CRAWL/);
  assert.match(screen(), /Joined Finch/);
  await send('b');
  assert.match(screen(), /Returned to Nightline/);
  transport.send(Buffer.from('q'));
  await done;
  assert.equal(session.reading,false);
});

test('discover independent apps and restore the caller, focus and invite',async t=>{
  const {key,quit} = launch(t);
  await key('s');
  await key('tab');
  assert.match(await key('a'),/Bulletin.*Tally/);
  assert.match(await key('1'),/ANSI art jam/);
  assert.match(await key('enter'),/Open mic/);
  assert.match(await key('escape'),/Applications/);
  assert.match(await key('2'),/Count +0/);
  assert.match(await key('enter'),/Count +1/);
  await turn();
  assert.match(await key('b'),/Tally updated to 1/);
  assert.match(await key('2'),/Count +1/);
  await key('b');
  await key('a');
  assert.match(await key('p'),/> Friends/);
  assert.match(await key('j'),/Party joined/);
  await quit();
});

test('discovery filters denied apps and launch rechecks changing policy',async t=>{
  let permitted = true;
  const {key,quit} = launch(t,{allowed:id=>permitted && id==='nightline.tally'});
  await key('p');
  const menu = await key('a');
  assert.doesNotMatch(menu,/Bulletin/);
  assert.match(menu,/1 Tally/);
  permitted = false;
  assert.match(await key('1'),/App unavailable/);
  await key('escape');
  assert.match(await key('a'),/No apps available/);
  await quit();
});

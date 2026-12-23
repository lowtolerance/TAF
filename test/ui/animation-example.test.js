import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { decodeCP437, encodeCP437 } from '@lowtolerance/taf/term/cp437';
import friends from '../../examples/animation/app.js';

test('friends panel replays independently of focus and presence survives disabling motion', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const transport = new MemoryTransport({cells:true});
  const session = new TerminalSession(transport);
  t.after(() => session.close());
  let now = 0;
  const done = runApp(session, ui => friends(ui, {now:() => now}));
  const read = () => transport.take().at(-1).ch.join('');
  async function advance(ms) {
    now += ms;
    t.mock.timers.tick(ms);
    await turn();
  }
  async function key(ch) {
    transport.send(ch === 'enter' ? {name:'enter'} : {name:'char', ch});
    await turn();
    return read();
  }

  const first = read();
  assert.match(first, /2 of 3 online/);
  assert.match(first, /Toggle Finch/);
  await advance(350);
  const full = read();
  assert.match(full, /Finch +Online +Reading messages/);
  assert.equal(decodeCP437(encodeCP437(full)), full);

  assert.notEqual(await key('r'), full);
  await advance(150);
  const halfway = read();
  assert.match(halfway, /Kestrel/);
  assert.doesNotMatch(halfway, /Reading messages/);
  assert.match(await key('enter'), /1 of 3 online/);
  await advance(350);
  assert.match(read(), /Finch +Offline +Just signed off/);

  assert.match(await key('m'), /Motion reduced/);
  assert.match(await key('m'), /Motion off/);
  transport.resize(40,20);
  await turn();
  assert.match(read(), /Finch +Offline/);
  const compact = await key('enter');
  assert.match(compact, /Finch +Online/);
  assert.doesNotMatch(compact, /Reading messages/);
  assert.equal(await key('r'), compact);
  assert.match(await key('m'), /Motion full/);
  await key('r');
  transport.send({name:'char', ch:'q'});
  await done;
  assert.equal(session.reading, false);
  await advance(1000);
  assert.equal(transport.take().length, 0);
});

test('the JSX toggle accepts a click during the wipe and Enter after resize', async t => {
  const transport = new MemoryTransport({cells:true,cols:80,rows:24});
  const session = new TerminalSession(transport,{mouse:true});
  t.after(() => session.close());
  const done = runApp(session, ui => friends(ui,{now:()=>0}));
  const frame = transport.take().at(-1);
  const index = frame.ch.join('').indexOf('Toggle Finch');
  assert.ok(index >= 0);
  for (const action of ['press','release']) {
    transport.send({kind:'pointer', action, revision:frame.pointerRevision,
      row:Math.floor(index/frame.cols), col:index%frame.cols, button:0, deltaRows:0,
      shift:false, ctrl:false, alt:false});
  }
  await turn();
  assert.match(transport.take().at(-1).ch.join(''), /1 of 3 online/);
  transport.resize(40,14);
  await turn();
  transport.send({name:'enter'});
  await turn();
  assert.match(transport.take().at(-1).ch.join(''), /2 of 3 online/);
  transport.send({name:'escape'});
  await done;
  assert.equal(session.reading,false);
});

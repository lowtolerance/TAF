import assert from 'node:assert/strict';
import { createElement as h, createView, Menu, type KeyInput } from '@lowtolerance/taf';
import { runApp, type Application } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { capsForTerm, makeCaps } from '@lowtolerance/taf/term/caps';
import { strWidth, truncate } from '@lowtolerance/taf/term/width';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

// One application, unchanged across versions and transport types.
const choose: Application<number, {title:string}> = async ui => {
  const view = createView();
  let choice = -1;
  view.draw(ui.screen, h(Menu, {
    id:'items', items:[ui.services.title, 'Second'],
    onActivate(event) { choice = event.value; },
  }));
  ui.flush();
  assert.equal(view.focused, 'items');
  const down: KeyInput = await ui.key();
  assert.equal(down.name, 'down');
  await view.dispatch(down);
  await ui.push(async child => {
    assert.deepEqual(Object.keys(child.services), []);
    assert.equal((await child.key()).name, 'escape');
  });
  await view.dispatch(await ui.key());
  return choice;
};

for (const profile of ['modern', 'ansi', 'cells'] as const) {
  const transport = profile === 'cells'
    ? new MemoryTransport({cells:true})
    : new MemoryTransport({caps:makeCaps(profile)});
  const session = new TerminalSession(transport);
  try {
    assert.deepEqual([session.cols, session.rows], [80,25]);
    const done = runApp(session, choose, {title:'First'});
    if (transport.cells) {
      for (const name of ['down','escape','enter']) transport.send({name});
    } else {
      // Exercise a fragmented CSI sequence and a split CRLF.
      for (const part of ['\x1b', '[', 'B', '\x1b', '\r', '\n']) transport.send(Buffer.from(part));
    }
    assert.equal(await done, 1);
    assert.equal(session.queue.length, 0);
    const output = transport.cells ? transport.take().map(f => f.ch.join('')).join('')
      : transport.caps.decode(Buffer.concat(transport.take()));
    assert.match(output, /First/);

    const cancel = new AbortController();
    const waiting = session.key(undefined, cancel.signal);
    cancel.abort();
    await assert.rejects(waiting, {name:'AbortError'});
    const pending = session.key();
    await assert.rejects(session.key(0));
    session.post({name:'wake'});
    assert.equal((await pending).name, 'wake');
    transport.resize(40,20);
    transport.resize(132,43);
    session.post({name:'next'});
    assert.equal((await session.key()).name, 'resize');
    assert.deepEqual([session.cols, session.rows], [132,43]);
    assert.equal((await session.key()).name, 'next');
    assert.equal(await session.key(0), null);
  } finally { session.close(); }
}

assert.equal(capsForTerm('syncterm').encoding, 'cp437');
assert.equal(strWidth('A界'), 3);
assert.ok(strWidth(truncate('A界B', 2)) <= 2);
const bytes = new MemoryTransport({caps:makeCaps('ansi')});
const session = new TerminalSession(bytes);
try {
  bytes.send(Uint8Array.of(0x82));
  assert.equal((await session.key()).ch, 'é');
  for (const mode of ['raw','binary'] as const) {
    bytes.send('x');
    bytes.resize(80,25);
    await session[mode](async io => {
      await assert.rejects(session.key(0));
      const received: number[] = [];
      io.onData(chunk => { received.push(...chunk); });
      bytes.send(Uint8Array.of(0x7f, 13, 10));
      assert.deepEqual(received, mode === 'raw' ? [8,13] : [127,13,10]);
    });
    assert.equal((await session.key()).name, 'resize');
    assert.equal(await session.key(0), null);
  }
} finally { session.close(); }

// Input must keep moving when the last accepted frame filled the output buffer.
const slow = new MemoryTransport({cells:true, capacity:1});
const blocked = new TerminalSession(slow);
try {
  for (const label of ['A','B','C']) {
    blocked.screen.put(0, 0, label);
    blocked.flush();
  }
  slow.send({name:'enter'});
  assert.equal((await blocked.key()).name, 'enter');
  assert.equal(slow.take()[0].ch[0], 'A');
  assert.equal(slow.take()[0].ch[0], 'C');
  assert.equal(slow.take().length, 0);
} finally { blocked.close(); }

// These calls must stay ill-typed even when event support arrives.
function typeChecks(cells: MemoryTransport<true>) {
  // @ts-expect-error Byte transports take strings or bytes.
  bytes.send({name:'enter'});
  // @ts-expect-error Cell transports take keys.
  cells.send('abc');
  // @ts-expect-error A timed read may expire.
  const key: Promise<KeyInput> = session.key(5);
}

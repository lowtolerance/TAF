import test from 'node:test';
import assert from 'node:assert/strict';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';

function pair(t, options = {}, sessionOptions = {}) {
  const transport = new MemoryTransport({cols:12, rows:2, ...options});
  const session = new TerminalSession(transport, sessionOptions);
  t.after(() => session.close());
  return {transport, session};
}

test('a child gets its own grants and returns the screen and cursor even on error', async t => {
  const {session} = pair(t, {cells:true});
  let finished;
  const result = await runApp(session, async ui => {
    assert.equal(ui.services.host, 9);
    assert.ok(Object.isFrozen(ui.services));
    ui.screen.put(0, 0, 'parent');
    ui.screen.showCursor(4, 1);
    await assert.rejects(runApp(session, () => {}), /already in use/);
    await assert.rejects(ui.push(child => {
      finished = child;
      assert.deepEqual(child.services, {});
      assert.throws(() => ui.flush(), /suspended/);
      child.screen.clear();
      child.screen.hideCursor();
      throw new Error('cancel child');
    }), /cancel child/);
    assert.ok(finished.signal.aborted);
    assert.throws(() => finished.screen, {name:'AbortError'});
    assert.match(ui.screen.ch.join(''), /^parent/);
    assert.deepEqual(ui.screen.cursor, {x:4, y:1, visible:true});
    return ui.push(child => child.services.answer, {answer:42});
  }, {host:9});
  assert.equal(result, 42);
  assert.equal(await runApp(session, () => 1), 1);
});

test('resize during a child discards stale content and coalesces consecutive events', async t => {
  const {session, transport} = pair(t, {cells:true});
  await runApp(session, async ui => {
    ui.screen.put(0, 0, 'old');
    await ui.push(child => {
      transport.resize(15, 4);
      transport.resize(17, 3);
      child.screen.put(0, 0, 'child');
      child.screen.showCursor(10, 2);
    });
    assert.equal(ui.screen.ch.join(''), ' '.repeat(17 * 3));
    assert.equal(ui.screen.cursor.visible, false);
    assert.deepEqual(await ui.key(), {name:'resize'});
    assert.equal(session.queue.length, 0);
  });
});

test('only one reader, with synchronous handoff on cancellation and disconnect', async t => {
  const {session, transport} = pair(t);
  const controller = new AbortController();
  const first = session.key(1000, controller.signal);
  await assert.rejects(session.key(), /already in use/);
  await assert.rejects(session.binary(() => {}), /already in use/);
  controller.abort(new Error('cancel read'));
  const second = session.key();
  transport.send('x');
  await assert.rejects(first, /cancel read/);
  assert.deepEqual(await second, {name:'char', ch:'x'});
  assert.equal(await session.key(0), null);
  const reading = runApp(session, ui => ui.key());
  transport.close();
  await assert.rejects(reading, Disconnected);
  await assert.rejects(session.key(), Disconnected);
  assert.ok(session.signal.aborted);
  assert.deepEqual(transport.eventNames(), []);
});

test('virtual input is normalized and bounded, including malformed events', async t => {
  const {session, transport} = pair(t, {cells:true}, {maxKeys:1});
  transport.send({name:'tab', shift:true, other:'unused'});
  assert.deepEqual(await session.key(), {name:'backtab'});
  transport.send({name:'char', ch:'a'});
  transport.send({name:'char', ch:'b'});
  assert.equal(session.closed, true);
  const second = pair(t, {cells:true});
  second.transport.send({name:'char', ch:'two'});
  assert.equal(second.session.closed, true);
});

test('a blocked transport delivers queued controls before the newest frame', t => {
  const {session, transport} = pair(t, {capacity:1});
  const take = () => Buffer.concat(transport.take()).toString();
  session.control(Buffer.from('first'));
  session.screen.put(0, 0, 'old');
  session.flush();
  const message = Buffer.from('second');
  session.control(message);
  message.fill(0);
  session.control(Buffer.from('third'));
  session.screen.put(0, 0, 'new');
  session.flush();
  assert.equal(take(), 'first');
  assert.equal(take(), 'secondthird');
  const frame = take();
  assert.match(frame, /new/);
  assert.doesNotMatch(frame, /old/);
  assert.equal(take(), '');
});

test('close restores only a cursor actually hidden on the byte transport', t => {
  const {session, transport} = pair(t);
  session.flush();
  assert.match(transport.take()[0].toString(), /\x1b\[\?25l/);
  session.screen.showCursor(1, 1); // No flush, the client still sees a hidden cursor.
  session.close();
  session.close();
  assert.deepEqual(transport.take(), [Buffer.from('\x1b[?25h')]);

  for (const kind of ['unused', 'visible', 'cells']) {
    const other = pair(t, {cells:kind === 'cells'});
    if (kind !== 'unused') other.session.flush();
    if (kind === 'visible') {
      other.session.screen.showCursor(0, 0);
      other.session.flush();
      other.session.screen.hideCursor();
    }
    other.transport.take();
    other.session.close();
    assert.deepEqual(other.transport.take(), []);
  }
});

test('close leaves active transfers alone and restores the cursor after a raw handoff', async t => {
  for (const mode of ['raw', 'binary']) {
    const {session, transport} = pair(t);
    session.flush();
    const job = session[mode](io => {
      io.write(Buffer.from('payload'));
      transport.take();
      session.close();
    });
    await assert.rejects(job, Disconnected);
    assert.deepEqual(transport.take(), []);
  }
  const {session, transport} = pair(t);
  await session.raw(() => {});
  assert.match(Buffer.concat(transport.take()).toString(), /\x1b\[\?25l/);
  session.close();
  assert.deepEqual(transport.take(), [Buffer.from('\x1b[?25h')]);
});

test('close never retries a failed write or writes to a closed or blocked transport', t => {
  for (const state of ['closed', 'closing', 'blocked', 'frame error', 'reset error']) {
    const {session, transport} = pair(t, {capacity:state === 'blocked' ? 1 : 4});
    const close = t.mock.method(transport, 'close');
    session.flush();
    if (state === 'closed') transport.close();
    if (state === 'closing') transport.closed = true; // Peer close event still pending.
    const error = new Error('write failed');
    const write = t.mock.method(transport, 'write', () => { throw error; });
    if (state === 'frame error') {
      session.screen.put(0, 0, 'next');
      session.flush();
    }
    session.close();
    assert.equal(write.mock.callCount(), state.endsWith('error') ? 1 : 0, state);
    assert.equal(close.mock.callCount(), state === 'closing' ? 0 : 1, state);
    assert.equal(session.closed, true);
    if (state.endsWith('error')) assert.equal(session.signal.reason.cause, error);
  }
});

test('close stops active mouse reporting and respects a blocked final write', async t => {
  for (const capacity of [1, 4]) {
    const {session, transport} = pair(t, {capacity}, {mouse:'sgr'});
    await assert.rejects(runApp(session, ui => {
      ui.openPointer().flush(1);
      transport.take(); // The enable can fill a one-chunk transport.
      transport.take(); // Drain any deferred screen output.
      const write = t.mock.method(transport, 'write');
      session.close();
      assert.equal(write.mock.callCount(), capacity === 1 ? 1 : 2);
    }), Disconnected);
    const reset = '\x1b[?1000l\x1b[?1006l';
    assert.equal(Buffer.concat(transport.take()).toString(), reset + (capacity === 1 ? '' : '\x1b[?25h'));
  }
});

test('binary transfers preserve bytes, wait for drain and release input ownership', async t => {
  const {session, transport} = pair(t, {capacity:1});
  const bytes = Buffer.from([0, 255, 127, 13, 10]);
  let received, handle;
  transport.send('old\x1b[');
  const job = session.binary(async io => {
    handle = io;
    io.onData(chunk => { received = chunk; });
    assert.equal(io.write(bytes), false);
    assert.equal(io.write(Buffer.from('last')), false);
    await io.drain();
    return 7;
  });
  transport.send(bytes);
  assert.deepEqual(received, bytes);
  assert.deepEqual(transport.take(), [bytes]);
  assert.deepEqual(transport.take(), [Buffer.from('last')]);
  assert.equal(await job, 7);
  assert.equal(session.transferring, false);
  assert.throws(() => handle.write(bytes), {name:'AbortError'});
  transport.send('A');
  assert.deepEqual(await session.key(), {name:'char', ch:'A'});
});

test('raw input converts split UTF-8, CR LF and DEL and leaves the decoder clean', async t => {
  const {session, transport} = pair(t);
  const chunks = [], observed = [];
  const raw = session.openRaw(bytes => chunks.push(bytes), {observe:text => observed.push(text)});
  transport.send(Buffer.from([0xc3]));
  transport.send(Buffer.from([0xa9, 13]));
  transport.send(Buffer.from([10, 127]));
  assert.deepEqual(Buffer.concat(chunks), Buffer.from([130, 13, 8]));
  raw.write(Buffer.from([130]));
  await raw.close();
  assert.deepEqual(observed, ['é']);
  assert.ok(Buffer.concat(transport.take()).toString().includes('é'));
  assert.ok(raw.signal.aborted);
  transport.send('\r');
  assert.deepEqual(await session.key(), {name:'enter'});
});

test('stalled output expires, aborts a live transfer and closes exactly once', async t => {
  let expire, delay, closes = 0;
  const clock = {
    setTimeout(fn, ms) { expire = fn; delay = ms; return 0; },
    clearTimeout(id) { assert.equal(id, 0); expire = undefined; },
  };
  const {session, transport} = pair(t, {capacity:1}, {clock, beforeClose:() => closes++});
  const job = session.binary(io => {
    io.write(Buffer.from('queued'));
    return io.drain();
  });
  assert.equal(delay, 5000);
  expire();
  await assert.rejects(job, Disconnected);
  assert.equal(expire, undefined);
  assert.ok(transport.closed);
  assert.equal(closes, 1);
});

test('read cancellation is reused within one app and isolated across child scopes', async t => {
  const {session,transport} = pair(t,{cells:true});
  const read = t.mock.method(session,'key');
  const controller = new AbortController();
  const {signal} = controller;
  await runApp(session,async ui=>{
    const first = ui.key(undefined,signal);
    transport.send({name:'enter'});
    assert.equal((await first).name,'enter');
    await ui.push(async child=>{
      const next = child.key(undefined,signal);
      transport.send({name:'tab'});
      assert.equal((await next).name,'tab');
    });
    const pending = ui.key(undefined,signal);
    const [parent,child,again] = read.mock.calls.map(call=>call.arguments[1]);
    assert.equal(parent,again);
    assert.notEqual(child,parent);
    assert.equal(child.aborted,true);
    assert.equal(parent.aborted,false);
    assert.equal(session.reading,true);
    controller.abort(new Error('stop reading'));
    await assert.rejects(pending,/stop reading/);
    assert.equal(session.reading,false);
    transport.send({name:'escape'});
    await assert.rejects(ui.key(undefined,signal),/stop reading/);
    assert.equal((await ui.key(undefined,new AbortController().signal)).name,'escape');
  });
});

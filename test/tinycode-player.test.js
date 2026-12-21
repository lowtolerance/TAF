import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { demos } from '../examples/tinycode/demos.js';
import { renderFrame } from '../examples/tinycode/engine.js';
import { createPlayer } from '../examples/tinycode/player.js';

// Hold the session's real timers in a manual queue. A jump wakes all due
// callbacks once, just as if the host had been busy until that instant.
function start(t, { index, source, cost = 0, ...options } = {}) {
  let now = 0;
  const timers = new Map();
  const clock = {
    setTimeout(fn, ms) { timers.set(fn, now + ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  const transport = new MemoryTransport({ cells: true, ...options });
  const session = new TerminalSession(transport, { clock });
  const draws = [];
  const player = createPlayer({
    clock: () => now,
    source,
    paint(ui, state) {
      draws.push(state);
      ui.screen.put(0, 0, String(state.f).padStart(3, '0'));
      now += cost;
    },
  });
  const done = runApp(session, player, { index });
  t.after(async () => {
    session.close();
    await done.catch(error => { if (!(error instanceof Disconnected)) throw error; });
    assert.equal(timers.size, 0);
  });
  return {
    transport, session, draws, timers, done,
    get last() { return draws.at(-1); },
    async advance(ms) {
      now += ms;
      for (const [fn, due] of timers) if (due <= now) {
        timers.delete(fn);
        fn();
      }
      await setImmediate();
    },
    async send(key) {
      if (Array.isArray(key)) transport.resize(...key);
      else if (!transport.cells) transport.send(key);
      else transport.send(key.length === 1 ? { name: 'char', ch: key } : { name: key });
      await setImmediate();
    },
  };
}

test('deadline accounts for paint cost, rounds up and skips late ticks in one redraw', async t => {
  const app = start(t, { cost: 7.5 });
  await app.advance(42);
  assert.equal(app.draws.length, 1);
  await app.advance(1);
  assert.equal(app.last.f, 1);
  await app.advance(42); // t = 100 ms including both paints
  assert.equal(app.last.f, 2);
  await app.advance(395);
  assert.deepEqual(app.draws.map(s => s.f), [0, 1, 2, 10]);
  assert.equal(app.draws[0].frame, app.last.frame);
  assert.deepEqual(app.last.frame.snapshot(), renderFrame(demos[0], 10).snapshot());
});

test('both rates complete a loop in eight seconds', async t => {
  for (const fps of [20, 5]) {
    const app = start(t);
    if (fps === 5) await app.send('L');
    for (let i = 1; i <= 8 * fps; i++) {
      await app.advance(1000 / fps);
      assert.equal(app.last.f, i * (20 / fps) % 160);
      app.transport.take();
    }
    await app.send('q');
    assert.equal(await app.done, 0);
  }
});

test('stepping wraps, rate changes keep the displayed frame and restart resumes play', async t => {
  const app = start(t, { index: 1 });
  assert.equal(app.last.demo, demos[1]);
  await app.send('left');
  assert.equal(app.last.f, 159);
  assert.equal(app.last.paused, true);
  await app.send('right');
  assert.equal(app.last.f, 0);
  await app.send('right');
  await app.send('l');
  assert.equal(app.last.fps, 5);
  assert.equal(app.timers.size, 0);
  await app.advance(30_000);
  await app.send(' ');
  assert.equal(app.last.f, 1);
  await app.advance(199);
  assert.equal(app.last.f, 1);
  await app.advance(1);
  assert.equal(app.last.f, 5);
  await app.send('space');
  await app.send('R');
  assert.equal(app.last.f, 0);
  assert.equal(app.last.paused, false);
  await app.send('N');
  assert.equal(app.last.demo, demos[0]);
  assert.equal(app.last.fps, 5);
  await app.send('escape');
  assert.equal(await app.done, 0);
});

test('undersized views suspend elapsed time, still resize and allow quit', async t => {
  const app = start(t);
  await app.advance(100);
  await app.send([65, 22]);
  assert.equal(app.last.small, true);
  assert.equal(app.timers.size, 0);
  await app.advance(20_000);
  await app.send('n');
  await app.send([66, 21]);
  assert.equal(app.last.small, true);
  await app.send([66, 22]);
  assert.equal(app.last.small, false);
  assert.equal(app.last.f, 2);
  await app.advance(50);
  assert.equal(app.last.f, 3);
  await app.send([1, 1]);
  await app.send('Q');
  assert.equal(await app.done, 0);
});

test('source owns input until return and suspends both playing and held views', async t => {
  const grants = [];
  const app = start(t, { source: async ui => {
    grants.push(ui.services);
    await ui.key();
  } });
  await app.advance(50);
  for (const paused of [false, true]) {
    if (paused) await app.send(' ');
    await app.send('s');
    assert.deepEqual(grants.at(-1), { demo: demos[0], f: 1 });
    assert.equal(app.timers.size, 0);
    const count = app.draws.length;
    await app.advance(3000);
    assert.equal(app.draws.length, count);
    await app.send('escape');
    assert.equal(app.last.paused, paused);
    assert.equal(app.last.f, 1);
  }
  const closed = assert.rejects(app.done, Disconnected);
  app.transport.close();
  await closed;
  assert.equal(app.session.reading, false);
});

test('a blocked player coalesces to its latest frame without delaying a second session', async t => {
  const slow = start(t, { capacity: 1 });
  const fast = start(t, { index: 1 });
  assert.equal(fast.transport.take().length, 1);
  for (let i = 1; i <= 4; i++) {
    await Promise.all([slow.advance(50), fast.advance(50)]);
    assert.equal(fast.last.f, i);
    assert.equal(fast.transport.take().length, 1);
  }
  assert.notEqual(slow.last.frame, fast.last.frame);
  const take = () => slow.transport.take().map(frame => frame.ch.slice(0, 3).join(''));
  assert.deepEqual(take(), ['000']);
  assert.deepEqual(take(), ['004']);
  assert.deepEqual(take(), []);
  await slow.advance(50);
  const closed = assert.rejects(slow.done, Disconnected);
  await slow.advance(5000);
  await closed;
  assert.equal(slow.session.closed, true);
  assert.equal(slow.timers.size, 0);
  assert.equal(fast.session.reading, true);
});

test('exclusive byte transfers cannot race the active player or advance a suspended one', async t => {
  for (const mode of ['raw', 'binary']) {
    const transfer = Promise.withResolvers();
    const app = start(t, { cells: false, source: () => app.session[mode](() => transfer.promise) });
    await assert.rejects(app.session[mode](() => {}), /Input already in use/);
    await app.send('s');
    assert.equal(app.session.transferring, true);
    app.transport.take();
    await app.advance(10_000);
    assert.deepEqual(app.transport.take(), []);
    transfer.resolve();
    await setImmediate();
    assert.equal(app.session.transferring, false);
    assert.equal(app.last.f, 0);
    await app.advance(50);
    assert.equal(app.last.f, 1);
    await app.send('q');
    await app.done;
  }
});

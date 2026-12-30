import test from 'node:test';
import assert from 'node:assert/strict';
import { Screen } from '@lowtolerance/taf/term/screen';
import { makeCaps } from '@lowtolerance/taf/term/caps';

test('front planes remain readable and writable before rendering and reset on every resize', () => {
  const screen = new Screen(3, 2);
  const front = ['pch', 'pfg', 'pbg', 'pat'];
  for (const [cols, rows] of [[3, 2], [2, 3], [1, 1]]) {
    const n = screen.cols * screen.rows;
    assert.deepEqual(screen.pch, new Array(n).fill(null));
    assert.deepEqual(screen.pfg, new Int32Array(n));
    assert.deepEqual(screen.pbg, new Int32Array(n));
    assert.deepEqual(screen.pat, new Uint8Array(n));
    const old = {};
    for (const key of front) {
      assert.ok(Object.keys(screen).includes(key));
      const replacement = screen[key].slice();
      screen[key] = replacement;
      assert.equal(screen[key], replacement);
      old[key] = replacement;
      replacement[0] = key === 'pch' ? 'A' : 7;
    }
    assert.deepEqual(screen.get(0, 0), { ch: ' ', fg: -1, bg: -1, at: 0 });
    screen.resize(cols, rows);
    for (const key of front) {
      assert.notEqual(screen[key], old[key]);
      assert.equal(screen[key].length, cols * rows);
      assert.equal(old[key][0], key === 'pch' ? 'A' : 7);
    }
  }
});

test('frame-only resizes preserve detached snapshots and independent transfer ownership', () => {
  const screen = new Screen(4, 1);
  screen.put(0, 0, '界AB', { fg: 1, bg: 2, at: 4 });
  const saved = screen.snapshot();
  const retained = structuredClone(saved);
  const next = screen.snapshot();
  structuredClone(next.fg, { transfer: [next.fg.buffer] });
  assert.equal(next.fg.length, 0);
  assert.deepEqual(next.bg, saved.bg);
  assert.deepEqual(next.at, saved.at);
  assert.deepEqual(screen.snapshot(), retained);
  for (const [cols, rows] of [[40, 14], [132, 43], [4, 1]]) {
    screen.resize(cols, rows);
    screen.clear({ fg: 9, bg: 3, at: 8 });
    screen.restore(saved);
  }
  assert.deepEqual(screen.snapshot(), retained);
  screen.clear();
  assert.deepEqual(saved, retained);
});

test('first render after frame-only resizes matches a fresh screen across profile changes', () => {
  const screen = new Screen(80, 25);
  screen.resize(132, 43);
  screen.resize(6, 2);
  const fresh = new Screen(6, 2);
  for (const s of [screen, fresh]) {
    s.put(0, 0, '界█', { fg: 12, bg: 5, at: 1 });
    s.put(5, 1, '!');
    s.showCursor(1, 1);
  }
  // The reference's front planes already exist and contain stale values.
  fresh.pch.fill('x');
  fresh.pfg.fill(1);
  fresh.pbg.fill(2);
  fresh.pat.fill(4);
  for (const profile of ['modern', 'ansi', 'modern']) {
    const caps = makeCaps(profile);
    const output = screen.render(caps);
    assert.match(output, /\x1b\[2J/);
    assert.equal(output, fresh.render(caps));
    for (const key of ['pch', 'pfg', 'pbg', 'pat']) assert.deepEqual(screen[key], fresh[key]);
    assert.equal(screen.render(caps), '');
    screen.invalidate();
    assert.equal(screen.render(caps), output);
  }
});

test('proxied screens and subclass fields keep their front buffers across resize', () => {
  class Panel extends Screen { pfg = new Int32Array(2); }
  for (const screen of [new Panel(2,1), new Proxy(new Screen(2,1), {})]) {
    const prior = screen.pfg;
    screen.resize(3,1);
    screen.put(0,0,'hey');
    assert.equal(screen.pfg.length,3);
    assert.notEqual(screen.pfg,prior);
    assert.match(screen.render(makeCaps('modern')),/hey/);
    assert.equal(screen.render(makeCaps('modern')),'');
  }
});

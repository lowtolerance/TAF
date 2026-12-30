import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession } from '@lowtolerance/taf/session';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { atlas as original } from '../examples/signal-atlas.js';
import { atlas as pilot } from '../examples/atlas-jsx/pilot.js';

// Recorded before the receiver was factored out at lowtolerance/TAF a296f1b.
// Investigate differences before deliberately changing these references.
const baseline = JSON.parse(readFileSync(new URL('./reference/atlas-frames.json', import.meta.url), 'utf8'));

const home = 'S I G N A L   A T L A S', small = 'Resize to 40x12', child = 'RECEIVER';
// Each step pairs a visible screen marker with the input to send at that read.
const scenarios = [
  { size: [32, 9], steps: [[small, 'q']], result: [] },
  { size: [80, 25], steps: [
    [home, 'down'], ['> 031.7', 'enter'], [child, 'enter'], ['1 / 7', 'q'],
  ], result: [1] },
  { size: [132, 43], steps: [
    [home, 'enter'], [child, 'escape'], ['0 / 7', 'q'],
  ], result: [] },
  { size: [40, 12], steps: [
    [home, 'enter'], [child, [32, 9]], [small, [80, 25]], [child, 'enter'],
    ['1 / 7', 'enter'], ['Forget', 'escape'], ['1 / 7', 'q'],
  ], result: [0] },
];
const keys = { down: '\x1b[B', enter: '\r', escape: '\x1b', q: 'q' };

// Use fixed field order, numeric cells and raw payload bytes for portability.
// A frozen baseline catches regressions shared by both apps' runtime.
function fingerprint(frame) {
  const {cols, rows, ch, fg, bg, at, cursor} = frame;
  const data = Buffer.isBuffer(frame) ? frame : JSON.stringify(
    [cols, rows, ch, [...fg], [...bg], [...at], cursor.visible, cursor.x, cursor.y]);
  return createHash('sha256').update(data).digest('hex');
}

async function capture(app, profile, { size: [cols, rows], steps, result }, label, cellArt='native') {
  const cells = profile === 'cells';
  const transport = new MemoryTransport({ cols, rows, cells, caps: makeCaps(cells ? 'web' : profile,{cellArt}) });
  const frames = [];
  // Complete a lone Escape explicitly. No sleeps or races with the decoder.
  const timers = new Set();
  const clock = {
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  class ScriptedSession extends TerminalSession {
    key(ms, signal) {
      const index = frames.length;
      const where = `${label}, frame ${index + 1}`;
      assert.ok(index < steps.length, `${where}: unexpected read`);
      const [marker, input] = steps[index];
      const writes = transport.take();
      assert.equal(writes.length, 1, `${where}: expected one frame before input`);
      assert.ok(this.screen.ch.join('').includes(marker), `${where}: missing ${marker}`);
      if (cells) assert.equal(writes[0].cursor.visible, false, where);
      else assert.ok(Buffer.isBuffer(writes[0]) && writes[0].length > 0, where);
      frames.push(writes[0]);
      if (Array.isArray(input)) transport.resize(...input);
      else if (cells) transport.send(input === 'q' ? { name: 'char', ch: 'q' } : { name: input });
      else {
        transport.send(Buffer.from(keys[input], 'ascii'));
        if (input === 'escape') {
          assert.equal(timers.size, 1, where);
          for (const fire of [...timers]) fire();
        }
      }
      assert.equal(timers.size, 0, where);
      assert.equal(this.queue.length, 1, `${where}: expected one input`);
      return super.key(ms, signal);
    }
  }
  const session = new ScriptedSession(transport, { clock });
  try {
    const saved = await runApp(session, app);
    assert.deepEqual(saved, result, `${label}: bookmark result`);
    assert.equal(frames.length, steps.length, `${label}: exited early`);
    assert.deepEqual(transport.take(), [], `${label}: extra output at exit`);
    return frames;
  } finally {
    session.close();
  }
}

for (const profile of ['cells', 'modern', 'ansi']) {
  for (const scenario of scenarios) {
    const label = `${profile} ${scenario.size.join('x')}`;
    test(`Signal Atlas JSX parity, ${label}`, async () => {
      const expected = await capture(original, profile, scenario, 'original');
      assert.equal(expected.length, baseline[label].length);
      for (const [i, frame] of expected.entries()) {
        assert.equal(fingerprint(frame), baseline[label][i], `original drift at frame ${i + 1}`);
      }
      const actual = await capture(pilot, profile, scenario, 'JSX');
      for (const [i, frame] of expected.entries()) {
        assert.deepEqual(actual[i], frame, `JSX mismatch at frame ${i + 1}`);
      }
    });
  }
}

test('Signal Atlas centers the receiver labels against an odd number of columns', async () => {
  const scenario = { size: [81, 24], steps: [
    [home, 'enter'], [child, 'enter'], ['1 / 7', 'enter'], ['Forget', 'enter'], ['0 / 7', 'q'],
  ], result: [] };
  const expected = await capture(original, 'cells', scenario, 'original');
  assert.deepEqual(await capture(pilot, 'cells', scenario, 'JSX'), expected);
});

// Keep the immutable native byte baseline above. Separately ensure that the
// new projection stays identical for both implementations of the same app.
for (const scenario of scenarios) test('Signal Atlas balanced wire parity '+scenario.size.join('x'),async()=>{
  const a=await capture(original,'modern',scenario,'original','balanced');
  assert.deepEqual(await capture(pilot,'modern',scenario,'JSX','balanced'),a);
});

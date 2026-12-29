import test from 'node:test';
import assert from 'node:assert/strict';
import { FramePace } from '../src/term/frame-pace.js';

test('presentation pays for actual bytes including probes and follows live budgets without banking idle credit', () => {
  let now = 0;
  const link = { bytes: 1000, bytesPerSecond: 10000, probe() { this.bytes += 4; } };
  const pace = new FramePace(link, () => now);
  assert.ok(pace.ready());
  link.bytes += 996;
  pace.sent();
  now = 50;
  assert.equal(pace.ready(), false);
  link.bytesPerSecond = 20000;
  now = 62;
  assert.equal(pace.ready(), false);
  now = 75;
  assert.ok(pace.ready());
  now = 5000;
  assert.ok(pace.ready());
  link.bytes += 996;
  pace.sent();
  now = 5037;
  assert.equal(pace.ready(), false);
  now = 5050;
  assert.ok(pace.ready());
  assert.equal(pace.skipped, 3);
  assert.equal(pace.painted, 2);
});

test('unanswered probes have a bounded window and do not freeze silent terminals', () => {
  let now = 0, sent = 0;
  const link = { heard: 0, probe() { sent++; } };
  const pace = new FramePace(link, () => now);
  for (; now < 1000; now += 20) {
    assert.ok(pace.ready());
    pace.sent();
  }
  assert.equal(sent, 4);
  link.heard++;
  assert.equal(pace.ready(), false);
  assert.equal(pace.latency, 1000);
  now = 1100;
  assert.equal(pace.ready(), false);
  now = 1400;
  assert.ok(pace.ready());
  pace.sent();
  assert.equal(sent, 5);
  now = 2050;
  assert.ok(pace.ready());
  assert.equal(pace.latency, 0);
});

test('delayed status replies reduce presentations and recover independently of other callers', () => {
  let now = 0;
  const pending = [], link = { probe() { pending.push(now); } };
  const pace = new FramePace(link, () => now), other = new FramePace({}, () => now);
  const segment = (end, delay) => {
    const start = pace.painted;
    for (; now < end; now += 20) {
      while (pending.length && now - pending[0] >= delay) {
        pending.shift();
        pace.heard();
      }
      if (pace.ready()) pace.sent();
      if (other.ready()) other.sent();
      assert.ok(pending.length <= 4);
    }
    return pace.painted - start;
  };
  segment(1000, 400);
  const slow = segment(2000, 400);
  assert.ok(slow > 0 && slow <= 10);
  segment(3000, 20);
  assert.equal(segment(4000, 20), 50);
  assert.equal(other.painted, 200);
  link.busy = true;
  assert.equal(pace.ready(), false);
  assert.ok(other.ready());
});

test('100 ms probe samples and fractional frame times retain all 30 fps on an uncongested link', () => {
  let now = 0;
  const receipts = [], link = { heard: 0, bytes: 0, bytesPerSecond: 96000,
    probe() { receipts.push(now + 99); } };
  const pace = new FramePace(link, () => now);
  for (let i = 0; i < 240; i++) {
    now = i * 1000 / 30;
    while (receipts[0] <= now) { receipts.shift(); link.heard++; }
    assert.ok(pace.ready());
    link.bytes += i % 2 ? 2000 : 3500;
    pace.sent();
  }
  assert.equal(pace.painted, 240);
});

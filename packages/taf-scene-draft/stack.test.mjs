import assert from 'node:assert/strict';
import test from 'node:test';
import { Encoder, quantize } from './encoder.mjs';
import { Engine } from './engine.mjs';
import { HOLE, LIFT, Stack } from './stack.mjs';
import { FRAME, MESH, writeArt } from './stretch.mjs';
import { Out } from './wire.mjs';

const ONE = 65536,
  setup = { size: [64, 32], surfaces: [[64, 32], [64, 32]], stack: { layers: 3 }, together: true, camera: 'plain', colors: [0] };
const map = o => ({ kind: 1, level: 1, share: 63, kx: ONE, ky: ONE, dq: ONE, a: ONE, e: ONE, dx: ONE, maskX: 511, maskY: 511, rows: {}, ...o });
const plain = (base, hole = false) => Uint32Array.from({ length: 64 }, (_, i) => (hole && i % 3 === 0 ? HOLE : base + 1 + (i % 15)));
function link() {
  const server = new Engine(setup), client = new Engine(setup), encoder = new Encoder({});
  return want => {
    const o = new Out();
    server.stack.write(o, want);
    server.stack.repairs = [];
    server.stack.draw(server.g.b);
    const truth = Uint32Array.from(server.g.b, c => c & 0xffffff);
    server.stack.repair(o, server.g.b, truth);
    const packet = encoder.frame({ groups: [[{ k: 'stack', bytes: o.b }]], list: quantize([['stack']], 1, 64, 32) });
    assert.deepEqual(Uint32Array.from(client.frame(packet).picture, c => c & 0xffffff), truth);
    return { truth, bytes: packet.length };
  };
}
const colors = Array.from({ length: 64 }, (_, i) => [i, (i * 0x040810) & 0xf8f8f8]);

test('layers scroll, stretch, turn and mix the same on both sides', () => {
  const send = link(),
    squares = [[0, plain(0)], [1, plain(16, true)], [2, Uint32Array.from({ length: 64 }, (_, i) => 0x1000000 | (i * 0x030507))]],
    cells = [0, 1, 2].flatMap(m => Array.from({ length: 24 }, (_, i) => [m, (i >> 3) * 512 + (i & 7), (i + m) % 3 | ((i & 3) << 14)]));
  send({ layers: [map({ level: 2, share: 20 }), map({ map: 1, share: 40 })], palette: colors, squares, cells });
  let last;
  for (let f = 1; f < 12; f++) last = send({ layers: [map({ level: 2, share: 20, x: f * ONE }), map({ map: 1, kx: ONE + f * 900, dy: f * 500, rows: { y: Int32Array.from({ length: 32 }, (_, l) => ((l + f) % 7) * ONE) } })], mode: f % 3 });
  assert.ok(last.bytes < 120);
});

test('a scale list read along a slanted line can hide pixels and show the next layer there', () => {
  const send = link(),
    scales = Array.from({ length: 64 }, (_, i) => [100 + i, ONE + i * 1000, i % 5 === 0 ? 1 : 0]),
    cells = [0, 1].flatMap(m => Array.from({ length: 4096 }, (_, i) => [m, (i >> 6) * 512 + (i & 63), m]));
  const { truth } = send({ layers: [map({ scaled: 3, scaleAt: 100, scaleX: ONE / 4, scaleY: ONE / 2 }), map({ map: 1, after: 1 })], palette: colors, scales, squares: [[0, plain(0)], [1, plain(16)]], cells });
  assert.equal(truth[0], (17 * 0x040810) & 0xf8f8f8);
  assert.equal(truth[4], (((4 & 7) + 1) * 0x040810) & 0xf8f8f8);
});

test('a lifted square wins over a higher layer', () => {
  const send = link(),
    { truth } = send({ layers: [map({ level: 2 }), map({ map: 1, level: 2 })], palette: colors, squares: [[0, plain(0)], [1, plain(16).map(c => c | LIFT)]], cells: [[0, 0, 0], [1, 0, 1]] });
  assert.equal(truth[0], (17 * 0x040810) & 0xf8f8f8);
});

test('stretched pictures reach the client, and a broken stack is refused', () => {
  const server = new Engine(setup), client = new Engine(setup), encoder = new Encoder({}), px = Uint16Array.from({ length: 64 }, (_, i) => i % 16),
    look = (k, flags, smooth = 0) => [k, smooth ? 4 : 0, flags, 1, 15, 0, 0, 0, 0, 0, 0, 0, 0, smooth];
  for (let f = 0; f < 6; f++) {
    const edits = [], add = e => { server.edit(e); edits.push(e); };
    if (!f) add({ k: 'art', at: 0, w: 8, h: 8, px });
    const o = new Out(), list = [
      { l: [0], rest: [0], xy: [0, 0, 64, 32] },
      { l: [11, 63, 31, 4, 4, 40, 28], rest: [], xy: [] },
      { l: look(7, FRAME), rest: [0, 0x8000], xy: [2 + f, 3, 30, 1 + f, 40, 25, 5, 29] },
      { l: look(8, MESH), rest: [0, 0x8010], xy: [30, 5 + f, 20, 20] },
      { l: look(7, 0, 1), rest: [0, 0x8421, ...Array.from({ length: 12 }, (_, i) => i * 2)], xy: [10, 10, 50, 12, 44, 30, 8, 24] },
    ];
    const drawn = server.shapes(f & 1).coder.write(o, list);
    add({ k: 'shapes', at: f & 1, bytes: o.b, list: drawn });
    client.frame(encoder.frame({ groups: [edits], list: [] }));
    assert.deepEqual(client.surfaces[f & 1].b, server.surfaces[f & 1].b);
    assert.ok(client.surfaces[f & 1].b.some(Boolean));
  }
  const s = new Stack({ size: [8, 8], layers: 1 }, []), bad = new Out();
  bad.b.push(0, 255, 255, 255, 15);
  assert.throws(() => s.read({ b: Uint8Array.from(bad.b), i: 0, u() { return 1e9; }, v() { return 0; } }), /Bad stack/);
  writeArt(new Out(), { at: 0, w: 8, h: 8, px });
});

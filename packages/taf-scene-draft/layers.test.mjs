import assert from 'node:assert/strict';
import test from 'node:test';
import { Encoder, quantize } from './encoder.mjs';
import { Engine } from './engine.mjs';

const W = 64,
  H = 48,
  colors = Array.from({ length: 32768 }, (_, i) => i);
const setup = {
  size: [W, H],
  page: [32, 32],
  pages: 8,
  block: 1,
  depth: 4,
  banks: 256,
  palette: 64,
  sprites: 4,
  sized: true,
  second: true,
  tables: 8,
  colors,
};
const solid = v => new Uint8Array(64).fill(v);
const base = [
  { k: 'tiles', at: 0, data: [solid(0), solid(1), solid(2), solid(3), solid(4)] },
  { k: 'bank', at: 0, slot: 0, n: 5 },
  { k: 'palette', at: 0, data: [0, 11, 22, 33, 44] },
];
const cells = (page, x, y, w, h, v, look) => [
  { k: 'cells', page, x, y, w, h, data: Array(w * h).fill(v) },
  ...(look ? [{ k: 'attrs', page, x, y, w, h, data: Array(w * h).fill(look) }] : []),
];
const table = (at, values) => {
  let last = 0;
  return {
    k: 'table',
    at,
    data: values.map(v => {
      const d = v - last;
      last = v;
      return d;
    }),
  };
};
const start = (extra = {}) => {
  const encoder = new Encoder({ depth: 4 }),
    engine = new Engine({ ...setup, ...extra });
  return (ops, edits = [], more = {}) => engine.frame(encoder.frame({ groups: [edits], list: quantize(ops, 1, W, H), ...more }));
};
const at = (p, x, y) => p[y * W + x];
const plane = (page, tag, o = {}) => [
  'plane',
  0,
  0,
  16,
  0,
  H,
  o.x ?? 0,
  o.y ?? 0,
  page,
  1,
  1,
  o.pri ?? 0,
  tag,
  o.mask ?? 0,
  o.mosaic ?? 0,
  o.xs ?? 0,
  0,
];

test('see-through layers stack in list order, and front tiles can go on top', () => {
  const draw = start(),
    edits = [...base, ...cells(0, 0, 0, 4, 6, 1), ...cells(1, 2, 0, 1, 6, 2, 64), ...cells(1, 3, 0, 1, 6, 3)];
  const { picture: p } = draw([['fill', 0, H, 7], plane(1, 1, { pri: 1 }), plane(0, 0), plane(1, 1, { pri: 2 })], edits);
  assert.deepEqual([at(p, 0, 0), at(p, 16, 0), at(p, 24, 0), at(p, 40, 0)], [11, 22, 11, 7]);
});

test('a scroll table moves each line, and a window table hides part of it', () => {
  const draw = start(),
    lines = Array.from({ length: H }, (_, l) => l),
    all = v => Array(H).fill(v);
  let p = draw([['fill', 0, H, 0], plane(0, 0, { xs: 1 })], [...base, ...cells(0, 8, 0, 1, 6, 1), table(0, lines)]).picture;
  assert.deepEqual([at(p, 63, 0), at(p, 63, 1), at(p, 54, 10), at(p, 53, 10)], [0, 11, 11, 0]);
  p = draw(
    [['fill', 0, H, 0], plane(0, 0, { mask: 2 })],
    [...cells(0, 0, 0, 8, 6, 2), table(1, all(10)), table(2, all(20)), table(3, all(30)), table(4, all(31))],
  ).picture;
  assert.deepEqual([at(p, 9, 5), at(p, 10, 5), at(p, 19, 5), at(p, 20, 5), at(p, 30, 5), at(p, 31, 5)], [0, 22, 22, 0, 22, 0]);
});

test('large sprites count tiles down each column, and the first one wins before priority is applied', () => {
  const draw = start(),
    put = list => ({ k: 'sprites', data: list.map(([i, ...s]) => [i, s.map((v, j) => v - [0, 9999, 0, 0, 0x11][j])]) });
  const objects = pri => ['objects', 0, 0, 0, H, 20, 40, pri, 4, 0];
  let p = draw([['fill', 0, H, 0], objects(0)], [...base, put([[0, 0, 0, 1, 0, 0x22]])]).picture;
  assert.deepEqual([at(p, 0, 0), at(p, 0, 8), at(p, 8, 0), at(p, 8, 8)], [11, 22, 33, 44]);
  p = draw([['fill', 0, H, 0], objects(0), objects(1)], [{ k: 'sprites', data: [[1, [0, -9999, 1, 64, 0]]] }]).picture;
  assert.equal(at(p, 0, 0), 11);
});

test('two pictures blend in five-bit steps, then brightness is applied', () => {
  const draw = start(),
    c = (r, g, b) => r | (g << 5) | (b << 10);
  const ops = how => [
    ['target', 1],
    ['fill', 0, H, 0],
    plane(1, 1),
    ['target', 0],
    ['fill', 0, H, 0],
    plane(0, 0),
    ['mix', 0, H, how, 1, c(1, 1, 1), 0],
    ['light', 0, H, 15],
  ];
  const edits = [
    ...base.slice(0, 2),
    { k: 'palette', at: 0, data: [0, c(20, 10, 0), c(20, 4, 6)] },
    ...cells(0, 0, 0, 8, 6, 1),
    ...cells(1, 0, 0, 4, 6, 2),
  ];
  const rgb = (r, g, b) => [r, g, b].reduce((n, v) => (n << 8) | (v << 3) | (v >> 2), 0);
  let p = draw(ops(4), edits).picture;
  assert.deepEqual([at(p, 0, 0), at(p, 40, 0)], [rgb(31, 14, 6), rgb(21, 11, 1)]);
  p = draw(ops(4 | 2)).picture;
  assert.deepEqual([at(p, 0, 0), at(p, 40, 0)], [rgb(20, 7, 3), rgb(21, 11, 1)]);
  p = draw(ops(4 | 1)).picture;
  assert.equal(at(p, 0, 0), rgb(0, 6, 0));
});

test('a map can turn a quarter and scale up', () => {
  const draw = start({ pages: 16 }),
    edits = [...base, ...cells(0, 1, 0, 1, 1, 1)];
  const turn = (x, y, dx, dy, ex, ey) => ['turn', 0, 0, H, x, y, dx, dy, ex, ey, 0, 0, 1, 0, 0, 0, 1024];
  let p = draw([['fill', 0, H, 0], turn(0, -256, 128, 0, 0, 256)], edits).picture;
  assert.deepEqual([at(p, 15, 0), at(p, 16, 0), at(p, 31, 7), at(p, 32, 0), at(p, 16, 8)], [0, 11, 11, 0, 0]);
  p = draw([['fill', 0, H, 0], turn(-256, 0, 0, 256, 256, 0)]).picture;
  assert.deepEqual([at(p, 0, 7), at(p, 0, 8), at(p, 7, 15), at(p, 8, 8)], [0, 11, 11, 0]);
});

const rises = (s, level) => {
  let n = 0;
  for (let i = 2; i < s.length; i += 2) if (s[i] > level && s[i - 2] <= level) n++;
  return n;
};
test('a recording arrives in pieces, loops and plays at any pitch', () => {
  // One loud step up and down every 32 samples, packed with no prediction.
  const block = (hi, lo) => [0xb0, ...Array(4).fill((hi << 4) | hi), ...Array(4).fill((lo << 4) | lo)],
    data = Uint8Array.from([...block(7, 9), ...block(7, 9)]);
  const draw = start({ player: { rate: 32000, samples: 1 } }),
    piece = (from, n) => ({ k: 'sample', at: 0, from, size: 18, loop: 0, data: data.subarray(from, from + n) });
  const on = [
    [0, 0, 1],
    [0, 1, 4096],
    [0, 2, 256],
    [0, 4, 128],
    [0, 5, 128],
  ];
  let s = draw([['fill', 0, H, 0]], [piece(0, 9)], { notes: { total: 1000, events: on } }).samples;
  assert.ok(s[8] > 0, 'plays the half it has');
  assert.ok(
    s.slice(40, 56).every(v => v === 0),
    'keeps time in silence through the half it lacks',
  );
  s = draw([['fill', 0, H, 0]], [piece(9, 9)], { notes: { total: 32000, events: [[0, 1, 2048]] } }).samples;
  assert.ok(Math.abs(rises(s, 0) - 1000) <= 2, String(rises(s, 0)));
});

test('an FM voice plays its pitch and fades out', () => {
  const draw = start({ player: { rate: 48000, fm: 1 } }),
    op = i => 8 + i * 4,
    step = Math.round((440 / 48000) * 1048576);
  const on = [
    [0, 1, 7],
    [0, op(0), step],
    [0, op(0) + 1, 0],
    [0, op(0) + 3, 0],
    [0, 0, 1],
    [0, 2, 3],
  ];
  const s = draw([['fill', 0, H, 0]], [], { notes: { total: 48000, events: on } }).samples;
  assert.ok(Math.abs(rises(s, 0) - 440) <= 1, String(rises(s, 0)));
  draw([['fill', 0, H, 0]], [], { notes: { total: 48000, events: [[0, op(0) + 2, 4096]] } });
  assert.ok(draw([['fill', 0, H, 0]], [], { notes: { total: 1000, events: [] } }).samples.every(v => v === 0));
});

test('a drawing list that runs past its end is refused', () => {
  const engine = new Engine(setup);
  assert.throws(() => engine.frame(Buffer.from([0, 1, 0, 5])), /Nothing to keep/);
  assert.throws(() => engine.frame(Buffer.from([0, 1, 0])), /ended early/);
});

test('a redrawn tile arrives as its difference from another, even when two trade places', () => {
  const encoder = new Encoder({ depth: 4 }),
    engine = new Engine({ ...setup }),
    fill = v => new Uint8Array(64).fill(v),
    send = edits => engine.frame(encoder.frame({ groups: [edits], list: quantize([['fill', 0, H, 0]], 1, W, H) }));
  send([{ k: 'redraw', depth: 4, n: [3, 4], at: [10, 11], data: [fill(5), fill(9)] }]);
  assert.deepEqual([engine.shown(3, 4)[0], engine.shown(4, 4)[0]], [5, 9]);
  // Number 3 is drawn from 4, and 4 from 5, so the first must not change what the second reads.
  send([{ k: 'redraw', depth: 4, off: 1, n: [3, 4], at: [12, 13], data: [fill(8), fill(1)], was: [fill(9), engine.shown(5, 4)] }]);
  assert.deepEqual([engine.shown(3, 4)[0], engine.shown(4, 4)[0]], [8, 1]);
  send([{ k: 'banks', runs: [[3, 10, 2], [7, 12, 1]] }]);
  assert.deepEqual([3, 4, 7].map(n => engine.shown(n, 4)[0]), [5, 9, 8]);
});

test('columns can scroll on their own', () => {
  const draw = start(),
    one = [...Array(H)].fill(0);
  one[1] = 1 + 8; // The second column reads from eight pixels down, whatever the layer does.
  const ops = down => [['fill', 0, H, 7], ['columns', 0, 0, 16, 0, H, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, down]];
  const edits = [...base, ...cells(0, 0, 0, 4, 1, 1), ...cells(0, 0, 1, 4, 1, 2), table(0, one)];
  const { picture: p } = draw(ops(1), edits);
  assert.deepEqual([at(p, 0, 0), at(p, 8, 0), at(p, 16, 0)], [11, 22, 11]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { canvas } from './canvas.mjs';
import { Encoder, quantize } from './encoder.mjs';
import { Engine } from './engine.mjs';

const colors = Array.from({ length: 256 }, (_, i) => i * 0x010203);
const solid = v => new Uint8Array(64).fill(v);
const ramp = Uint8Array.from({ length: 64 }, (_, i) => (i % 8 ? 0 : 1)); // A line down the left edge
const base = [
  { k: 'tiles', at: 0, data: [solid(0), solid(1), solid(2), ramp] },
  { k: 'bank', at: 0, slot: 0, n: 4 },
  { k: 'palette', at: 0, data: [10, 11, 12, 13] },
  { k: 'palette', at: 16, data: [0, 21, 22, 23] },
];
const start = () => {
  const encoder = new Encoder(),
    engine = new Engine({ size: [64, 48], colors });
  return (ops, ...groups) =>
    engine.frame(encoder.frame({ groups: groups.length ? groups : [[]], list: quantize(ops, 1, 64, 48) })).picture;
};
const at = (p, x, y) => p[y * 64 + x];
const view = (y0, y1, x, y) => ['tiles', 0, 0, y0, y1, x, y, 0, 0x1100];
const cells = (x, y, w, h, v) => ({ k: 'cells', page: 0, x, y, w, h, data: Array(w * h).fill(v) });
const put = (...s) => ({ k: 'sprites', data: s.map(([i, x, y, tile, look]) => [i, [x, y - 9999, tile, look]]) });

test('a map scrolls, wraps and splits into bands', () => {
  const draw = start();
  let p = draw([view(0, 48, 0, 0)], [...base, cells(1, 0, 1, 6, 1)]);
  assert.deepEqual(
    [at(p, 7, 0), at(p, 8, 0), at(p, 15, 47), at(p, 16, 0)],
    [10, 11, 11, 10].map(i => colors[i]),
  );
  p = draw([view(0, 16, 0, 0), view(16, 48, 5, 16)]);
  assert.deepEqual(
    [at(p, 8, 15), at(p, 3, 16), at(p, 10, 16), at(p, 11, 16)],
    [11, 11, 11, 10].map(i => colors[i]),
  );
  p = draw([view(0, 48, 508, 476)]); // Four pixels before the far corner of a two by two page area
  assert.deepEqual(
    [at(p, 11, 4), at(p, 12, 4), at(p, 12, 3)],
    [10, 11, 10].map(i => colors[i]),
  );
});

test('memory can change partway down the screen', () => {
  const p = start()(
    [view(0, 20, 0, 0), ['mark'], view(20, 48, 0, 20)],
    [...base, cells(0, 0, 8, 6, 1)],
    [{ k: 'palette', at: 1, data: [99] }],
  );
  assert.deepEqual([at(p, 0, 19), at(p, 0, 20)], [colors[11], colors[99]]);
});

test('sprites flip, hide behind the background and respect a line limit', () => {
  const draw = start(),
    sprites = limit => ['sprites', 0, 16, 0, 48, 1, limit, 0];
  let p = draw(
    [view(0, 48, 0, 0), sprites(8)],
    [
      ...base,
      cells(0, 0, 1, 6, 1),
      put([0, 0, 0, 1, 64], [1, 0, 0, 2, 0], [2, 20, 0, 3, 16], [3, 30, 0, 2, 64], [4, 40, 0, 2, 0]),
    ],
  );
  // Sprite 0 beats sprite 1 even though it then goes behind the background.
  assert.equal(at(p, 0, 0), colors[11]);
  assert.deepEqual(
    [at(p, 20, 0), at(p, 27, 0), at(p, 30, 0), at(p, 40, 0)],
    [10, 21, 22, 22].map(i => colors[i]),
  );
  p = draw([view(0, 48, 0, 0), sprites(4)]);
  assert.deepEqual(
    [at(p, 30, 0), at(p, 40, 0)],
    [22, 10].map(i => colors[i]),
  );
});

test('pictures wrap, slide and carry translucent colors, and patches land last', () => {
  const pic = canvas(16, 4, 0x400000),
    glassy = canvas(8, 8, -2),
    encoder = new Encoder();
  pic.b[0] = 0xffffff;
  const engine = new Engine({ size: [64, 48], colors, precision: 64 }, [pic, { ...glassy, glass: [[0x0000ff, 0.5]] }]);
  const list = quantize(
    [
      ['image', 0, -4, 2, 1, 1],
      ['image', 1, 0, 0, 0, 0],
    ],
    64,
    64,
    48,
  );
  const p = engine.frame(encoder.frame({ list, patches: [[5, [7, 8]]] })).picture;
  assert.deepEqual(
    [at(p, 12, 2), at(p, 28, 2), at(p, 13, 3), at(p, 5, 0), at(p, 6, 0)],
    [0xffffff, 0xffffff, 0x400000, colors[7], colors[8]],
  );
  assert.equal(at(p, 0, 3), 0x20007f);
});

test('an unchanged frame costs a few bytes and a scrolled one a few more', () => {
  const encoder = new Encoder(),
    scene = x => ({ list: quantize([view(0, 48, x, 0), ['sprites', 0, 16, 0, 48, 1, 8, 0]], 1, 64, 48) });
  encoder.frame({ groups: [base], ...scene(0) });
  assert.ok(encoder.frame(scene(0)).length <= 6);
  assert.ok(encoder.frame(scene(1)).length <= 10);
});

test('a second map can cover part of a line, and color 0 can belong to each palette', () => {
  const encoder = new Encoder(),
    engine = new Engine({ size: [64, 48], colors, block: 1, opaque: true });
  const second = ['tiles', 0, 0, 8, 16, 0, 0, 30, 0];
  const p = engine.frame(
    encoder.frame({
      groups: [
        [
          ...base,
          cells(0, 0, 8, 6, 1),
          { ...cells(0, 0, 8, 6, 0), page: 1 },
          { k: 'attrs', page: 0, x: 4, y: 0, w: 4, h: 6, data: Array(24).fill(4) },
        ],
      ],
      list: quantize([['tiles', 0, 0, 0, 48, 0, 0, 0, 0x1111], second], 1, 64, 48),
    }),
  ).picture;
  // Page 1 fills the screen with color 0. Page 0 covers lines 8 to 15 from column 30.
  assert.deepEqual(
    [at(p, 40, 7), at(p, 29, 8), at(p, 30, 8), at(p, 31, 8), at(p, 32, 8), at(p, 40, 16)],
    [10, 10, 11, 11, 21, 10].map(i => colors[i]),
  );
});

test('a waveform can be replaced and voices can sit left or right', () => {
  const sound = {
    clock: 48000 * 32,
    tick: 16,
    waves: [[1]],
    voices: [{ bus: 0, wave: 3 }],
    buses: [[0, 100]],
    gain: 50,
    stereo: true,
  };
  const encoder = new Encoder(),
    engine = new Engine({ size: [8, 8], colors, sound }),
    events = [
      [0, 0, 2, 3],
      [0, 0, 0, 64],
      [0, 0, 1, 1024],
    ];
  const { samples } = engine.frame(
    encoder.frame({ groups: [[{ k: 'wave', at: 3, data: [1, 0] }]], sound: { total: 32 * 100, events } }),
  );
  assert.equal(samples.length, 200);
  assert.ok(
    samples.every((v, i) => i % 2 || v === 0),
    'left stays silent',
  );
  assert.deepEqual(
    [...new Set(samples.filter((_, i) => i % 2))].sort((a, b) => a - b),
    [0, 5000],
  );
  assert.deepEqual(sound.waves, [[1]]);
});

test('a voice plays the right pitch and stops', () => {
  const sound = { clock: 48000 * 32, tick: 16, waves: [[1, 1, 0, 0]], voices: [{ bus: 0 }], buses: [[0, 100]], gain: 50 };
  const encoder = new Encoder(),
    engine = new Engine({ size: [8, 8], colors, sound }),
    total = (48000 * 32) / 60;
  const heard = [];
  // 440 Hz: four steps to a cycle.
  heard.push(
    ...engine.frame(
      encoder.frame({
        sound: {
          total,
          events: [
            [0, 0, 0, Math.round((48000 * 32) / 440 / 4)],
            [0, 0, 1, 1],
          ],
        },
      }),
    ).samples,
  );
  for (let i = 0; i < 59; i++) heard.push(...engine.frame(encoder.frame({ sound: { total, events: [] } })).samples);
  assert.equal(heard.length, 48000);
  const rises = heard.filter((v, i) => i && v > 2500 && heard[i - 1] <= 2500).length;
  assert.ok(Math.abs(rises - 440) <= 1, String(rises));
  const quiet = engine.frame(encoder.frame({ sound: { total, events: [[0, 0, 1, 0]] } })).samples;
  assert.ok(quiet.every(v => v === 0));
});

test('a cut or padded packet is refused', () => {
  const make = () => new Encoder().frame({ groups: [base], list: quantize([view(0, 48, 0, 0)], 1, 64, 48) }),
    engine = () => new Engine({ size: [64, 48], colors });
  assert.throws(() => engine().frame(make().subarray(0, 20)));
  assert.throws(() => engine().frame(Buffer.from([0, 1, 0, 255, 0, 9])));
});

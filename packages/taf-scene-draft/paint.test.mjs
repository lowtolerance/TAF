import assert from 'node:assert/strict';
import test from 'node:test';
import { Encoder, quantize } from './encoder.mjs';
import { Engine } from './engine.mjs';
import { follow, paint, repaint } from './paint.mjs';

const W = 64,
  H = 48,
  colors = Array.from({ length: 32768 }, (_, i) => i);
const noise = n => {
  let s = n;
  return Uint16Array.from({ length: W * H }, () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24);
};
const sheet = (o = {}) => [
  'sheet',
  0,
  o.pal ?? -1,
  0,
  H,
  (o.x ?? 0) * 256,
  (o.y ?? 0) * 256,
  o.dx ?? 256,
  0,
  0,
  256,
  o.wrap ?? 0,
  o.key ?? -1,
  0,
  0,
  0,
];
const start = (extra = {}, decode) => {
  const encoder = new Encoder({ depth: 4 }),
    engine = new Engine({ size: [W, H], palette: 256, colors, second: true, surfaces: [[W, H]], ...extra }, [], decode);
  const send = (ops, edits = [], more = {}) => {
    const packet = encoder.frame({ groups: [edits], list: quantize(ops, 1, W, H), ...more });
    return { ...engine.frame(packet), bytes: packet.length };
  };
  return Object.assign(send, { engine });
};

test('a painted surface arrives exactly, and scrolling it costs far less than sending it', () => {
  const send = start(),
    one = noise(5),
    two = Uint16Array.from(one, (_, i) => (i % W < W - 3 && i < W * (H - 2) ? one[i + W * 2 + 3] : 9));
  const first = send([sheet()], [repaint(send.engine.surfaces, 0, one)]);
  assert.deepEqual([...first.picture], [...one]);
  const next = send([sheet()], [repaint(send.engine.surfaces, 0, two)]);
  assert.deepEqual([...next.picture], [...two]);
  assert.ok(next.bytes < first.bytes / 4, `${next.bytes} of ${first.bytes}`);
  assert.equal(repaint(send.engine.surfaces, 0, two), null);
});

test('separate things on a plain background are followed as they move', () => {
  const send = start(),
    art = noise(3),
    scene = (...at) => {
      const p = new Uint16Array(W * H).fill(255);
      at.forEach(([x, y], k) => {
        for (let j = 0; j < 9; j++)
          for (let i = 0; i < 11; i++) if (x + i >= 0) p[(y + j) * W + x + i] = art[k * 500 + j * 11 + i] % 200;
      });
      return p;
    },
    one = scene([3, 5], [30, 20]),
    two = scene([6, 4], [27, 23]);
  send([sheet()], [repaint(send.engine.surfaces, 0, one)]);
  const e = follow(send.engine.surfaces, 0, two, 255);
  assert.equal(e.copies.length, 2);
  assert.ok(e.colors.every(c => c === 255));
  assert.deepEqual([...send([sheet()], [e]).picture], [...two]);
  // One slides off the edge. Squares may finish what following started.
  const three = scene([-2, 4], [29, 23]),
    f = follow(send.engine.surfaces, 0, three, 255);
  assert.deepEqual([...send([sheet()], [repaint(send.engine.surfaces, 0, three, 0, H, f.copies)]).picture], [...three]);
});

test('copies read the surface as it was before the edit', () => {
  const s = [{ w: 4, h: 1, b: Uint16Array.of(1, 2, 3, 4) }];
  paint(s, { at: 0, copies: [[0, 1, 0, 3, 1, 0, 0]], boxes: [], spans: [[0, 1]], colors: Uint16Array.of(9) });
  assert.deepEqual([...s[0].b], [9, 1, 2, 3]);
});

test('a surface can run on from line to line, stretch, and leave a color out', () => {
  const send = start(),
    art = Uint16Array.from({ length: W * H }, (_, i) => i % 251);
  const at = (p, x, y) => p[y * W + x];
  let { picture: p } = send([sheet({ x: 60, wrap: W * H })], [repaint(send.engine.surfaces, 0, art)]);
  assert.equal(at(p, 10, 0), 70);
  assert.equal(at(p, 10, H - 1), ((70 + (H - 1) * W) % (W * H)) % 251);
  ({ picture: p } = send([sheet({ dx: 128 })]));
  assert.deepEqual([at(p, 8, 0), at(p, 9, 0)], [4, 4]);
  ({ picture: p } = send([['fill', 0, H, 500], sheet({ key: 5 })]));
  assert.deepEqual([at(p, 5, 0), at(p, 6, 0)], [500, 6]);
});

test('blending uses what each pixel covered, and a fade moves toward white or black', () => {
  const send = start(),
    art = new Uint16Array(W * H).fill(8);
  const list = [['target', 2], ['fill', 0, H, 16], sheet()];
  let { picture: p } = send([...list, ['blend', 0, H, 1, 32, 8, 8, 0]], [repaint(send.engine.surfaces, 0, art)]);
  assert.equal(p[0], 12);
  ({ picture: p } = send([...list, ['blend', 0, H, 2, 32, 8, 8, 0]]));
  assert.equal(p[0], 8);
  ({ picture: p } = send([...list, ['fade', 0, H, 1, 8, 1, 0]]));
  assert.equal(p[0] & 31, 8 + ((23 * 8) >> 4));
  ({ picture: p } = send([...list, ['fade', 0, H, 0, 16, 1, 0]]));
  assert.equal(p[0], 0);
});

test('a turned sprite keeps its center, and a lower rank number always wins', () => {
  const send = start({ page: [1, 1], pages: 1, block: 1, depth: 4, banks: 4, sprites: 2, sized: true, matrices: 1, rank: true });
  const bar = Uint8Array.from({ length: 64 }, (_, i) => (i % 8 === 3 ? 1 : 0)),
    full = new Uint8Array(64).fill(2);
  const edits = [
    { k: 'tiles', at: 0, data: [bar, full] },
    { k: 'bank', at: 0, slot: 0, n: 2 },
    { k: 'palette', at: 0, data: [0, 11, 22] },
    { k: 'matrix', data: [[0, [-256, 256, -256, -256]]] },
    {
      k: 'sprites',
      data: [
        [0, [0, -9999, 1, 128, 0, 0]],
        [1, [0, -9999, 0, 0, 0, 2]],
      ],
    },
  ];
  const { picture: p } = send([['fill', 0, H, 7], ...[1, 0, 2, 3].map(r => ['objects', 0, 0, 0, H, 0, 0, r, 4, 0])], edits);
  // The bar was upright. Turned a quarter, it lies on its side on top of the full square.
  // One end falls off, because the center lies between two pixels. Real hardware does the same.
  assert.equal(p.slice(0, 8 * W).filter(v => v === 11).length, 7);
  assert.equal(new Set([...p.keys()].filter(i => p[i] === 11).map(i => Math.floor(i / W))).size, 1);
  assert.equal(p[7 * W], 22);
});

test('a ready-made sound stream plays in order after a short wait', () => {
  const sound = { clock: 48000, rate: 48000, waves: [[0]], voices: [{ bus: 0 }], buses: [[0]], stereo: true };
  const send = start({ sound, stream: { sides: 1, gain: 1, wait: 10 } }, d => Int16Array.from(d, v => v * 100));
  const { samples } = send([['fill', 0, H, 0]], [{ k: 'stream', data: Uint8Array.of(1, 2, 3) }], {
    sound: { total: 20, events: [] },
  });
  assert.deepEqual(
    [...samples].filter((_, i) => i % 2 === 0),
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 200, 300, 0, 0, 0, 0, 0, 0, 0],
  );
});

test('painting outside a surface is refused', () => {
  const encoder = new Encoder(),
    engine = new Engine({ size: [W, H], colors, surfaces: [[W, H]] });
  const bad = boxes =>
    encoder.frame({ groups: [[{ k: 'paint', at: 0, copies: [], boxes, spans: [], colors: new Uint16Array(0) }]] });
  assert.throws(() => engine.frame(bad([[60, 0, 8, 1, 3]])), /Bad painting/);
});

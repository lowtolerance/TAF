import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Encoder } from './encoder.mjs';
import { Engine } from './engine.mjs';
import { KIND, ShapeCoder, Shapes, light, project } from './shapes.mjs';
import { Hall, readHall, writeHall } from './player.mjs';
import { In, Out } from './wire.mjs';

const surface = (w = 64, h = 64) => ({ w, h, b: new Uint16Array(w * h) });
const flat = (kind, xy, color, more = {}) => ({
  l: [kind, more.glass ?? 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  rest: color,
  xy,
  near: more.near,
});
const show = s =>
  Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (s.b[y * s.w + x] ? '#' : '.')).join('')).join('\n');

test('a triangle covers the pixels whose corner is inside', () => {
  const s = surface();
  new Shapes(s).draw([flat(KIND.tri, [0, 0, 8, 0, 0, 8], [248, 0, 0])]);
  assert.equal(show(s), '########\n#######.\n######..\n#####...\n####....\n###.....\n##......\n#.......');
  assert.equal(s.b[0], 31);
});

test('neighbors never overlap or leave a gap', () => {
  // Every pixel is added to once, so any overlap would be brighter and any gap would be dark.
  for (let n = 0; n < 200; n++) {
    const r = m => Math.floor(Math.random() * m),
      s = surface(),
      mid = [1 + r(62), 1 + r(62)],
      c = [0, 0, 63, 0, 63, 63, 0, 63],
      list = [];
    for (let i = 0; i < 4; i++)
      list.push(
        flat(KIND.tri, [c[i * 2], c[i * 2 + 1], c[(i * 2 + 2) % 8], c[(i * 2 + 3) % 8], ...mid], [80, 80, 80], { glass: 2 }),
      );
    new Shapes(s).draw(list);
    for (let y = 0; y < 63; y++) for (let x = 0; x < 63; x++) assert.equal(s.b[y * 64 + x], 10 | (10 << 5) | (10 << 10));
  }
});

test('shapes keep inside their place, and textures come from the surface', () => {
  const s = surface();
  s.b[32 * 64] = 0x3210; // Four 4-bit texels
  s.b.set([0, 11, 22, 33], 40 * 64);
  const tex = [KIND.box, 0, 0, 4, 1, 0, 32, 0, 40, 255, 0, 255, 0, 0];
  new Shapes(s).draw([
    { l: [6, 1, 0, 2, 7, 0, 0, 0, 0], rest: [], xy: [] },
    { l: tex, rest: [128, 128, 128, 0, 0], xy: [0, 0, 4, 1] },
  ]);
  assert.deepEqual([...s.b.subarray(0, 4)], [0, 11, 22, 0]);
});

test('a moving camera costs only the camera', () => {
  const points = Array.from({ length: 300 }, () => [0, 1, 2].map(() => Math.floor(Math.random() * 2000) - 1000)),
    a = new ShapeCoder(),
    b = new ShapeCoder(),
    [A, B] = [surface(256, 256), surface(256, 256)],
    [da, db] = [new Shapes(A), new Shapes(B)],
    sizes = [];
  for (let f = 0; f < 20; f++) {
    const c = Math.round(Math.cos(f / 20) * 4096),
      n = Math.round(Math.sin(f / 20) * 4096),
      view = [c, 0, n, 0, 4096, 0, -n, 0, c, f * 3, 0, 3000, 128 * 65536, 128 * 65536, 200];
    const list = Array.from({ length: 100 }, (_, i) => {
      const p = points.slice(i * 3, i * 3 + 3);
      return flat(
        KIND.tri,
        p.flatMap(q => project(view, q)),
        [i, 200 - i, 90],
        { near: p.map(q => [[view, q]]) },
      );
    });
    const o = new Out();
    da.draw(a.write(o, list));
    db.draw(b.read(new In(Uint8Array.from(o.b))));
    assert.deepEqual(A.b, B.b);
    sizes.push(o.b.length);
  }
  assert.ok(Math.max(...sizes.slice(1)) < 60, 'sizes ' + sizes);
});

test('a moving lamp costs only the lamp', () => {
  const r = m => Math.floor(Math.random() * m),
    faces = Array.from({ length: 300 }, () => [r(8000) - 4000, r(8000) - 4000, r(8000) - 4000]),
    base = [200, 180, 90],
    still = [4096, 0, 0, 0, 4096, 0, 0, 0, 4096, 0, 0, 200, 0, 0, 200],
    a = new ShapeCoder(),
    b = new ShapeCoder(),
    sizes = [];
  for (let f = 0; f < 20; f++) {
    const lamps = [f * 100, 2000 - f * 90, -900, 0, 0, 0, 0, 0, 0, 4096, 0, 0, 3000, 0, 0, 2500, 0, 0, 300, 300, 300],
      list = Array.from({ length: 100 }, (_, i) => {
        const n = faces.slice(i * 3, i * 3 + 3),
          s = flat(
            KIND.tri,
            [i, 0, i + 9, 3, i, 20],
            n.flatMap(q => light(lamps, q, base)),
          );
        s.l[13] = 1;
        return { ...s, near: [0, 2, 4].map(k => [[still, [s.xy[k], s.xy[k + 1], 0]]]), lit: n.map(q => [[lamps, q, base]]) };
      }),
      o = new Out();
    a.write(o, list);
    assert.deepEqual(
      b.read(new In(Uint8Array.from(o.b))).map(s => s.rest),
      list.map(s => s.rest),
    );
    sizes.push(o.b.length);
  }
  assert.ok(Math.max(...sizes.slice(1)) < 90, 'sizes ' + sizes);
});

test('shapes that come and go, change color or jump still arrive exactly', () => {
  const a = new ShapeCoder(),
    b = new ShapeCoder(),
    r = m => Math.floor(Math.random() * m);
  let list = [];
  for (let f = 0; f < 60; f++) {
    list = list
      .filter(() => r(9))
      .map(s => ({ ...s, rest: r(5) ? s.rest : s.rest.map(() => r(256)), xy: s.xy.map(v => (r(9) ? v : v + r(9) - 4)) }));
    for (let i = r(6); i--;) list.splice(r(list.length + 1), 0, flat([1, 2, 3, 4][r(4)], [], [r(256), r(256), r(256)]));
    for (const s of list) if (!s.xy.length) s.xy = Array.from({ length: { 1: 4, 2: 4, 3: 6, 4: 8 }[s.l[0]] }, () => r(60));
    const o = new Out(),
      sent = a.write(o, list),
      i = new In(Uint8Array.from(o.b)),
      got = b.read(i);
    assert.equal(i.i, o.b.length);
    assert.deepEqual(
      got.map(s => [s.l, s.rest, s.xy]),
      sent.map(s => [s.l, s.rest, s.xy]),
    );
  }
});

test('shapes travel in a packet, and a damaged packet is refused', () => {
  const setup = { size: [64, 64], surfaces: [[64, 64]], colors: Array.from({ length: 65536 }, (_, i) => i) },
    E = new Engine(setup),
    e = new Encoder(),
    c = new ShapeCoder(),
    o = new Out();
  c.write(o, [flat(KIND.box, [2, 3, 5, 6], [248, 248, 0])]);
  E.frame(e.frame({ groups: [[{ k: 'shapes', at: 0, bytes: o.b }]], list: [] }));
  assert.equal(E.surfaces[0].b[3 * 64 + 2], 31 | (31 << 5));
  assert.throws(() => new ShapeCoder().read(new In(Uint8Array.from([0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 5]))));
});

test('a hall answers a click with a tail that dies away', () => {
  const h = {
    k: 'hall',
    size: 4000,
    out: [20000, 20000],
    into: [30000, 30000],
    damp: 20000,
    wall: 15000,
    comb: [15000, 12000, 10000, 8000],
    pass: [16000, 14000],
    gap: [100, 70],
    near: [1000, 1100],
    nearFrom: [1600, 1700],
    cross: [2000, 2100],
    crossFrom: [2700, 2600],
    combs: [1300, 1350, 1400, 1450, 2300, 2350, 2400, 2450],
    passes: [3000, 3100, 3300, 3400],
  };
  const o = new Out();
  writeHall(o, h);
  assert.deepEqual(readHall(new In(Uint8Array.from(o.b))), h);
  const H = new Hall(h),
    part = [];
  for (let i = 0; i < 40; i++) {
    let sum = 0;
    for (let k = 0; k < 2000; k++) {
      const [l, r] = H.step(!i && k < 4 ? 20000 : 0, 0);
      sum += l * l + r * r;
    }
    part.push(sum);
  }
  assert.ok(Math.max(...part) > 1000 && part.at(-1) < Math.max(...part) / 100, part.map(Math.round).join());
});

test('a recording can arrive as compressed pieces, and a stream can run at another rate', () => {
  const decode = d => Int16Array.from({ length: 48 }, () => d[0] * 100);
  decode.clip = decode;
  const E = new Engine(
      { size: [8, 8], player: { rate: 24000, samples: 1 }, stream: { sides: 1, gain: 1, wait: 0, rate: 48000 } },
      [],
      decode,
    ),
    e = new Encoder(),
    clip = (from, v) => ({ k: 'clip', at: 0, from, size: 80, skip: from ? 0 : 8, data: Uint8Array.of(v) }),
    events = [
      [0, 0, 1],
      [0, 1, 4096],
      [0, 2, 256],
      [0, 4, 128],
      [0, 5, 128],
    ];
  const { samples } = E.frame(e.frame({ groups: [[clip(0, 10), clip(1, 20)]], notes: { total: 60, events } }));
  assert.equal(E.player.sounds[0].have, 80);
  assert.ok(Math.abs(samples[20] - 1000) < 5 && Math.abs(samples[110] - 2000) < 5);
  const next = E.frame(
    e.frame({ groups: [[{ k: 'stream', data: Uint8Array.of(30) }]], notes: { total: 60, events: [[0, 0, 0]] } }),
  ).samples;
  assert.equal(next.filter((v, i) => i % 2 === 0 && v > 1000).length, 24);
  assert.throws(() => E.frame(e.frame({ groups: [[{ ...clip(1, 5), at: 3 }]], notes: { total: 1, events: [] } })), /Bad sound/);
});

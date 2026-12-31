import assert from 'node:assert/strict';
import test from 'node:test';
import { BAYER, canvas } from './canvas.mjs';
import { SceneClient, SceneEncoder } from './scene.mjs';

const w = 160, h = 90, Q = 64;
let seed = 5;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const picture = (width, height, holes) => {
  const g = canvas(width, height);
  for (let i = 0; i < g.b.length; i++) g.b[i] = holes && random() < 0.4 ? -1 : (random() * 0x1000000) | 0;
  return g;
};
const assets = [picture(w, h), picture(256, 40, true), picture(400, 90, true), picture(12, 9, true)];

// A small original scene: sky, a parallax strip, a wide world, a sprite, lamps and falling specks.
function scene(t) {
  const cx = t * 2, cy = t % 5, ops = [['cam', cx, cy], ['img', 0], ['layer', 1, (t * 3) % 256, 30], ['world', 2]];
  ops.push(['stamp', 3, 60 + Math.sin(t * 0.2) * 20, 40, t % 40 > 20 ? 1 : 0, 1.2, 1, 0, -1, 1]);
  for (let i = 0; i < 6; i++) ops.push(['glow', i * 90 + 30 - cx, 30 - cy, 18, 0xffaa55, 0.3 + 0.05 * Math.sin(t * 0.3 + i)]);
  ops.push(['line', 10, 10, 60 + (t % 30), 40.5, 0xeeeeff, 2], ['disc', 100.25, 50.5, 6, 0x3366aa]);
  for (let i = 0; i < 12; i++) ops.push(['px', (i * 37 + t * 1.7) % w, (i * 23 + t * 0.9) % h, 0xffffff], ['rect', i * 13 - cx, 80, 6, 3, 0x884422]);
  return ops;
}
// Draw the same list directly, without the wire format.
function direct(ops) {
  const g = canvas(w, h, 0), out = new Uint16Array(w * h);
  let cx = 0, cy = 0;
  for (const [n, ...a] of ops) {
    if (n === 'cam') [cx, cy] = a;
    else if (n === 'img') g.b.set(assets[a[0]].b);
    else if (n === 'layer' || n === 'world') {
      const s = assets[a[0]];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const u = n === 'world' ? x + cx : (x + a[1]) % s.w, v = n === 'world' ? y + cy : y - a[2];
        if (u >= s.w || v < 0 || v >= s.h) continue;
        if (s.b[v * s.w + u] >= 0) g.b[y * w + x] = s.b[v * s.w + u];
      }
    } else if (n === 'stamp') g.stamp(assets[a[0]], a[1], a[2], { flip: !!a[3], sx: a[4], sy: a[5], turn: a[6], flat: a[7], a: a[8] });
    else g[n](...a);
  }
  g.b.forEach((c, i) => {
    const d = BAYER[((Math.floor(i / w) & 3) * 4) + (i % w & 3)], k = (v, m) => Math.min(255, v + m);
    out[i] = (k((c >> 16) & 255, d >> 1) >> 3) << 11 | (k((c >> 8) & 255, d >> 2) >> 2) << 5 | k(c & 255, d >> 1) >> 3;
  });
  return out;
}

test('a client with only artwork and packets rebuilds a moving scene', () => {
  const encoder = new SceneEncoder(Q), client = new SceneClient(assets, w, h, Q);
  let first = 0, later = 0, far = 0;
  for (let t = 0; t < 100; t++) {
    const ops = scene(t), packet = encoder.frame(ops, w, h), got = client.frame(packet), want = direct(ops);
    if (t) later += packet.length; else first = packet.length;
    for (let i = 0; i < want.length; i++) {
      const a = want[i], b = got[i];
      if (Math.abs((a >> 11) - (b >> 11)) > 1 || Math.abs(((a >> 5) & 63) - ((b >> 5) & 63)) > 2 || Math.abs((a & 31) - (b & 31)) > 1) far++;
    }
  }
  assert.ok(far < 100 * w * h * 0.0005, `${far} pixels differ by more than a shade`);
  assert.ok(first < 400 && later / 99 < 200, `${first} then ${later / 99}`);
});

test('an unchanged scene costs a few bytes', () => {
  const encoder = new SceneEncoder(Q), client = new SceneClient(assets, w, h, Q), ops = scene(3);
  const before = client.frame(encoder.frame(ops, w, h)).slice(), packet = encoder.frame(ops, w, h);
  assert.ok(packet.length < 12, String(packet.length));
  assert.deepEqual(client.frame(packet), before);
});

// Rebuild every recorded Highball frame with the general engine and compare. Run in the folder that record-highball.mjs filled.
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Engine } from '../engine.mjs';
import { Encoder, quantize } from '../encoder.mjs';
import { BAYER } from '../canvas.mjs';
import { translate, street, glass } from './translate-highball.mjs';
const D = './';
const F = readFileSync(D + 'ops.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse),
  [w, h] = F[0];
const A = JSON.parse(readFileSync(D + 'assets.json')).map(([w, h], i) => {
  const b = readFileSync(D + 'asset' + i);
  return { w, h, b: new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), glass };
});
const gr = F[0][2].find(q => q[0] === 'ground').slice(2);
const G = A.push(street(14330, 22, gr)) - 1;
const cs = new Map();
for (const v of A[G].b) if (!cs.has(v)) cs.set(v, cs.size);
console.log(
  'street colors',
  cs.size,
  'KB',
  (deflateSync(Buffer.from(Uint8Array.from(A[G].b, v => cs.get(v))), { level: 9 }).length / 1024).toFixed(1),
);
const all = readFileSync(D + 'px565'),
  px = new Uint16Array(all.buffer, all.byteOffset, all.length / 2);
const setup = { size: [w, h], pad: [56, 56], precision: 64, colors: [] };
for (const step of [4, 2, 1]) {
  const e = new Encoder(),
    c = new Engine(setup, A);
  let T = 0,
    n = 0,
    bad = 0,
    big = 0,
    em = 0,
    dm = 0;
  const sizes = [];
  for (let i = 0; i < F.length; i += step) {
    let t = performance.now();
    const z = e.frame({ list: quantize(translate(F[i][2], G), 64, w, h) });
    em += performance.now() - t;
    t = performance.now();
    const p = c.frame(z).picture;
    dm += performance.now() - t;
    sizes.push(z.length);
    n++;
    for (let y = 0, k = 0; y < h; y++)
      for (let x = 0; x < w; x++, k++) {
        const v = p[k],
          d = BAYER[(y & 3) * 4 + (x & 3)],
          g =
            ((Math.min(255, ((v >> 16) & 255) + (d >> 1)) >> 3) << 11) |
            ((Math.min(255, ((v >> 8) & 255) + (d >> 2)) >> 2) << 5) |
            (Math.min(255, (v & 255) + (d >> 1)) >> 3),
          a = px[i * w * h + k];
        if (a !== g) {
          bad++;
          if (
            Math.max(
              Math.abs((a >> 11) - (g >> 11)) * 8,
              Math.abs(((a >> 5) & 63) - ((g >> 5) & 63)) * 4,
              Math.abs((a & 31) - (g & 31)) * 8,
            ) > 8
          )
            big++;
        }
      }
  }
  const s = sizes.slice(1).reduce((a, b) => a + b) / (n - 1);
  console.log(
    60 / step + ' fps',
    s.toFixed(0),
    'bytes/frame binary',
    ((s * 60) / step / 1000).toFixed(1),
    'KB/s | wrong/frame',
    (bad / n).toFixed(1),
    'of',
    w * h,
    'more than a shade',
    (big / n).toFixed(1),
    'enc',
    (em / n).toFixed(1),
    'dec',
    (dm / n).toFixed(1),
  );
}

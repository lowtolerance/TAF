// Rebuild every recorded Highball frame and compare. Run in the folder that record-highball.mjs filled.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { SceneEncoder, SceneClient } from '../scene.mjs';
const F = readFileSync('ops.jsonl', 'utf8').trim().split('\n').map(JSON.parse),
  [w, h] = F[0],
  meta = JSON.parse(readFileSync('assets.json'));
const assets = meta.map(([w, h], i) => {
  const b = readFileSync('asset' + i);
  return { w, h, b: new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) };
});
const all = readFileSync('px565'),
  px = new Uint16Array(all.buffer, all.byteOffset, all.length / 2);
const used = new Set();
for (const [, , o] of F) for (const q of o) if (['img', 'layer', 'world', 'stamp'].includes(q[0]) && q[1] >= 0) used.add(q[1]);
function pack({ w, h, b }) {
  const m = new Map();
  for (const v of b) if (!m.has(v)) m.set(v, m.size);
  const lo = Buffer.alloc(b.length),
    hi = Buffer.alloc(m.size > 256 ? b.length : 0);
  b.forEach((v, i) => {
    const n = m.get(v);
    lo[i] = n;
    if (hi.length) hi[i] = n >> 8;
  });
  return deflateSync(Buffer.concat([Buffer.from(Int32Array.from(m.keys()).buffer), hi, lo]), { level: 9 }).length;
}
let art = 0;
const parts = [];
for (const i of used) {
  const n = pack(assets[i]);
  art += n;
  parts.push(meta[i].join('x') + ' ' + (n / 1024).toFixed(0));
}
console.log('artwork, once: ' + ((art * 4) / 3 / 1024).toFixed(0) + ' KB on the wire |', parts.join(', '));
const wire = n => 4 * Math.ceil(n / 3) + 16;
for (const Q of [64])
  for (const step of [4, 2, 1]) {
    const e = new SceneEncoder(Q),
      c = new SceneClient(assets, w, h, Q);
    let tot = 0,
      n = 0,
      wrong = 0,
      frames = 0,
      worst = 0,
      big = 0,
      se = 0,
      em = 0,
      dm = 0,
      mx = 0;
    for (let i = 0; i < F.length; i += step) {
      let t = performance.now();
      const z = e.frame(F[i][2], w, h);
      em += performance.now() - t;
      t = performance.now();
      const got = c.frame(z);
      dm += performance.now() - t;
      const want = px.subarray(i * w * h, (i + 1) * w * h);
      let d = 0;
      for (let j = 0; j < want.length; j++)
        if (want[j] !== got[j]) {
          d++;
          const a = want[j],
            b = got[j];
          se +=
            (((a >> 11) - (b >> 11)) * 8) ** 2 +
            ((((a >> 5) & 63) - ((b >> 5) & 63)) * 4) ** 2 +
            (((a & 31) - (b & 31)) * 8) ** 2;
        }
      wrong += d;
      worst = Math.max(worst, d);
      if (d) big++;
      if (i) {
        tot += wire(z.length);
        mx = Math.max(mx, wire(z.length));
      }
      n++;
    }
    const avg = tot / (n - 1);
    console.log(
      `precision 1/${Q}, ${60 / step} fps: ${(avg / 1024).toFixed(2)} KB/frame, max ${(mx / 1024).toFixed(1)}, ${((avg * 60) / step / 1024).toFixed(0)} KB/s | pixels different ${((100 * wrong) / (n * w * h)).toFixed(3)}%, frames not identical ${big}/${n}, PSNR ${se ? (10 * Math.log10(65025 / (se / (3 * n * w * h)))).toFixed(1) : 'exact'} | encode ${(em / n).toFixed(1)} ms, draw ${(dm / n).toFixed(1)} ms`,
    );
  }

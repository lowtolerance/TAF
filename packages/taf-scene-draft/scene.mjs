// Prototype scene stream. Server: drawing operations to bytes. Client: bytes and artwork to pixels.
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { canvas, hash, lit, mix2, clamp3, BAYER } from './canvas.mjs';
// i integer, q position, c color, a alpha, s scale/angle, f large scroll value. X/Y are camera relative.
const shape = { px: 'IJca', rect: 'IJiica', disc: 'XYqca', glow: 'XYqca', line: 'XYXYcqa', stamp: 'iXYisssia' };
const ops = [
  'img:i',
  'cam:ii',
  'grad:Jcci',
  'layer:iii',
  'ground:ficcc',
  'world:i',
  'beam:qc',
  'wash:ca',
  'iris:sqq',
  'clear:',
  'p_outline:c',
  'poly:',
]
  .concat(
    Object.entries(shape).flatMap(([k, v]) => [k + ':' + v, 'p_' + k + ':' + v.replace(/[IJ]/g, 'i').replace(/[XY]/g, 'q')]),
  )
  .map(s => s.split(':'));
const code = new Map(ops.map(([n], i) => [n, i]));
export function scale(Q) {
  const S = { i: 1, I: 1, J: 1, q: Q, X: Q, Y: Q, c: 1, a: 8192, s: 4096, f: 64 };
  return S;
}
const zig = n => (n >= 0 ? n * 2 : -n * 2 - 1),
  zag = n => (n % 2 ? -(n + 1) / 2 : n / 2);
class Out {
  b = [];
  v(n) {
    n = zig(n);
    while (n > 127) {
      this.b.push((n % 128) | 128);
      n = Math.floor(n / 128);
    }
    this.b.push(n);
  }
}
class In {
  constructor(b) {
    this.b = b;
    this.i = 0;
  }
  v() {
    let n = 0,
      m = 1,
      c;
    do {
      c = this.b[this.i++];
      n += (c & 127) * m;
      m *= 128;
    } while (c & 128);
    return zag(n);
  }
}
const defaults = { px: [1], rect: [1], disc: [1], glow: [], line: [1, 1] };
function quantize(list, S, w, h) {
  const cam = list.find(o => o[0] === 'cam'),
    cx = cam[1],
    cy = cam[2],
    out = [];
  for (const o of list) {
    let n = o[0],
      a = o.slice(1);
    const base = n.replace('p_', '');
    if (base === 'poly') throw Error('poly unused here');
    const t = ops[code.get(n)][1];
    if (defaults[base]) while (a.length < t.length) a.push(defaults[base][a.length - (t.length - defaults[base].length)]);
    // The operation itself drops these fractions, so sending them would be waste.
    if (base === 'px') {
      a[0] = Math.trunc(a[0]);
      a[1] = Math.trunc(a[1]);
    }
    if (base === 'rect') for (let i = 0; i < 4; i++) a[i] = Math.round(a[i]);
    // Skip what cannot touch the screen.
    if (
      (n === 'px' && (a[0] < 0 || a[1] < 0 || a[0] >= w || a[1] >= h)) ||
      (n === 'rect' && (a[0] >= w || a[1] >= h || a[0] + a[2] <= 0 || a[1] + a[3] <= 0)) ||
      ((n === 'disc' || n === 'glow') && (a[0] + a[2] < -1 || a[1] + a[2] < -1 || a[0] - a[2] > w || a[1] - a[2] > h)) ||
      (n === 'line' &&
        (Math.max(a[0], a[2]) < -4 ||
          Math.min(a[0], a[2]) > w + 4 ||
          Math.max(a[1], a[3]) < -4 ||
          Math.min(a[1], a[3]) > h + 4)) ||
      (a.at(-1) === 0 && t.at(-1) === 'a')
    )
      continue;
    out.push([
      code.get(n),
      ...a.map((v, i) => {
        const k = t[i];
        if (k === 'I' || k === 'X') v += cx;
        if (k === 'J' || k === 'Y') v += cy;
        return Math.round(v * S[k]);
      }),
    ]);
  }
  return out;
}
export class SceneEncoder {
  prev = [];
  dict = Buffer.alloc(0);
  constructor(Q = 16) {
    this.S = scale(Q);
  }
  frame(list, w, h) {
    const cur = quantize(list, this.S, w, h),
      prev = this.prev,
      o = new Out(),
      at = new Map();
    prev.forEach((p, i) => {
      const k = p.join();
      at.has(k) ? at.get(k).push(i) : at.set(k, [i]);
    });
    const same = (a, b) => b && a.length === b.length && a.every((v, i) => v === b[i]);
    let p = 0,
      run = 0;
    const flush = () => {
      while (run) {
        const n = Math.min(run, 128);
        o.b.push(n - 1);
        run -= n;
      }
    };
    for (const q of cur) {
      if (same(q, prev[p])) {
        run++;
        p++;
        continue;
      }
      const hit = at.get(q.join())?.find(i => i > p);
      if (hit !== undefined && hit - p < 200) {
        flush();
        o.b.push(254);
        o.v(hit - p);
        p = hit + 1;
        run = 1;
        continue;
      }
      flush();
      let r = p;
      while (r < prev.length && r < p + 6 && prev[r][0] !== q[0]) r++;
      const old = prev[r];
      if (old && old[0] === q[0] && q.length > 1) {
        if (r !== p) {
          o.b.push(254);
          o.v(r - p);
          p = r;
        }
        o.b.push(192 | q[0]);
        let m = 0;
        for (let i = 1; i < q.length; i++) if (q[i] !== old[i]) m |= 1 << (i - 1);
        o.b.push(m & 255);
        if (q.length > 9) o.b.push(m >> 8);
        for (let i = 1; i < q.length; i++) if ((m >> (i - 1)) & 1) o.v(q[i] - old[i]);
        p++;
      } else {
        o.b.push(128 | q[0]);
        for (let i = 1; i < q.length; i++) o.v(q[i]);
      }
    }
    flush();
    o.b.push(255);
    this.prev = cur;
    const raw = Buffer.from(o.b),
      z = deflateRawSync(raw, { level: 6, dictionary: this.dict.length ? this.dict : undefined });
    this.dict = Buffer.concat([this.dict, raw]).subarray(-32768);
    this.count = cur.length;
    return z;
  }
}
export class SceneClient {
  prev = [];
  dict = Buffer.alloc(0);
  constructor(assets, w, h, Q = 16) {
    this.S = scale(Q);
    this.assets = assets.map(a => Object.assign(canvas(1, 1), { w: a.w, h: a.h, b: a.b }));
    this.w = w;
    this.h = h;
    this.g = canvas(w, h, 0);
    this.pad = canvas(56, 56);
    this.px = new Uint16Array(w * h);
  }
  frame(z) {
    const raw = inflateRawSync(z, { dictionary: this.dict.length ? this.dict : undefined });
    this.dict = Buffer.concat([this.dict, raw]).subarray(-32768);
    const r = new In(raw),
      prev = this.prev,
      cur = [];
    let p = 0;
    for (let c; (c = raw[r.i++]) !== 255;) {
      if (c < 128) {
        for (let i = 0; i <= c; i++) cur.push(prev[p++]);
      } else if (c === 254) p += r.v();
      else {
        const k = c & 63,
          n = ops[k][1].length,
          q = [k];
        if (c < 192) for (let i = 0; i < n; i++) q.push(r.v());
        else {
          const old = prev[p++];
          let m = raw[r.i++];
          if (n > 8) m |= raw[r.i++] << 8;
          for (let i = 0; i < n; i++) q.push(old[i + 1] + ((m >> i) & 1 ? r.v() : 0));
        }
        cur.push(q);
      }
    }
    this.prev = cur;
    return this.draw(cur);
  }
  draw(list) {
    const { g, w, h, S } = this,
      b = g.b;
    let cx = 0,
      cy = 0;
    for (const q of list) {
      const [name, t] = ops[q[0]],
        base = name.replace('p_', ''),
        dst = name === base ? g : this.pad;
      const a = [...t].map((k, i) => {
        let v = q[i + 1] / S[k];
        if (k === 'I' || k === 'X') v -= cx;
        if (k === 'J' || k === 'Y') v -= cy;
        return v;
      });
      if (name === 'cam') {
        [cx, cy] = a;
      } else if (name === 'img') b.set(this.assets[a[0]].b);
      else if (name === 'grad')
        for (let y = Math.max(0, a[0]); y < h; y++) b.fill(mix2(a[1], a[2], clamp3((y - a[0]) / a[3])), y * w, (y + 1) * w);
      else if (name === 'layer') {
        const s = this.assets[a[0]];
        for (let j = Math.max(0, -a[2]); j < s.h && a[2] + j < h; j++)
          for (let i = 0, u = a[1]; i < w; i++) {
            const c = s.b[j * s.w + u];
            if (c >= 0) b[(a[2] + j) * w + i] = c;
            if (++u === s.w) u = 0;
          }
      } else if (name === 'ground') {
        const [s, sh, G, N, R] = a;
        for (let y = Math.max(0, 226 - cy); y < h; y++) {
          const v = y + cy;
          for (let x = 0; x < w; x++) {
            const u = (x + cx + s * (1 + (v - 226) * 0.012)) | 0;
            let c = lit(mix2(G, N, 0.4), 0.7 + hash(u >> sh, v) * 0.5);
            if (v < 229 && ((u % 22) + 22) % 22 < 9) c = lit(N, 0.8);
            if (v === 226) c = mix2(R, 16777215, 0.3);
            if (v === 227) c = 3880516;
            b[y * w + x] = c;
          }
        }
      } else if (name === 'world') {
        const s = this.assets[a[0]];
        for (let y = Math.max(0, -cy); y < h && y + cy < s.h; y++)
          for (let x = Math.max(0, -cx), e = Math.min(w, s.w - cx); x < e; x++) {
            const c = s.b[(y + cy) * s.w + x + cx],
              o = y * w + x;
            if (c >= 0) b[o] = c;
            else if (c === -2) b[o] = mix2(b[o], 10470614, 0.1);
            else if (c === -3) b[o] = mix2(b[o], 15267583, 0.3);
          }
      } else if (name === 'beam')
        for (let i = 0; i < 22; i++) {
          const k = 0.3 * (1 - Math.abs(i - 11) / 11),
            x = (a[0] + i) | 0;
          if (x >= 0 && x < w) for (let y = 0; y < h; y++) b[y * w + x] = mix2(b[y * w + x], a[1], k);
        }
      else if (name === 'wash') for (let i = 0; i < b.length; i++) b[i] = mix2(b[i], a[0], a[1]);
      else if (name === 'iris') {
        const R = (1 - a[0]) * Math.hypot(w, h);
        for (let j = 0; j < h; j++)
          for (let i = 0; i < w; i++) if ((i - a[1]) ** 2 + (j - a[2]) ** 2 > R * R) b[j * w + i] = 722960;
      } else if (name === 'clear') this.pad.b.fill(-1);
      else if (base === 'outline') this.pad.outline(a[0]);
      else if (base === 'stamp')
        dst.stamp(a[0] < 0 ? this.pad : this.assets[a[0]], a[1], a[2], {
          flip: !!a[3],
          sx: a[4],
          sy: a[5],
          turn: a[6],
          flat: a[7],
          a: a[8],
        });
      else dst[base](...a);
    }
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const c = b[i],
          d = BAYER[(y & 3) * 4 + (x & 3)];
        this.px[i] =
          ((Math.min(255, ((c >> 16) & 255) + (d >> 1)) >> 3) << 11) |
          ((Math.min(255, ((c >> 8) & 255) + (d >> 2)) >> 2) << 5) |
          (Math.min(255, (c & 255) + (d >> 1)) >> 3);
      }
    return this.px;
  }
}

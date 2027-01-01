// Pictures stretched between four corners. The two sides are walked step by step, and a line of the picture is laid from one side to the other,
// with an extra pixel at each bend so that no gaps show. A picture's lines can end early at two stop marks.
// Everything is drawn into a painted surface of 16-bit pixels. Nothing here knows which machine a shape came from.
/** Kinds: 7 four corners, 8 upright (corner, then width and height less one), 9 outline, 10 line, 11 the part of the surface that can be drawn on, and an inner frame. */
export const MESH = 1, MARK = 2, SOLID = 4, FRAME = 8, OUTSIDE = 16, GLOSS = 32, TOP = 64;
// How a pixel lands: 0 covers, 1 halves what is there, 2 covers at half brightness, 3 half and half where the top bit is set, 4 adds a shade for each corner, 5 and up mix that shade half and half.
const halves = (a, b) => { const k = m => (((a & m) * 128 + (b & m) * 128) >> 8) & m; return k(31) | k(992) | k(31744); };
/** The pixels of a line from a to b, as x, y pairs in out. With bends, also the pixel inside each step. Returns how many, or -1 when it is too long. */
function walk(x, y, X, Y, bends, out) {
  const dx = X - x, dy = Y - y, ax = dx >= 0 ? 1 : -1, ay = dy >= 0 ? 1 : -1, wide = Math.abs(dx), tall = Math.abs(dy); let n = 0, a = 0; if (wide > 999 || tall > 999) return -1;
  const long = wide > tall, far = long ? wide : tall, signed = ax !== ay ? -(long ? dx : dy) : long ? dx : dy, other = long ? dy : dx;
  for (let k = 0; k < far; k++) {
    out[n * 2] = x; out[n * 2 + 1] = y; n++; a += other; if (long) x += ax; else y += ay;
    if (Math.abs(a) >= far) { a -= signed; if (long) y += ay; else x += ax; if (bends) { out[n * 2] = long ? (ax === ay ? x : x - ax) : ax === ay ? x : x - ax; out[n * 2 + 1] = long ? (ax === ay ? y - ay : y) : ax === ay ? y - ay : y; n++; } }
  }
  out[n * 2] = X; out[n * 2 + 1] = Y; return n + 1;
}
const rgb = v => [v & 31, (v >> 5) & 31, (v >> 10) & 31], LEFT = new Int32Array(4096), RIGHT = new Int32Array(4096), LINE = new Int32Array(8192);
export class Stretcher {
  /** art: a list of { w, h, px }, filled as pictures arrive. rows: 2 when the surface holds only every second line, and odd says which. */
  constructor(surface, art) { this.s = surface; this.art = art; this.clip = [11, surface.w - 1, surface.h - 1, 0, 0, 0, 0]; this.rows = 1; this.odd = 0; }
  one({ l, rest, xy }) {
    const [k, op, flags] = l; if (k === 11) { this.clip = l; return; }
    const pic = l[3] ? this.art[rest[0]] : null; if (l[3] && !pic) throw Error('Bad picture');
    const at = l[3] ? 2 : 3, tones = l[13] ? [0, 1, 2, 3].map(i => rest.slice(at + i * 3, at + i * 3 + 3)) : null, o = { op, flags, pic, bank: l[3] ? rest[1] : 0, flat: l[3] ? 0 : rest[0] | (rest[1] << 5) | (rest[2] << 10) | (flags & TOP ? 32768 : 0), stop: l[4], flip: l[5], tones };
    if (k === 7) this.#quad(xy, o); else if (k === 8) { const [x, y, w, h] = xy; this.#quad([x, y, x + w, y, x + w, y + h, x, y + h], o); }
    else for (const [a, b] of k === 10 ? [[0, 1]] : [[0, 1], [1, 2], [3, 2], [0, 3]]) { const n = walk(xy[a * 2], xy[a * 2 + 1], xy[b * 2], xy[b * 2 + 1], true, LINE), m = walk(xy[a * 2], xy[a * 2 + 1], xy[b * 2], xy[b * 2 + 1], false, LINE), t = tones?.[a] ?? [0, 0, 0], u = tones?.[b] ?? t; if (n > 0) this.#line(m, 0, 0, t, t.map((v, i) => (u[i] - v) / n), o); }
  }
  #quad([ax, ay, bx, by, cx, cy, dx, dy], o) {
    const L = walk(ax, ay, dx, dy, false, LEFT), R = walk(bx, by, cx, cy, false, RIGHT); if (L < 0 || R < 0) return;
    const n = Math.max(L, R), sl = L < R ? L / R : 1, sr = R < L ? R / L : 1, { tones: t, pic } = o, w = pic?.w ?? 0, h = pic?.h ?? 0, down = h / n, [, right, bottom] = this.clip, tl = t && t[0].map((v, i) => (t[3][i] - v) / n), tr = t && t[1].map((v, i) => (t[2][i] - v) / n);
    for (let i = 0; i < n; i++) {
      const a = Math.trunc(i * sl) * 2, b = Math.trunc(i * sr) * 2, x0 = LEFT[a], y0 = LEFT[a + 1], x1 = RIGHT[b], y1 = RIGHT[b + 1];
      // A line that stays outside the surface shows nothing.
      if ((x0 < 0 && x1 < 0) || (y0 < 0 && y1 < 0) || (x0 > right && x1 > right) || (y0 > bottom && y1 > bottom)) continue;
      const m = walk(x0, y0, x1, y1, true, LINE); let from, step;
      if (t) { from = t[0].map((v, k) => v + tl[k] * i); step = t[1].map((v, k) => (v + tr[k] * i - from[k]) / m); }
      this.#line(m, down * i, w / m, from, step, o);
    }
  }
  #line(n, row, across, from, step, { op, flags, pic, bank, flat, stop, flip }) {
    const { w, h, b } = this.s, [, right, bottom, x0, y0, x1, y1] = this.clip, { rows } = this, solid = flags & SOLID, mesh = flags & MESH, frame = flags & FRAME, out = flags & OUTSIDE; let R = 0, G = 0, B = 0, stops = 0, last = 123456789; if (from) [R, G, B] = from;
    let line = 0; if (pic) { const y = Math.trunc(row); line = (flip & 2 ? pic.h - y - 1 : y) * pic.w; }
    // A line that has left the surface never comes back.
    const X = LINE[n * 2 - 2] - LINE[0], V = LINE[n * 2 - 1] - LINE[1];
    for (let i = 0; i < n; i++) {
      if (i % 16 === 15) { const x = LINE[i * 2], y = LINE[i * 2 + 1]; if ((X > 0 && x > right + 2) || (X < 0 && x < -2) || (V > 0 && y > bottom + 2) || (V < 0 && y < -2)) return; }
      if (from) { R += step[0]; G += step[1]; B += step[2]; }
      let p = flat; const u = pic ? Math.trunc(i * across) : 0;
      if (pic) { const d = pic.px[line + (flip & 1 ? pic.w - u - 1 : u)]; if (stop && d === stop) { if (u !== last) { last = u; if (++stops === 2) return; } continue; } p = d || solid ? bank | d : 0; }
      const x = LINE[i * 2], Y = LINE[i * 2 + 1]; if (rows === 2 && (Y & 1) !== this.odd) continue; if (x < 0 || Y < 0 || x > right || Y > bottom) continue;
      if (frame && (x < x0 || x > x1 || Y < y0 || Y > y1) !== !!out) continue;
      const y = rows === 2 ? Y >> 1 : Y; if (y >= h || x >= w || (mesh && (x ^ y) & 1)) continue; const o = y * w + x;
      if (flags & MARK) { if (p) { b[o] |= 32768; continue; } }
      if (!p && !solid) continue;
      if (this.bytes) { b[o] = p & 255; continue; }
      const was = b[o];
      if (op === 0) b[o] = p; else if (op === 1) { if (was & 32768) b[o] = halves(was, 0) | 32768; } else if (op === 2) b[o] = ((p & ~0x8421) >> 1) | 32768; else if (op === 3) b[o] = was & 32768 ? halves(was, p) | 32768 : p;
      else if (op === 4) { const r = R | 0, g = G | 0, c = B | 0; if (flags & GLOSS && g === 16 && c === 16) b[o] = p + Math.max(0, r - 16); else { const q = (v, t) => Math.max(0, Math.min(31, v + t - 16)); b[o] = q(p & 31, r) | (q((p >> 5) & 31, g) << 5) | (q((p >> 10) & 31, c) << 10) | 32768; } }
      else b[o] = halves((R & 31) | ((G & 31) << 5) | ((B & 31) << 10) | 32768, p) | 32768;
    }
  }
}
// ---- Artwork: sixteen or 256 numbers packed, or 15-bit colors as the difference from the pixel before.
export function writeArt(o, { at, w, h, px }) {
  let high = 0; for (const v of px) high = Math.max(high, v); const color = high > 255 && px.every(v => !v || v & 32768), k = high < 16 ? 1 : high < 256 ? 2 : color ? 4 : 3; for (const v of [at, w, h, k]) o.u(v);
  if (k === 1) for (let i = 0; i < px.length; i += 2) o.b.push((px[i] << 4) | (px[i + 1] ?? 0)); else if (k === 2) for (const v of px) o.b.push(v); else if (k === 3) for (const s of [0, 8]) for (const v of px) o.b.push((v >> s) & 255);
  else for (const s of [0, 5, 10]) { const g = i => (i < 0 ? 0 : px[i] ? (px[i] >> s) & 31 : 32); for (let i = 0; i < px.length; i++) o.b.push((g(i) - g(i % w ? i - 1 : i - w)) & 63); }
}
export function readArt(r) {
  const [at, w, h, k] = [r.u(), r.u(), r.u(), r.u()], n = w * h, size = [0, Math.ceil(n / 2), n, n * 2, n * 3][k]; if (!size || w > 1024 || h > 1024 || at > 65535 || r.i + size > r.b.length) throw Error('Bad picture');
  const b = r.b.subarray(r.i, r.i + size), px = new Uint16Array(n); r.i += size;
  if (k === 1) for (let i = 0; i < n; i++) px[i] = i & 1 ? b[i >> 1] & 15 : b[i >> 1] >> 4; else if (k === 2) px.set(b); else if (k === 3) for (let i = 0; i < n; i++) px[i] = b[i] | (b[i + n] << 8);
  else { const v = new Uint8Array(size); for (let p = 0; p < 3; p++) for (let i = 0; i < n; i++) v[p * n + i] = (b[p * n + i] + (i ? v[p * n + (i % w ? i - 1 : i - w)] : 0)) & 63; for (let i = 0; i < n; i++) px[i] = v[i] === 32 ? 0 : 32768 | v[i] | (v[i + n] << 5) | (v[i + n * 2] << 10); }
  return { at, w, h, px };
}

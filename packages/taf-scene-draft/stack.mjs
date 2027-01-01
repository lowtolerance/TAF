import { Out } from './wire.mjs';

// Layers stacked by level. Each pixel finds its two topmost layers and mixes them, so layers can cross each other at any pixel.
// A layer is a map of 8x8 squares that can scroll, stretch, turn and lean into the distance, or a painted surface whose pixels carry their own level.
// Squares are 32-bit: a palette number, or a finished color with bit 24 set. Nothing here knows which machine a layer came from.
export const HOLE = 0x1000, // nothing here
  LIFT = 0x2000, // one level higher than the layer
  FIRM = 0x4000, // never see-through
  SIDE = 512, // squares along one side of a map
  MOST = 16384, // different squares
  LIST = 262144; // entries in the list of scales
/** What a layer is made of. A map reads place (x, y) of pixel i on line l from: scale * (turn of (p + l * dp, q + l * dq) + i * step) + place. */
export const PARTS = [
  'kind', 'level', 'share', 'line', 'dims', 'coarse', 'edge', 'map', 'half', 'maskX', 'maskY', 'calms', 'unit', 'kx', 'ky', // 0 off, 1 map, 2 surface
  'p', 'q', 'dp', 'dq', 'a', 'b', 'c', 'd', 'e', 'f', 'dx', 'dy', 'x', 'y', 'tone', 'masked',
  // A scale can come from a list, read along a line through it: entry scaleAt + (pixel * scaleX + line * scaleY). scaled: 1 across, 2 down, 4 place.
  // Some entries hide their pixel. A layer with after set shows only where the layer before it was hidden that way.
  'scaled', 'scaleAt', 'scaleX', 'scaleY', 'after',
  // A surface splits each pixel into level, share and color, unless its top bit marks a finished color.
  'surface', 'stride', 'direct', 'directShare', 'hollow', 'levelAt', 'levelMask', 'shareAt', 'shareMask', 'color', 'base', 'dark', 'dimBit', 'how', 'marked', 'glass',
  ...Array.from({ length: 8 }, (_, i) => 'level' + i), ...Array.from({ length: 8 }, (_, i) => 'share' + i),
];
const AT = Object.fromEntries(PARTS.map((n, i) => [n, i])), N = PARTS.length;
/** One number a line, added to the layer's own. from0 to1 are the two runs a mask lets through. */
export const TABLES = ['kx', 'ky', 'x', 'y', 'tone', 'off', 'from0', 'to0', 'from1', 'to1'];
const ROWS = TABLES.length, WHOLE = ['red', 'green', 'blue', 'line1', 'line2', 'line3', 'calm0', 'calm1', 'calm2', 'calm3'];
const { floor, min, max } = Math;

export class Stack {
  constructor({ size: [w, h], layers = 7, colors = 2048 }, surfaces) {
    Object.assign(this, { w, h, layers, surfaces });
    this.squares = new Uint32Array(MOST * 64); this.maps = Array.from({ length: layers }, () => new Uint16Array(SIDE * SIDE)); this.palette = new Uint32Array(colors); this.scales = new Int32Array(LIST); this.hidden = new Uint8Array(LIST); this.gone = new Uint8Array(w);
    // The last three numbers say how to mix (0 by share, 1 by the lower layer's share, 2 add), whether dark marks dim their own pixel, and which lines are drawn.
    this.now = new Float64Array(layers * N + 4); this.step = new Float64Array(this.now.length); this.sure = new Uint8Array(this.now.length);
    this.rows = Array.from({ length: layers * ROWS + WHOLE.length }, () => new Int32Array(h)); this.repairs = [];
    this.top = new Float64Array(w); this.tl = new Uint8Array(w); this.ti = new Uint8Array(w); this.under = new Float64Array(w); this.ul = new Uint8Array(w); this.ui = new Uint8Array(w);
  }
  // A pixel's color word: share in bits 24 up, then red, green, blue. info: line list, 4 dims, 8 dark, 16 dim bit.
  draw(out) {
    const { w, h, top, tl, ti, under, ul, ui, rows, layers } = this, whole = layers * ROWS, G = layers * N, mode = this.now[G], self = this.now[G + 1], first = this.now[G + 2], every = this.now[G + 3] || 1;
    for (let l = first, L = 0; l < h; l += every, L++) {
      tl.fill(0); ul.fill(0);
      // Earlier layers win a tie.
      for (let n = 0; n < layers; n++) { const k = this.now[n * N]; if (k === 1) this.#map(n, l, every > 1 ? L : l); else if (k === 2) this.#surface(n, l, every > 1 ? L : l); }
      const back = ((rows[whole][l] << 16) | (rows[whole + 1][l] << 8) | rows[whole + 2][l]) >>> 0;
      for (let i = 0, o = l * w; i < w; i++, o++) {
        if (!tl[i]) { out[o] = back; continue; }
        let c = top[i]; const how = ti[i], second = ul[i] ? under[i] : back + 0x3f000000, can = ul[i] ? ui[i] & 4 : 0;
        if (how & 3) { const q = rows[whole + 2 + (how & 3)][l] >>> 0; c = mix(mode, c, q); }
        if (how & 8 || (how & 16 && !(c & 0xffffff))) { c = can ? half(second) : second; }
        else { const s = floor(c / 16777216); if (mode ? s & 128 : (s & 63) < 63) c = mix(mode, c, second); if (how & 16 && self) c = half(c); }
        out[o] = c & 0xffffff;
      }
    }
    for (const [at, colors] of this.repairs) for (let i = 0; i < colors.length; i++) out[at + i] = colors[i];
  }
  #put(i, level, c, info) {
    if (level > this.tl[i]) { this.ul[i] = this.tl[i]; this.under[i] = this.top[i]; this.ui[i] = this.ti[i]; this.tl[i] = level; this.top[i] = c; this.ti[i] = info; }
    else if (level > this.ul[i]) { this.ul[i] = level; this.under[i] = c; this.ui[i] = info; }
  }
  // Two runs a line, or everything.
  #runs(at, on, l) { const { rows, w } = this; return on ? [rows[at][l], rows[at + 1][l], rows[at + 2][l], rows[at + 3][l]] : [0, w, 0, 0]; }
  #tone(n, l) { const t = this.now[n * N + AT.tone] + this.rows[n * ROWS + 4][l]; return t ? [s9(t >> 18), s9(t >> 9), s9(t)] : null; }
  #map(n, l, L) {
    const v = this.now, o = n * N, r = n * ROWS, { rows, squares, palette } = this, map = this.maps[v[o + AT.map]], whole = this.layers * ROWS;
    if (rows[r + 5][L]) return;
    const get = k => v[o + AT[k]], unit = 2 ** get('unit'), scaled = get('scaled'), after = get('after'), sx = get('scaleX'), from = get('scaleAt'), gone = this.gone; let kx = get('kx') + rows[r][L], ky = get('ky') + rows[r + 1][L]; let X = get('x') + rows[r + 2][L] * unit; const Y = get('y') + rows[r + 3][L] * unit;
    const p = get('p') + L * get('dp'), q = get('q') + L * get('dq'), a = mul(get('a'), p) + mul(get('b'), q) + get('c'), b = mul(get('d'), p) + mul(get('e'), q) + get('f'), dx = get('dx'), dy = get('dy');
    const mx = get('maskX'), my = get('maskY'), edge = get('edge'), coarse = get('coarse'), half2 = get('half'), level = get('level'), share = get('share'), info = get('line') | (get('dims') ? 4 : 0), tone = this.#tone(n, L);
    const runs = this.#runs(r + 6, get('masked'), L), calm = share !== 63 && this.calmed && get('calms') ? this.#runs(whole + 6, 1, l) : null;
    const slant = L * get('scaleY'); let at2 = -1; if (!after) gone.fill(0);
    for (let k = 0; k < 4; k += 2) for (let i = runs[k]; i < runs[k + 1]; i++) {
      const j = half2 ? i >> 1 : coarse > 1 ? i - (i % coarse) : i; if (after && !gone[i]) continue;
      if (scaled) { const s = (from + floor((slant + j * sx) / 65536)) & (LIST - 1); if (s !== at2) { at2 = s; const q = this.scales[s]; if (scaled & 1) kx = q; if (scaled & 2) ky = q; if (scaled & 4) X = q; } if (this.hidden[s]) { gone[i] = 1; continue; } if (after) gone[i] = 0; }
      let x = (floor((kx * (a + j * dx)) / 65536 + X) >> 16) & 65535, y = (floor((ky * (b + j * dy)) / 65536 + Y) >> 16) & 65535;
      if (edge === 2) { if (x > mx || y > my) continue; } else if (edge === 3) { if (x > 512 || y > 512) continue; } else { x &= mx; y &= my; }
      const cell = map[((y >> 3) & 511) * SIDE + ((x >> 3) & 511)], c = squares[(cell & 16383) * 64 + ((cell & 32768 ? 7 - (y & 7) : y & 7) << 3) + (cell & 16384 ? 7 - (x & 7) : x & 7)];
      if (c === HOLE) continue;
      const done = c & 0x1000000, rgb = done ? c & 0xffffff : palette[c & 2047] & 0xffffff, lift = done ? c & 0x2000000 : c & LIFT, firm = (done ? c & 0x4000000 : c & FIRM) || (calm && !((i >= calm[0] && i < calm[1]) || (i >= calm[2] && i < calm[3])));
      const at = level + (lift ? 1 : 0); if (at) this.#put(i, at, (firm ? 63 : share) * 16777216 + (tone ? shade(rgb, tone) : rgb), info);
    }
  }
  #surface(n, l, L) {
    const v = this.now, o = n * N, r = n * ROWS, get = k => v[o + AT[k]], s = this.surfaces[get('surface')], { palette } = this, stride = get('stride'), direct = get('direct'), hollow = get('hollow'), info = get('line');
    const la = get('levelAt'), lm = get('levelMask'), sa = get('shareAt'), sm = get('shareMask'), cm = get('color'), base = get('base'), dark = get('dark'), dimBit = get('dimBit'), how = get('how'), marked = get('marked'), glass = get('glass'), directShare = get('directShare');
    const level = o + AT.level0, share = o + AT.share0, tone = this.#tone(n, L), runs = this.#runs(r + 6, get('masked'), L), calm = this.#runs(this.layers * ROWS + 6, this.calmed, l), row = (L % s.h) * s.w;
    for (let k = 0; k < 4; k += 2) for (let i = runs[k]; i < runs[k + 1]; i++) {
      const p = s.b[row + ((i * stride) >> 1)]; if (!p) continue; const open = (i >= calm[0] && i < calm[1]) || (i >= calm[2] && i < calm[3]);
      if (direct && p & 32768) { if (p === 32768 && hollow) continue; const c = ((p & 31) << 19) | ((p & 992) << 6) | ((p & 31744) >> 7); if (v[level]) this.#put(i, v[level], (open ? directShare : 63) * 16777216 + (tone ? shade(c, tone) : c), info); continue; }
      const z = (p >> la) & lm, at = v[level + z], c = p & cm; if (!at) continue;
      if (c === dark) { this.#put(i, at, 63 * 16777216, info | 8); continue; }
      const full = palette[(base + c) & 2047], t = open && (marked ? full >>> 31 : (glass >> z) & 1), q = v[share + ((p >> sa) & sm)], a = !open ? 63 : how === 1 ? q | (t ? 128 : 0) : t ? q | (how === 2 ? 128 : 0) : 63, dim = dimBit && p & 32768, rgb = dim && !c ? 0 : full & 0xffffff;
      this.#put(i, at, a * 16777216 + (tone ? shade(rgb, tone) : rgb), info | (dim ? 16 : 0));
    }
  }

  // ---- Coding
  /**
   * Server side. want: { layers: [{ part: number, rows: { table: numbers } }], rows: { whole table: numbers }, mode, self, first, every, calmed, squares: [[number, pixels]],
   * cells: [[map, at, value]], palette: [[at, color]] }. Writes the difference to o and becomes it.
   */
  write(o, want) {
    const next = new Float64Array(this.now.length), rows = [];
    for (let n = 0; n < this.layers; n++) {
      const y = want.layers[n]; if (!y) { next.set(this.now.subarray(n * N, n * N + N), n * N); next[n * N] = 0; continue; }
      PARTS.forEach((k, i) => (next[n * N + i] = y[k] ?? 0)); TABLES.forEach((k, i) => { if (y.rows?.[k]) rows.push([n * ROWS + i, y.rows[k]]); else if (this.rows[n * ROWS + i].some(Boolean) && (i < 6 || y.masked)) rows.push([n * ROWS + i, new Int32Array(this.h)]); });
    }
    const G = this.layers * N; next[G] = want.mode ?? 0; next[G + 1] = want.self ?? 0; next[G + 2] = want.first ?? 0; next[G + 3] = want.every ?? 1;
    WHOLE.forEach((k, i) => { if (want.rows?.[k]) rows.push([this.layers * ROWS + i, want.rows[k]]); });
    this.calmed = want.calmed ? 1 : 0; o.b.push(this.calmed); this.#numbers(o, next); this.#tables(o, rows.filter(([n, t]) => t.some((v, i) => v !== this.rows[n][i])));
    this.#palette(o, want.palette ?? []); for (const [n, px] of want.squares ?? []) this.squares.set(px, n * 64); writeSquares(o, want.squares ?? []); this.#scales(o, want.scales ?? []); this.#cells(o, want.cells ?? []);
  }
  // A number that changed by the same amount twice is expected to go on.
  #guess(i) { return this.now[i] + (this.sure[i] ? this.step[i] : 0); }
  #settle(next) { next.forEach((v, i) => { const d = v - this.now[i]; this.sure[i] = d && d === this.step[i] ? 1 : 0; this.step[i] = d; }); this.now = next; }
  #numbers(o, next) { const list = []; next.forEach((v, i) => { const d = v - this.#guess(i); if (d) list.push([i, d]); }); o.u(list.length); let at = 0; for (const [i] of list) { o.u(i - at); at = i + 1; } for (const [, d] of list) o.v(d); this.#settle(next); }
  // A table is the old one, perhaps moved some lines, plus a change that mostly stays the same from line to line.
  #tables(o, list) {
    o.u(list.length); let at = 0;
    for (const [n, want] of list) {
      const old = this.rows[n], tries = [0, 1, -1, 2, -2, 3, -3, 4, -4].map(s => { const t = new Out(); let last = 0, calm = 0; const flush = () => { if (calm) { t.u(0); t.u(calm - 1); calm = 0; } }; for (let l = 0; l < want.length; l++) { const d = want[l] - (old[l + s] ?? 0), m = d - last; last = d; if (!m) { calm++; continue; } flush(); t.v(m); } flush(); return [s, t.b]; });
      const [s, b] = tries.reduce((a, c) => (c[1].length < a[1].length ? c : a)); o.u(n - at); at = n; o.v(s); o.u(b.length); for (const v of b) o.b.push(v); this.rows[n] = Int32Array.from(want);
    }
  }
  #palette(o, list) { o.u(list.length); if (!list.length) return; const small = list.every(([, c]) => !(c & 0x7f070707)); o.b.push(small ? 1 : 0); let at = 0; for (const [i] of list) { o.u(i - at); at = i + 1; } for (const [i, c] of list) { this.palette[i] = c; if (small) { const q = ((c >>> 9) & 0x7c00) | ((c >>> 6) & 0x3e0) | ((c >>> 3) & 31) | ((c >>> 16) & 0x8000); o.b.push(q & 255, q >> 8); } else o.b.push(c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24); } }
  #scales(o, list) { list = [...list].sort((a, b) => a[0] - b[0]).filter(([i], n, t) => t[n + 1]?.[0] !== i); o.u(list.length); let at = 0, last = 0; for (const [i] of list) { o.u(i - at); at = i + 1; } for (const [i, , h] of list) { this.hidden[i] = h; o.b.push(h); } for (const [i, k] of list) { this.scales[i] = k; o.v(k - last); last = k; } }
  #cells(o, list) { list = [...list].sort((a, b) => a[0] - b[0] || a[1] - b[1]); o.u(list.length); let at = 0, last = -1; for (const [m, i] of list) { const q = m * SIDE * SIDE + i; o.u(q - at); at = q + 1; } for (const [m, i, v] of list) { const d = (v & 16383) - last - 1; last = v & 16383; o.u((d >= 0 ? d * 2 : -d * 2 - 1) * 4 + (v >> 14)); this.maps[m][i] = v; } }
  /** Server side, after write: exact pixels for whatever the rules above missed. */
  repair(o, got, want) { const runs = []; for (let i = 0; i < want.length; i++) { if ((got[i] & 0xffffff) === want[i]) continue; const r = runs.at(-1); if (r && i - r[0] - r[1] < 4) r[1] = i - r[0] + 1; else runs.push([i, 1]); } this.repairs = runs.map(([at, n]) => [at, want.slice(at, at + n)]); o.u(runs.length); let at = 0; for (const [i, n] of runs) { o.u(i - at); o.u(n); at = i + n; } for (const k of [16, 8, 0]) for (const [, c] of this.repairs) for (const v of c) o.b.push((v >> k) & 255); return runs.reduce((n, r) => n + r[1], 0); }
  /** Client side. */
  read(r) {
    const bad = () => { throw Error('Bad stack'); }, count = most => { const n = r.u(); if (n > most) bad(); return n; }, byte = () => { if (r.i >= r.b.length) bad(); return r.b[r.i++]; };
    this.calmed = byte();
    { const n = count(this.now.length), next = this.now.map((_, i) => this.#guess(i)), at = []; let q = 0; for (let k = 0; k < n; k++) { q += r.u(); if (q >= next.length) bad(); at.push(q++); } for (const i of at) next[i] += r.v(); this.#settle(next); this.#check(bad); }
    { const n = count(this.rows.length); let at = 0; for (let k = 0; k < n; k++) { at += r.u(); const old = this.rows[at] ?? bad(), s = r.v(), end = r.u() + r.i, t = new Int32Array(this.h); let last = 0, l = 0; while (r.i < end) { const m = r.v(); let c = 1; if (!m) c = r.u() + 1; if (l + c > this.h) bad(); while (c--) { last += m; t[l] = (old[l + s] ?? 0) + last; l++; } } if (l !== this.h) bad(); this.rows[at] = t; } }
    { const n = count(this.palette.length); if (n) { const small = byte(), at = []; let q = 0; for (let k = 0; k < n; k++) { q += r.u(); if (q >= this.palette.length) bad(); at.push(q++); } for (const i of at) { if (small) { const c = byte() | (byte() << 8); this.palette[i] = (((c & 0x7c00) << 9) | ((c & 0x3e0) << 6) | ((c & 31) << 3) | ((c & 0x8000) << 16)) >>> 0; } else this.palette[i] = (byte() | (byte() << 8) | (byte() << 16) | (byte() << 24)) >>> 0; } } }
    readSquares(r, this.squares, bad);
    { const n = count(LIST), at = []; let q = 0, last = 0; for (let k = 0; k < n; k++) { q += r.u(); if (q >= LIST) bad(); at.push(q++); } for (const i of at) this.hidden[i] = byte(); for (const i of at) { last += r.v(); this.scales[i] = last; } }
    { const n = count(this.layers * SIDE * SIDE), at = []; let q = 0, last = -1; for (let k = 0; k < n; k++) { q += r.u(); if (q >= this.layers * SIDE * SIDE) bad(); at.push(q++); } for (const i of at) { const v = r.u(), z = floor(v / 4), d = z % 2 ? -(z + 1) / 2 : z / 2; last += d + 1; if (last < 0 || last >= MOST) bad(); this.maps[floor(i / (SIDE * SIDE))][i % (SIDE * SIDE)] = last | ((v & 3) << 14); } }
    { const n = count(this.w * this.h), runs = []; let at = 0, all = 0; for (let k = 0; k < n; k++) { at += r.u(); const c = r.u(); if (at + c > this.w * this.h) bad(); runs.push([at, c]); at += c; all += c; } const px = new Uint32Array(all); for (const k of [16, 8, 0]) for (let i = 0; i < all; i++) px[i] |= byte() << k; let i = 0; this.repairs = runs.map(([o, c]) => [o, px.subarray(i, (i += c))]); }
  }
  #check(bad) { for (let n = 0; n < this.layers; n++) { const g = k => this.now[n * N + AT[k]];  if (!Number.isSafeInteger(g('kx')) || g('kind') < 0 || g('kind') > 2 || (g('kind') === 1 && !this.maps[g('map')]) || (g('kind') === 2 && (!this.surfaces[g('surface')] || g('stride') * this.w > this.surfaces[g('surface')].w * 2 + 1))) bad(); } }
}
const s9 = v => (v << 23) >> 23, mul = (a, b) => floor((a * b) / 65536), cap = v => (v < 0 ? 0 : v > 255 ? 255 : v);
const shade = (c, [r, g, b]) => (cap(((c >> 16) & 255) + r) << 16) | (cap(((c >> 8) & 255) + g) << 8) | cap((c & 255) + b);
// Shares count to 63. Each side is rounded down on its own.
const part = (a, b, k) => { let c = 0; for (let s = 0; s < 24; s += 8) c |= ((((((a >> s) & 255) * k) / 255) | 0) + ((((b >> s) & 255) * (255 - k)) / 255 | 0)) << s; return c; };
const half = c => part(0, c, (32 << 2) + 3) + 63 * 16777216;
function mix(mode, top, under) {
  const a = top % 16777216, b = under % 16777216, s = floor(top / 16777216);
  if (mode === 2) { let c = 0; for (let k = 0; k < 24; k += 8) c |= min(255, ((a >> k) & 255) + ((b >> k) & 255)) << k; return c + 63 * 16777216; }
  if (mode === 1) return s & 128 ? part(a, b, ((floor(under / 16777216) & 63) << 2) + 3) + (s & 63) * 16777216 : top;
  return part(a, b, ((s & 63) << 2) + 3) + 63 * 16777216;
}

// New squares come in five forms, from sixteen neighboring palette colors to finished 24-bit pixels.
function form(px) {
  let lo = Infinity, hi = 0, done = 0; for (const c of px) { if (c === HOLE) continue; if (c & 0x1000000) done++; lo = min(lo, c); hi = max(hi, c); }
  if (lo === Infinity) return [1, 0]; if (done) return px.every(c => c === HOLE || (c & 0x1070707) === 0x1000000 && !(c & 0x6000000)) ? [4, 0] : [5, 0];
  for (const [k, n] of [[1, 16], [2, 256]]) { const base = lo - (lo % n); if (hi < base + n && !px.some(c => c === base)) return [k, base]; } return [3, 0];
}
function writeSquares(o, list) {
  o.u(list.length); let at = 0, was = 0;
  for (const [n, px] of list) {
    const [k, base] = form(px); o.v(n - at); at = n + 1; o.b.push(k);
    if (k < 3) { o.v(base - was); was = base; if (k === 1) for (let i = 0; i < 64; i += 2) o.b.push(((px[i] === HOLE ? 0 : px[i] - base) << 4) | (px[i + 1] === HOLE ? 0 : px[i + 1] - base)); else for (const c of px) o.b.push(c === HOLE ? 0 : c - base); }
    else if (k === 3) for (const s of [0, 8]) for (const c of px) o.b.push((c >> s) & 255);
    else if (k === 4) for (const s of [16, 8, 0]) for (let i = 0; i < 64; i++) { const g = j => (j < 0 ? 0 : px[j] === HOLE ? 32 : (px[j] >> (s + 3)) & 31); o.b.push((g(i) - g(i & 7 ? i - 1 : i - 8)) & 63); }
    else for (const s of [0, 8, 16, 24]) for (const c of px) o.b.push((c >>> s) & 255);
  }
}
function readSquares(r, out, bad) {
  const many = r.u(); let at = 0, was = 0; if (many > MOST) bad();
  for (let q = 0; q < many; q++) {
    const n = at + r.v(), k = r.b[r.i++], o = n * 64, base = k < 3 ? (was += r.v()) : 0, size = [0, 32, 64, 128, 192, 256][k]; at = n + 1; if (!size || n < 0 || n >= MOST || r.i + size > r.b.length) bad(); const b = r.b.subarray(r.i, r.i + size); r.i += size;
    if (k === 1) for (let i = 0; i < 64; i++) { const c = i & 1 ? b[i >> 1] & 15 : b[i >> 1] >> 4; out[o + i] = c ? base + c : HOLE; }
    else if (k === 2) for (let i = 0; i < 64; i++) out[o + i] = b[i] ? base + b[i] : HOLE;
    else if (k === 3) for (let i = 0; i < 64; i++) out[o + i] = b[i] | (b[i + 64] << 8);
    else if (k === 5) for (let i = 0; i < 64; i++) out[o + i] = (b[i] | (b[i + 64] << 8) | (b[i + 128] << 16) | (b[i + 192] << 24)) >>> 0;
    else { const v = new Uint8Array(192); for (let p = 0; p < 3; p++) for (let i = 0; i < 64; i++) v[p * 64 + i] = (b[p * 64 + i] + (i ? v[p * 64 + (i & 7 ? i - 1 : i - 8)] : 0)) & 63; for (let i = 0; i < 64; i++) out[o + i] = v[i] === 32 ? HOLE : 0x1000000 | (v[i] << 19) | (v[i + 64] << 11) | (v[i + 128] << 3); }
  }
}
export const PART = AT;

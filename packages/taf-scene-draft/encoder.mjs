// Server half: edits, a drawing list, pixel patches and voice changes in, one small packet out.
import { deflateRawSync } from 'node:zlib';
import { writePaint } from './paint.mjs';
import { writeHall } from './player.mjs';
import { writeArt } from './stretch.mjs';
import { Out, defs, lookup, units } from './wire.mjs';

const defaults = { px: [1], rect: [1], disc: [1], glow: [], line: [1, 1] };

/** Named operations to whole numbers, dropping what cannot touch the screen. */
export function quantize(list, precision, w, h) {
  const S = units(precision),
    [, cx, cy] = list.find(o => o[0] === 'cam') ?? [0, 0, 0],
    out = [];
  for (const [n, ...a] of list) {
    const base = n.replace('p_', ''),
      t = defs[lookup.get(n)][1];
    if (defaults[base]) while (a.length < t.length) a.push(defaults[base][a.length - (t.length - defaults[base].length)]);
    if (base === 'px') {
      a[0] = Math.trunc(a[0]);
      a[1] = Math.trunc(a[1]);
    }
    if (base === 'rect') for (let i = 0; i < 4; i++) a[i] = Math.round(a[i]);
    if (
      (n === 'px' && (a[0] < 0 || a[1] < 0 || a[0] >= w || a[1] >= h)) ||
      (n === 'rect' && (a[0] >= w || a[1] >= h || a[0] + a[2] <= 0 || a[1] + a[3] <= 0)) ||
      ((n === 'disc' || n === 'glow') && (a[0] + a[2] < -1 || a[1] + a[2] < -1 || a[0] - a[2] > w || a[1] - a[2] > h)) ||
      (n === 'line' &&
        (Math.max(a[0], a[2]) < -4 ||
          Math.min(a[0], a[2]) > w + 4 ||
          Math.max(a[1], a[3]) < -4 ||
          Math.min(a[1], a[3]) > h + 4)) ||
      (t.at(-1) === 'a' && a.at(-1) === 0)
    )
      continue;
    if (a.length !== t.length) throw Error(`${n} needs ${t.length} numbers, got ${a.length}`);
    out.push([
      lookup.get(n),
      ...a.map((v, i) => Math.round((v + (t[i] === 'I' || t[i] === 'X' ? cx : t[i] === 'J' || t[i] === 'Y' ? cy : 0)) * S[t[i]])),
    ]);
  }
  return out;
}

/** One tile as bit planes, eight bytes each. */
export function planes(px, depth) {
  const out = [];
  for (let p = 0; p < depth; p++)
    for (let y = 0; y < 8; y++) {
      let v = 0;
      for (let x = 0; x < 8; x++) v = (v << 1) | ((px[y * 8 + x] >> p) & 1);
      out.push(v);
    }
  return out;
}

export class Encoder {
  #list = [];
  #past = Buffer.alloc(0);
  #last = new Map();
  constructor({ depth = 2 } = {}) {
    this.depth = depth;
  }

  /** groups: edits before the frame, then one group per mark in the list. */
  frame({ groups = [[]], list = [], patches = [], sound, notes }, commit = true) {
    const o = new Out(),
      last = new Map(this.#last);
    o.b.push(groups.length);
    for (const g of groups) this.#edits(o, g);
    this.#delta(o, list);
    o.u(patches.length);
    let at = 0;
    for (const [p, colors] of patches) {
      o.u(p - at);
      o.u(colors.length);
      colors.forEach(c => o.u(c));
      at = p + colors.length;
    }
    if (sound) {
      o.u(sound.total);
      o.u(sound.events.length);
      let t = 0;
      for (const [x] of sound.events) {
        o.u(x - t);
        t = x;
      }
      for (const [, v, f] of sound.events) o.b.push((v << 2) | f);
      for (const [, v, f, x] of sound.events)
        if (f === 3) o.v(x);
        else {
          const k = v * 4 + f;
          o.v(x - (last.get(k) ?? 0));
          last.set(k, x);
        }
    }
    if (notes) {
      o.u(notes.total);
      o.u(notes.events.length);
      let t = 0;
      for (const [x] of notes.events) {
        o.u(x - t);
        t = x;
      }
      for (const [, c] of notes.events) o.u(c);
      for (const [, c, x] of notes.events) {
        o.v(x - (last.get('n' + c) ?? 0));
        last.set('n' + c, x);
      }
    }
    const raw = Buffer.from(o.b),
      z = deflateRawSync(raw, { level: 9, ...(this.#past.length ? { dictionary: this.#past } : {}) });
    if (commit) {
      this.#past = Buffer.concat([this.#past, raw]).subarray(-32768);
      this.#list = list;
      this.#last = last;
    }
    return z.length < raw.length ? Buffer.concat([Buffer.of(1), z]) : Buffer.concat([Buffer.of(0), raw]);
  }

  #edits(o, group) {
    for (const e of group) {
      if (e.k === 'tiles') {
        const depth = e.depth ?? this.depth;
        if (depth === this.depth) o.b.push(1);
        else o.b.push(8, depth);
        o.u(e.at);
        o.u(e.data.length);
        for (const px of e.data) o.b.push(...planes(px, depth));
      } else if (e.k === 'redraw') {
        // Artwork that replaces what a tile number shows, as the difference from what is there now or at a fixed distance.
        const depth = e.depth ?? this.depth;
        o.b.push(18, depth, e.off === undefined ? 0 : 1);
        if (e.off !== undefined) o.v(e.off);
        o.u(e.n.length);
        e.n.forEach((n, i) => o.u(n - (i ? e.n[i - 1] + 1 : 0)));
        e.at.forEach((a, i) => o.v(a - (i ? e.at[i - 1] + 1 : 0)));
        e.data.forEach((px, i) => o.b.push(...planes(e.was ? px.map((v, j) => v ^ e.was[i][j]) : px, depth)));
      } else if (e.k === 'banks') {
        o.b.push(19);
        o.u(e.runs.length);
        e.runs.forEach(([n], i) => o.u(n - (i ? e.runs[i - 1][0] + e.runs[i - 1][2] : 0)));
        e.runs.forEach(([, slot], i) => o.v(slot - (i ? e.runs[i - 1][1] + e.runs[i - 1][2] : 0)));
        e.runs.forEach(([, , many]) => o.u(many));
      } else if (e.k === 'bank') {
        o.b.push(2);
        o.u(e.at);
        o.u(e.slot);
        o.u(e.n);
      } else if (e.k === 'cells' || e.k === 'attrs') {
        o.b.push(e.k === 'cells' ? 3 : 4);
        for (const v of [e.page, e.x, e.y, e.w, e.h, ...e.data]) o.u(v);
      } else if (e.k === 'palette') {
        o.b.push(5);
        o.u(e.at);
        o.u(e.data.length);
        e.data.forEach(v => o.u(v));
      } else if (e.k === 'wave') {
        o.b.push(7);
        o.u(e.at);
        o.u(e.data.length);
        e.data.forEach(v => o.u(v));
      } else if (e.k === 'sample') {
        o.b.push(10);
        o.u(e.at);
        o.u(e.from);
        o.u(e.size);
        o.v(e.loop);
        o.u(e.data.length);
        for (const v of e.data) o.b.push(v);
      } else if (e.k === 'room') {
        o.b.push(11);
        o.u(e.delay);
        o.v(e.feedback);
        o.v(e.left);
        o.v(e.right);
        o.u(e.noise);
        for (const v of [...e.main, ...e.taps]) o.v(v);
      } else if (e.k === 'table') {
        const packed = [];
        for (const v of e.data) packed.at(-1)?.[1] === v ? packed.at(-1)[0]++ : packed.push([1, v]);
        o.b.push(9);
        o.u(e.at);
        o.u(packed.length);
        for (const [many, v] of packed) {
          o.u(many);
          o.v(v);
        }
      } else if (e.k === 'paint') {
        o.b.push(13);
        writePaint(o, e);
      } else if (e.k === 'shapes') {
        // Already coded, because the shape coder has a memory of its own.
        o.b.push(15);
        o.u(e.at);
        for (const v of e.bytes) o.b.push(v);
      } else if (e.k === 'stack') {
        // Already coded, like shapes.
        o.b.push(20);
        for (const v of e.bytes) o.b.push(v);
      } else if (e.k === 'art') {
        o.b.push(21);
        writeArt(o, e);
      } else if (e.k === 'rows') {
        o.b.push(22);
        for (const v of [e.at, e.rows, e.odd, e.bytes]) o.u(v);
      } else if (e.k === 'clip') {
        o.b.push(17);
        for (const v of [e.at, e.from, e.size, e.skip, e.data.length]) o.u(v);
        for (const v of e.data) o.b.push(v);
      } else if (e.k === 'hall') {
        o.b.push(16);
        writeHall(o, e);
      } else if (e.k === 'stream') {
        o.b.push(14);
        o.u(e.data.length);
        for (const v of e.data) o.b.push(v);
      } else if (e.k === 'matrix') {
        o.b.push(12);
        o.u(e.data.length);
        for (const [i, d] of e.data) {
          o.u(i);
          for (const v of d) o.v(v);
        }
      } else if (e.k === 'sprites') {
        o.b.push(6);
        o.u(e.data.length);
        let p = -1;
        for (const [i] of e.data) {
          o.u(i - p - 1);
          p = i;
        }
        for (const [, d] of e.data) o.b.push(d.reduce((m, v, j) => m | (v ? 1 << j : 0), 0));
        for (let j = 0; j < (e.data[0]?.[1].length ?? 0); j++) for (const [, d] of e.data) if (d[j]) o.v(d[j]);
      }
    }
    o.b.push(0);
  }

  #delta(o, cur) {
    const prev = this.#list,
      at = new Map(),
      same = (a, b) => b && a.length === b.length && a.every((v, i) => v === b[i]);
    prev.forEach((p, i) => {
      const k = p.join();
      at.has(k) ? at.get(k).push(i) : at.set(k, [i]);
    });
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
        let m = 0;
        for (let i = 1; i < q.length; i++) if (q[i] !== old[i]) m |= 1 << (i - 1);
        o.b.push(192 | q[0], m & 255);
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
  }
}

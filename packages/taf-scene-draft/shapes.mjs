import { Stretcher } from './stretch.mjs';
import { Out } from './wire.mjs';

// Shapes drawn into a painted surface: triangles, boxes and lines, flat, shaded or textured, solid or see-through.
// Colors are 15-bit (red low) with one spare mark bit on top. Textures are read from the same surface that is drawn into.
// Nothing here knows which machine a shape came from.

export const KIND = { fill: 0, box: 1, line: 2, tri: 3, quad: 4, copy: 5, place: 6 };
// A look is everything about a shape apart from its numbers:
//   kind, glass (0 solid, 1 half and half, 2 add, 3 take away, 4 add a quarter), dither, deep (texture bits: 0, 4, 8 or 16), raw (texture is
//   not tinted), tx ty (texture corner), px py (its colors), four texture wrap numbers (and, or for each direction), smooth (one color per corner).
// A place is a look too: kind, left, top, right, bottom, x and y added to every corner, mark (set the spare bit), keep (leave marked pixels alone).
// Kinds 7 to 11 are stretched pictures and their relatives, see stretch.mjs. Their look: kind, how it lands, flags, has a picture, stop mark, flips, and
// again one shade per corner at the end. Their numbers start with the picture and its color bank, or with a plain color.
export const LOOK = 14;
/** How many numbers a look needs: [colors and texture positions, corners]. */
export function sizes(l) {
  const k = l[0],
    n = k === 3 || k === 4 ? k : k === 2 ? 2 : 1,
    c = l[13] ? n * 3 : 3,
    t = l[3] ? n * 2 : 0;
  if (k > 6) return k === 11 ? [0, 0] : [(l[3] ? 2 : 3) + (l[13] ? 12 : 0), k === 8 || k === 10 ? 4 : 8];
  return k === 6 ? [0, 0] : k === 0 ? [1, 4] : k === 5 ? [0, 6] : k === 1 ? [c + t, 4] : [c + t, n * 2];
}
const DITHER = [-4, 0, -3, 1, 2, -2, 3, -1, -3, 1, -4, 0, 3, -1, 2, -2];

const { min, max, ceil, floor, trunc, abs } = Math,
  s11 = v => (v << 21) >> 21;

/** Client side: draws a list of { l, rest, xy } into a surface { w, h, b }. Sizes must be powers of two. */
export class Shapes {
  constructor(surface, art = []) {
    this.stretcher = new Stretcher(surface, art);
    if (surface.w & (surface.w - 1) || surface.h & (surface.h - 1))
      throw Error('Shapes need a surface with sizes that are powers of two');
    this.s = surface;
    this.place = [6, 0, 0, surface.w - 1, surface.h - 1, 0, 0, 0, 0];
  }
  draw(list) {
    for (const s of list) if (s.l[0] > 6) this.stretcher.one(s); else this.#one(s.l, s.rest, s.xy);
  }
  #one(l, c, p) {
    const [k] = l,
      { w, h, b } = this.s,
      X = w - 1,
      Y = h - 1;
    if (k === 6) this.place = l;
    else if (k === 0) {
      const from = p[0] & X,
        wide = min(w, p[2]);
      for (let j = 0; j < min(h, p[3]); j++) {
        const row = ((p[1] + j) & Y) * w;
        b.fill(c[0], row + from, min(row + w, row + from + wide));
        if (from + wide > w) b.fill(c[0], row, row + from + wide - w);
      }
    } else if (k === 5) {
      const [sx, sy, x, y] = p,
        W = min(w, p[4]),
        H = min(h, p[5]),
        t = new Uint16Array(W * H),
        mark = this.place[7] ? 32768 : 0;
      for (let j = 0, n = 0; j < H; j++) for (let i = 0; i < W; i++) t[n++] = b[((sy + j) & Y) * w + ((sx + i) & X)];
      for (let j = 0, n = 0; j < H; j++)
        for (let i = 0; i < W; i++, n++) {
          const o = ((y + j) & Y) * w + ((x + i) & X);
          if (!this.place[8] || !(b[o] & 32768)) b[o] = t[n] | mark;
        }
    } else {
      const n = k === 1 ? 1 : k,
        [, , , , , ox, oy] = this.place,
        smooth = l[13],
        at = smooth ? n * 3 : 3,
        o = this.#look(l);
      const corner = i => {
        const a = smooth ? i * 3 : 0,
          u = at + i * 2;
        return [s11(p[i * 2] + ox), s11(p[i * 2 + 1] + oy), c[a], c[a + 1], c[a + 2], l[3] ? c[u] : 0, l[3] ? c[u + 1] : 0];
      };
      if (k === 1) this.#box(corner(0), p[2], p[3], o);
      else if (k === 2) this.#line(corner(0), corner(1), o);
      else {
        const q = Array.from({ length: n }, (_, i) => corner(i));
        this.#tri(q[0], q[1], q[2], o);
        if (n === 4) this.#tri(q[1], q[2], q[3], o);
      }
    }
  }
  #look(l) {
    return {
      glass: l[1],
      dither: l[2],
      deep: l[3],
      raw: l[4],
      tx: l[5],
      ty: l[6],
      px: l[7],
      py: l[8],
      a: l[9],
      b: l[10],
      c: l[11],
      d: l[12],
    };
  }
  // One row of a shape. Colors and texture positions are in 1/4096 and change by a fixed step per pixel. Kept as one plain loop for speed.
  #span(y, left, right, r, g, b, u, v, dr, dg, db, du, dv, o) {
    const { w, h, b: B } = this.s,
      { glass, deep, raw } = o,
      mark = this.place[7] ? 32768 : 0,
      keep = this.place[8],
      add = glass === 4 ? 2 : 0,
      row = y * w;
    if (!deep && !glass && !keep && !o.dither && !dr && !dg && !db) {
      B.fill(
        (((r >> 12) & 255) >> 3) | ((((g >> 12) & 255) >> 3) << 5) | ((((b >> 12) & 255) >> 3) << 10) | mark,
        row + left,
        max(row + left, row + right + 1),
      );
      return;
    }
    const { a: ma, b: mb, c: mc, d: md, tx, ty } = o,
      colors = o.py * w,
      px = o.px,
      W = w - 1,
      H = h - 1,
      shift = deep === 8 ? 1 : deep === 4 ? 2 : 0,
      part = (1 << shift) - 1,
      bits = (1 << deep) - 1,
      D = (y & 3) * 4,
      dither = o.dither && !(deep && raw);
    for (let x = left; x <= right; x++, r += dr, g += dg, b += db, u += du, v += dv) {
      const i = row + x;
      if (keep && B[i] & 32768) continue;
      let R = (r >> 12) & 255,
        G = (g >> 12) & 255,
        K = (b >> 12) & 255,
        top = 0,
        see = glass;
      if (deep) {
        const U = ((u >> 12) & 255 & ma) | mb,
          V = ((v >> 12) & 255 & mc) | md;
        let c = B[((ty + V) & H) * w + ((tx + (U >> shift)) & W)];
        if (shift) c = B[colors + ((px + ((c >> ((U & part) * deep)) & bits)) & W)];
        if (!c) continue;
        top = c & 32768;
        if (!top) see = 0;
        if (raw) {
          R = (c & 31) << 3;
          G = ((c >> 5) & 31) << 3;
          K = ((c >> 10) & 31) << 3;
        } else {
          R = ((c & 31) * R) >> 4;
          G = (((c >> 5) & 31) * G) >> 4;
          K = (((c >> 10) & 31) * K) >> 4;
        }
      }
      if (dither) {
        const d = DITHER[D + (x & 3)];
        R += d;
        G += d;
        K += d;
      }
      R = R < 0 ? 0 : R > 255 ? 31 : R >> 3;
      G = G < 0 ? 0 : G > 255 ? 31 : G >> 3;
      K = K < 0 ? 0 : K > 255 ? 31 : K >> 3;
      if (see) {
        const was = B[i],
          p = was & 31,
          q = (was >> 5) & 31,
          t = (was >> 10) & 31;
        if (see === 1) {
          R = (R + p) >> 1;
          G = (G + q) >> 1;
          K = (K + t) >> 1;
        } else if (see === 3) {
          R = p > R ? p - R : 0;
          G = q > G ? q - G : 0;
          K = t > K ? t - K : 0;
        } else {
          R = min(31, p + (R >> add));
          G = min(31, q + (G >> add));
          K = min(31, t + (K >> add));
        }
      }
      B[i] = R | (G << 5) | (K << 10) | top | mark;
    }
  }
  // A pixel is inside when its corner is. A shared edge belongs to the shape on its right or below, so neighbors never overlap.
  #tri(p, q, s, o) {
    let area = (q[0] - p[0]) * (s[1] - p[1]) - (s[0] - p[0]) * (q[1] - p[1]);
    if (!area) return;
    const x = min(p[0], q[0], s[0]),
      X = max(p[0], q[0], s[0]),
      y = min(p[1], q[1], s[1]),
      Y = max(p[1], q[1], s[1]);
    if (X - x > 1023 || Y - y > 511) return;
    if (area < 0) {
      [q, s] = [s, q];
      area = -area;
    }
    const [, L, T, R, B] = this.place,
      edges = [
        [p, q],
        [q, s],
        [s, p],
      ];
    // Color and texture position start at the leftmost corner (of two, the upper) and change by whole 1/4096 steps.
    const from = [p, q, s].reduce((a, b) => (b[0] < a[0] || (b[0] === a[0] && b[1] < a[1]) ? b : a)),
      G = [];
    for (let k = 2; k < 7; k++) {
      const a = q[k] - p[k],
        b = s[k] - p[k];
      G.push([
        trunc(((a * (s[1] - p[1]) - b * (q[1] - p[1])) * 4096) / area),
        trunc(((b * (q[0] - p[0]) - a * (s[0] - p[0])) * 4096) / area),
        from[k] * 4096 + 2048,
      ]);
    }
    for (let j = max(T, y); j < Y && j <= B; j++) {
      let l = max(L, x),
        r = min(R, X - 1);
      for (const [a, b] of edges) {
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          c = dx * (j - a[1]) - (dy < 0 || (!dy && dx > 0) ? 0 : 1);
        if (dy < 0) l = max(l, a[0] + ceil(c / dy));
        else if (dy) r = min(r, a[0] + floor(c / dy));
        else if (c < 0) r = -1;
      }
      if (l > r) continue;
      const a = l - from[0],
        b = j - from[1],
        at = k => (G[k][2] + G[k][0] * a + G[k][1] * b) | 0;
      this.#span(j, l, r, at(0), at(1), at(2), at(3), at(4), G[0][0] | 0, G[1][0] | 0, G[2][0] | 0, G[3][0] | 0, G[4][0] | 0, o);
    }
  }
  #box([x, y, r, g, b, u, v], w, h, o) {
    const [, L, T, R, B] = this.place,
      l = max(L, x),
      end = min(R, x + w - 1);
    if (l > end) return;
    for (let j = max(0, T - y); j < h && y + j <= B; j++)
      this.#span(y + j, l, end, r << 12, g << 12, b << 12, (u + l - x) << 12, (v + j) << 12, 0, 0, 0, 4096, 0, o);
  }
  // A line runs from its left end and also draws its last pixel. Colors change in whole 1/4096 steps, as in triangles.
  #line(p, q, o) {
    if (p[0] >= q[0]) [p, q] = [q, p];
    const n = max(abs(q[0] - p[0]), abs(q[1] - p[1])),
      [, L, T, R, B] = this.place,
      step = [2, 3, 4].map(j => (n ? trunc(((q[j] - p[j]) * 4096) / n) : 0));
    if (q[0] - p[0] > 1023 || abs(q[1] - p[1]) > 511) return;
    for (let k = 0; k <= n; k++) {
      const at = j => floor(p[j] + ((q[j] - p[j]) * k) / (n || 1) + 0.5),
        tone = j => p[j] * 4096 + 2048 + step[j - 2] * k,
        x = at(0),
        y = at(1);
      if (x >= L && x <= R && y >= T && y <= B) this.#span(y, x, x, tone(2), tone(3), tone(4), 0, 0, 0, 0, 0, 0, 0, o);
    }
  }
}

// ---- Coding. A frame's shapes are described as changes from the last frame's shapes.
/** Where a 3D point lands on the screen. A view is a 3 by 3 turn in 1/4096, a move, the screen center in 1/65536 and the zoom. */
export function project(v, [x, y, z]) {
  const at = i => floor(v[9 + i] + (v[i * 3] * x + v[i * 3 + 1] * y + v[i * 3 + 2] * z) / 4096),
    d = at(2),
    near = q => max(-32768, min(32767, q)),
    zoom = d > 0 ? min(131071, floor((v[14] * 131072) / d / 2 + 0.5)) : 131071;
  return [0, 1].map(i => max(-1024, min(1023, floor((v[12 + i] + near(at(i)) * zoom) / 65536))));
}
/**
 * The color of a corner under some lamps. A lamp set is a 3 by 3 table of directions, a 3 by 3 table of colors, both in 1/4096, and a glow.
 * facing is where the surface points, base its own color, with 256 for plain white light.
 */
export function light(v, facing, base) {
  const cap = q => max(0, min(32767, q)),
    hit = [0, 1, 2].map(i => cap(floor((v[i * 3] * facing[0] + v[i * 3 + 1] * facing[1] + v[i * 3 + 2] * facing[2]) / 4096)));
  return base.map((b, i) =>
    min(
      255,
      floor(
        (b * cap(floor(v[18 + i] + (v[9 + i * 3] * hit[0] + v[10 + i * 3] * hit[1] + v[11 + i * 3] * hit[2]) / 4096))) / 4096,
      ),
    ),
  );
}
/**
 * The same for a plain camera: a turn as the first three parts of a quaternion in 1/4194304, a move in 1/16 of a point's own step, the screen
 * center and the zoom. Positions are rounded down.
 */
export function see(v, [x, y, z]) {
  const R = (v.turn ??= turned(v)),
    d = R[6] * x + R[7] * y + R[8] * z + v[5] / 16,
    at = i => floor(((R[i * 3] * x + R[i * 3 + 1] * y + R[i * 3 + 2] * z + v[3 + i] / 16) * v[8]) / (d > 0.001 ? d : 0.001)) + v[6 + i];
  return [max(-4096, min(4095, at(0))), max(-4096, min(4095, at(1)))];
}
function turned(v) {
  const [x, y, z] = [v[0] / 4194304, v[1] / 4194304, v[2] / 4194304],
    w = Math.sqrt(max(0, 1 - x * x - y * y - z * z));
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}
const VIEW = 15,
  LAMP = 21,
  STREAMS = 14,
  KEPT = 4000;
const same = l => l[0] === 1 || l[0] === 0 || l[0] === 5 || l[0] === 8; // later pairs are sizes, not corners
const NONE = [],
  plain = k => k < 3 || k === 9,
  corners = l => (l[0] === 1 || l[0] === 8 ? 1 : l[0] === 10 ? 2 : l[0] > 6 ? 4 : l[0]),
  solid3d = l => (l[0] && l[0] < 5) || l[0] === 7,
  guess = (v, f, on) => (v ? v.v[f] + (on ? v.step[f] : 0) : 0);
// Which view of this frame continues each view of the last one.
const follow = list => {
  const m = new Map();
  list.forEach((v, i) => {
    if (!m.has(v.ref)) m.set(v.ref, i);
  });
  return m;
};
/** Server side: numbers the views or lamps a frame uses, and decides by vote which old one each continues. */
class Followed {
  list = [];
  at = new Map();
  votes = [];
  constructor(old) {
    this.old = old;
  }
  id(v, was) {
    let i = this.at.get(v);
    if (i === undefined) {
      this.at.set(v, (i = this.list.length));
      this.list.push({ v, ref: 0 });
      this.votes.push(new Map());
    }
    if (was >= 0) this.votes[i].set(was, (this.votes[i].get(was) ?? 0) + 1);
    return i;
  }
  settle() {
    this.list.forEach((v, i) => {
      v.ref = [...this.votes[i]].sort((a, b) => b[1] - a[1])[0]?.[0] ?? Math.min(i, max(0, this.old.length - 1));
    });
    return follow(this.list);
  }
}
/**
 * Every shape says which old shape it continues, so only differences travel. A corner is guessed in one of two ways:
 * from a 3D point and this frame's view of it, or from where the same corner went when it was last seen this frame.
 * Shapes that vanish are remembered for a while, because in 3D they often come back.
 */
export class ShapeCoder {
  /** camera: 'plain' for views as in see, otherwise as in project. */
  constructor(camera) {
    this.view = camera === 'plain' ? { size: 9, at: see } : { size: VIEW, at: project };
    this.#clear();
  }
  #clear() {
    this.looks = [];
    this.points = [];
    this.views = [];
    this.lamps = [];
    this.past = [];
    this.lookAt = new Map();
    this.pointAt = new Map();
  }
  #run(io, shapes, plan, views, lamps) {
    const { past } = this,
      list = [],
      seen = new Map(),
      map = follow(views),
      glow = follow(lamps);
    let e = 0,
      lastLamp = 0,
      lastFacing = -1,
      lastBase = -1,
      mx = 0,
      my = 0,
      lastView = 0,
      lastPoint = -1,
      lastRest = [];
    const many = io(0, shapes?.length);
    for (let n = 0; n < many; n++) {
      const s = shapes?.[n],
        p = plan?.[n];
      let d = p && p.from >= 0 ? p.from - e : 0;
      const op = io(0, p && (p.from < 0 ? 0 : 1 + (d >= 0 ? d * 2 : -d * 2 - 1) * 2 + (p.rest ? 1 : 0)));
      let old = null,
        look;
      if (op) {
        const z = (op - 1) >> 1;
        e += z & 1 ? -(z + 1) / 2 : z / 2;
        old = past[e++];
        if (!old) throw Error('Bad shapes');
        look = old.look;
      } else look = io(1, s?.look);
      const l = this.looks[look];
      if (!l) throw Error('Bad shapes');
      const [a, b] = sizes(l);
      // Colors that the lamps explain are worked out here. The rest is kept, or changed by a number each.
      const lit = lamps.length && l[0] && l[0] < 5 ? new Array(l[13] ? corners(l) : 1).fill(null) : NONE,
        worked = [];
      for (let c = 0; c < lit.length; c++) {
        const was = old?.lit[c],
          w = p?.lit[c],
          code = io(9, w?.k);
        if (!(was ? code !== 1 : code)) continue;
        const v = code ? lastLamp + io(10, w && w.v - lastLamp) : (glow.get(was.v) ?? 0),
          f = code === 3 || !was ? lastFacing + 1 + io(11, w && w.f - lastFacing - 1) : was.f,
          b = code === 3 || !was ? lastBase + io(12, w && w.b - lastBase) : was.b;
        if (!lamps[v] || !this.points[f] || !this.points[b]) throw Error('Bad shapes');
        lastLamp = v;
        lastFacing = f;
        lastBase = b;
        lit[c] = { v, f, b };
        light(lamps[v].v, this.points[f], this.points[b]).forEach(
          (x, i) => (worked[c * 3 + i] = x + io(13, s && s.rest[c * 3 + i] - x)),
        );
      }
      const change = !old || (op - 1) & 1,
        rest = [];
      for (let i = 0; i < a; i++) {
        const g = old ? old.rest[i] : (lastRest[i] ?? 0);
        rest.push(worked[i] ?? (change ? g + io(4, s && s.rest[i] - g) : g));
      }
      if (a) lastRest = rest;
      const xy = new Array(b),
        pts = new Array(b / 2).fill(-1),
        vws = new Array(b / 2).fill(0);
      for (let i = 0; i < b; i += 2) {
        const c = i / 2,
          was = old && old.pts[c] >= 0;
        let g,
          k = 6;
        if (views.length && solid3d(l) && (!i || l[0] > 1)) {
          const code = io(2, p?.codes[c].k);
          let v = -1,
            q = -1;
          if (was && !code) {
            q = old.pts[c];
            v = map.get(old.vws[c]) ?? 0;
          } else if (code > 1) {
            v = lastView + io(3, p && p.codes[c].v - lastView);
            q = was && code === 2 ? old.pts[c] : lastPoint + 1 + io(5, p && p.codes[c].q - lastPoint - 1);
          }
          if (q >= 0) {
            if (!views[v] || !this.points[q]) throw Error('Bad shapes');
            lastView = v;
            lastPoint = q;
            pts[c] = q;
            vws[c] = v;
            const o = (views[v].seen ??= new Map());
            g = o.get(q);
            if (!g) o.set(q, (g = this.view.at(views[v].v, this.points[q])));
          }
        }
        let to = null,
          id;
        if (!g) {
          if (old) {
            if (i && same(l)) g = [old.xy[i], old.xy[i + 1]];
            else {
              id = old.xy[i] * 65536 + old.xy[i + 1];
              to = seen.get(id);
              g = to ?? [old.xy[i] + mx, old.xy[i + 1] + my];
            }
          } else {
            g = i ? [xy[i - 2], xy[i - 1]] : [0, 0];
            k = 8;
          }
        }
        xy[i] = g[0] + io(k, s && s.xy[i] - g[0]);
        xy[i + 1] = g[1] + io(k === 8 ? 8 : 7, s && s.xy[i + 1] - g[1]);
        if (id !== undefined && !to) {
          seen.set(id, [xy[i], xy[i + 1]]);
          mx = xy[i] - old.xy[i];
          my = xy[i + 1] - old.xy[i + 1];
        }
      }
      list.push({ look, l, rest, xy, pts, vws, lit });
      if (old) old.used = true;
    }
    const kept = [];
    for (const s of past)
      if (!s.used && kept.length < KEPT && s.pts.some(q => q >= 0)) {
        s.vws = s.vws.map(v => map.get(v) ?? 0);
        for (const q of s.lit) if (q) q.v = glow.get(q.v) ?? 0;
        kept.push(s);
      }
    this.past = list.length ? [...list, ...kept] : past;
    if (list.length) {
      this.views = views;
      this.lamps = lamps;
    }
    return list;
  }
  /**
   * Server side. shapes: [{ l: look numbers, rest, xy, near, lit }]. near lists, for each corner, the 3D points that landed there, likeliest first:
   * [[view, point], ...].
   * lit lists, for each color, the lamp results that match it, likeliest first: [[lamps, facing, base], ...].
   * Returns the list to draw and writes it to o.
   */
  write(o, shapes) {
    const reset = this.looks.length > 8000 || this.points.length > 60000,
      looks = [],
      points = [];
    if (reset) this.#clear();
    for (const s of shapes) {
      const k = s.l.join();
      s.look = this.lookAt.get(k);
      if (s.look === undefined) {
        this.lookAt.set(k, (s.look = this.looks.length));
        const q = new Array(LOOK).fill(0);
        s.l.forEach((v, i) => (q[i] = v));
        this.looks.push(q);
        looks.push(q);
      }
    }
    const id = p => {
      const k = p.join();
      let i = this.pointAt.get(k);
      if (i === undefined) {
        this.pointAt.set(k, (i = this.points.length));
        this.points.push(p);
        points.push(p);
      }
      return i;
    };
    // Match each shape with an old one: the same 3D points first, then the same colors, then just the same look.
    const { past } = this,
      by = [new Map(), new Map(), new Map(), new Map()],
      used = new Uint8Array(past.length),
      solid = s => s.pts.length && s.pts.every(q => q >= 0);
    const keys = (s, p) => [p && s.look + '/' + p + '/' + s.rest, p && s.look + '/' + p, s.look + ':' + s.rest, s.look];
    past.forEach((s, i) => {
      s.used = false;
      keys(s, solid(s) && s.pts.join()).forEach((k, n) => {
        if (k === false || k === '') return;
        const a = by[n].get(k);
        if (a) a.push(i);
        else by[n].set(k, [i]);
      });
    });
    const close = (a, e) => {
      let b = -1,
        d = 1e9;
      if (a) {
        let lo = 0,
          hi = a.length;
        while (lo < hi) {
          const m = (lo + hi) >> 1;
          if (a[m] < e) lo = m + 1;
          else hi = m;
        }
        for (let i = lo; i < a.length; i++)
          if (!used[a[i]]) {
            b = a[i];
            d = b - e;
            break;
          }
        for (let i = lo - 1; i >= 0 && e - a[i] < d; i--)
          if (!used[a[i]]) {
            b = a[i];
            break;
          }
      }
      return b;
    };
    const views = new Followed(this.views),
      lamps = new Followed(this.lamps);
    const met = shapes.map(s => {
      const near = Array.from({ length: s.xy.length / 2 }, (_, c) => s.near?.[c] ?? []),
        known = near.map(a => a.map(([, p]) => this.pointAt.get(p.join()) ?? -1)),
        p = near.length > 0 && known.every(a => a.length) && known.map(a => a[0]).join();
      return { near, known, keys: keys(s, p), from: -1 };
    });
    // Sure matches come first, so that a guess never takes an old shape that belongs to another.
    for (const levels of [
      [0, 1],
      [2, 3],
    ]) {
      let e = 0;
      for (const m of met) {
        for (const i of levels) if (m.from < 0 && m.keys[i] !== false) m.from = close(by[i].get(m.keys[i]), e);
        if (m.from < 0) continue;
        used[m.from] = 1;
        e = m.from + 1;
      }
    }
    const plan = shapes.map((s, i) => {
      const { near, known, from } = met[i],
        n = near.length,
        old = past[from];
      // Stay with the old shape's points if one view puts all of them here. If not, take the likeliest.
      const stay =
        old &&
        n &&
        near[0]
          .map(([v]) => v)
          .find(v => near.every((a, c) => !a.length || a.some(([w], i) => w === v && known[c][i] === old.pts[c])));
      const pick = near.map((a, c) => {
        if (!a.length) return null;
        const [v, p] = (stay && a.find(([w], i) => w === stay && known[c][i] === old.pts[c])) || (old && a.find((_, i) => known[c][i] === old.pts[c])) || a[0],
          q = id(p);
        return { v: views.id(v, old && old.pts[c] === q ? old.vws[c] : -1), q };
      });
      const lit = (s.lit ?? []).map((a, c) => {
        if (!a?.length) return null;
        const o = old?.lit[c],
          i = o ? a.findIndex(([, f, b]) => this.pointAt.get(f.join()) === o.f && this.pointAt.get(b.join()) === o.b) : -1,
          [v, f, b] = a[max(0, i)];
        return { v: lamps.id(v, i >= 0 ? o.v : -1), f: id(f), b: id(b) };
      });
      return { from, rest: old && s.rest.some((v, i) => v !== old.rest[i] && !lit[(i / 3) | 0]), pick, lit };
    });
    const map = views.settle(),
      glow = lamps.settle();
    for (const [n, p] of plan.entries()) {
      const old = past[p.from];
      p.codes = p.pick.map((k, c) => {
        const q = old ? old.pts[c] : -1;
        // A corner that nothing explains this time, but whose old point still lands close by, keeps that point.
        if (!k && q >= 0 && views.list.length) {
          const v = map.get(old.vws[c]) ?? 0,
            g = this.view.at(views.list[v].v, this.points[q]),
            s = shapes[n].xy;
          if (abs(g[0] - s[c * 2]) < 3 && abs(g[1] - s[c * 2 + 1]) < 3) return { k: 0 };
        }
        return !k ? { k: q >= 0 ? 1 : 0 } : q === k.q ? { k: (map.get(old.vws[c]) ?? 0) === k.v ? 0 : 2, ...k } : { k: 3, ...k };
      });
    }
    // Which parts of the list hold colors depends on the look, so this comes after matching.
    plan.forEach((p, n) => {
      const old = past[p.from],
        l = this.looks[shapes[n].look];
      if (!lamps.list.length || !l[0] || l[0] > 4) return (p.lit = []);
      p.lit = Array.from({ length: l[13] ? corners(l) : 1 }, (_, c) => {
        const k = p.lit[c],
          was = old?.lit[c];
        if (!k) return { k: was ? 1 : 0 };
        return { k: was && was.f === k.f && was.b === k.b ? ((glow.get(was.v) ?? 0) === k.v ? 0 : 2) : 3, ...k };
      });
    });
    o.b.push(reset ? 1 : 0);
    this.#table(
      looks,
      LOOK,
      v => o.v(v),
      v => o.u(v),
    );
    this.#table(
      points,
      3,
      v => o.v(v),
      v => o.u(v),
    );
    this.#moves(o, views.list, this.views, this.view.size);
    this.#moves(o, lamps.list, this.lamps, LAMP);
    const S = Array.from({ length: STREAMS }, () => []),
      list = this.#run((k, v) => (S[k].push(v), v), shapes, plan, views.list, lamps.list);
    for (const s of S) o.u(s.length);
    // Most numbers are 0, so a 0 is followed by how many there are in a row. In the first list 1, the next old shape, is the common one.
    S.forEach((s, k) => {
      for (let i = 0; i < s.length;) {
        const v = !k && s[i] < 2 ? 1 - s[i] : s[i];
        let n = 1;
        if (v === 0) while (i + n < s.length && s[i + n] === s[i]) n++;
        if (plain(k)) o.u(v);
        else o.v(v);
        if (v === 0) o.u(n - 1);
        i += n;
      }
    });
    return list;
  }
  // Views and lamps are guessed to stay as they were, or to keep moving the way they did. Whichever is shorter this frame is used.
  #moves(o, now, old, n) {
    o.u(now.length);
    if (!now.length) return;
    for (const v of now) o.u(v.ref);
    const tries = [0, 1].map(on => {
      const t = new Out();
      for (let f = 0; f < n; f++) for (const v of now) t.v(v.v[f] - guess(old[v.ref], f, on));
      return t.b;
    });
    const on = tries[1].length < tries[0].length ? 1 : 0;
    o.b.push(on);
    for (const v of tries[on]) o.b.push(v);
    for (const v of now) v.step = v.v.map((x, f) => x - guess(old[v.ref], f, 0));
  }
  #readMoves(r, old, n, many) {
    const now = Array.from({ length: many }, () => ({ v: new Array(n).fill(0), ref: 0 }));
    if (!many) return now;
    for (const v of now) v.ref = r.u();
    const on = r.b[r.i++];
    for (let f = 0; f < n; f++) for (const v of now) v.v[f] = r.v() + guess(old[v.ref], f, on);
    for (const v of now) v.step = v.v.map((x, f) => x - guess(old[v.ref], f, 0));
    return now;
  }
  #table(rows, n, v, u) {
    u(rows.length);
    for (let f = 0; f < n; f++) rows.forEach((l, i) => v(l[f] - (rows[i - 1]?.[f] ?? 0)));
  }
  /** Client side. */
  read(r) {
    const count = (most = r.b.length) => {
      const n = r.u();
      if (n > most) throw Error('Bad shapes');
      return n;
    };
    const table = n => {
      const t = Array.from({ length: count() }, () => new Array(n).fill(0));
      for (let f = 0; f < n; f++) for (let i = 0; i < t.length; i++) t[i][f] = r.v() + (t[i - 1]?.[f] ?? 0);
      return t;
    };
    if (r.b[r.i++]) this.#clear();
    for (const l of table(LOOK)) {
      if (l[0] < 0 || l[0] > 11) throw Error('Bad shapes');
      this.looks.push(l);
    }
    for (const p of table(3)) this.points.push(p);
    const views = this.#readMoves(r, this.views, this.view.size, count()),
      lamps = this.#readMoves(r, this.lamps, LAMP, count());
    const many = Array.from({ length: STREAMS }, () => count(500000)),
      S = many.map((n, k) => {
        const s = [];
        while (s.length < n) {
          let v = plain(k) ? r.u() : r.v(),
            m = v ? 1 : r.u() + 1;
          if (!k && v < 2) v = 1 - v;
          if (s.length + m > n) throw Error('Bad shapes');
          while (m--) s.push(v);
        }
        return s;
      }),
      at = new Array(STREAMS).fill(0);
    return this.#run(
      k => {
        if (at[k] >= S[k].length) throw Error('Bad shapes');
        return S[k][at[k]++];
      },
      null,
      null,
      views,
      lamps,
    );
  }
}

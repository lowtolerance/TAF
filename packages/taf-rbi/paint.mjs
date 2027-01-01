// Painted surfaces: pictures that stay on the client and are changed by copying, filling and new pixels.
// This suits screens that a program draws into directly, such as VGA memory. Nothing here knows which machine it came from.

/** Client side. Copies read the surfaces as they were before this edit. */
export function paint(surfaces, { at, copies, boxes, spans, colors }) {
  const s = surfaces[at],
    from = new Map(copies.map(c => [c[0], surfaces[c[0]].b.slice()]));
  for (const [n, x, y, w, h, sx, sy] of copies)
    for (let j = 0; j < h; j++) {
      const o = (sy + j) * surfaces[n].w + sx;
      s.b.set(from.get(n).subarray(o, o + w), (y + j) * s.w + x);
    }
  for (const [x, y, w, h, c] of boxes) for (let j = 0; j < h; j++) s.b.fill(c, (y + j) * s.w + x, (y + j) * s.w + x + w);
  let i = 0;
  for (const [o, n] of spans) {
    s.b.set(colors.subarray(i, i + n), o);
    i += n;
  }
}

// Numbers of one kind sit together, because they compress better that way. Copies and boxes count from the one before.
export function writePaint(o, { at, copies, boxes, spans, colors }) {
  o.u(at);
  for (const [list, n] of [
    [copies, 7],
    [boxes, 5],
  ]) {
    o.u(list.length);
    for (let f = 0; f < n; f++)
      list.forEach((c, i) =>
        o.v(
          f === 1 && n === 7
            ? c[1] - (list[i - 1]?.[1] ?? 0)
            : n === 7 && f > 4
              ? c[f] - c[f - 4]
              : c[f] - (list[i - 1]?.[f] ?? 0),
        ),
      );
  }
  let end = 0;
  o.u(spans.length);
  for (const [p] of spans.map(([p, n]) => {
    const skip = p - end;
    end = p + n;
    return [skip];
  }))
    o.u(p);
  for (const [, n] of spans) o.u(n);
  const wide = colors.some(c => c > 255);
  o.b.push(wide ? 1 : 0);
  for (const c of colors) o.b.push(c & 255);
  if (wide) for (const c of colors) o.b.push(c >> 8);
}
export function readPaint(r, surfaces) {
  const at = r.u(),
    s = surfaces[at],
    bad = () => {
      throw Error('Bad painting');
    };
  if (!s) bad();
  const table = n => {
    const many = r.u();
    if (many > r.b.length) bad();
    const list = Array.from({ length: many }, () => new Array(n).fill(0));
    for (let f = 0; f < n; f++)
      for (let i = 0; i < many; i++) list[i][f] = r.v() + (n === 7 && f > 4 ? list[i][f - 4] : (list[i - 1]?.[f] ?? 0));
    return list;
  };
  const inside = (t, x, y, w, h) => t && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= t.w && y + h <= t.h;
  const copies = table(7),
    boxes = table(5);
  for (const [n, x, y, w, h, sx, sy] of copies) if (!inside(s, x, y, w, h) || !inside(surfaces[n], sx, sy, w, h)) bad();
  for (const [x, y, w, h] of boxes) if (!inside(s, x, y, w, h)) bad();
  const many = r.u();
  if (many > r.b.length) bad();
  const skips = Array.from({ length: many }, () => r.u());
  let end = 0,
    total = 0;
  const spans = skips.map(k => {
    const n = r.u(),
      p = end + k;
    end = p + n;
    total += n;
    return [p, n];
  });
  const wide = r.b[r.i++];
  if (end > s.b.length || r.i + total * (wide ? 2 : 1) > r.b.length) bad();
  const colors = Uint16Array.from(r.b.subarray(r.i, (r.i += total)));
  if (wide) for (let i = 0; i < total; i++) colors[i] |= r.b[r.i++] << 8;
  return { k: 'paint', at, copies, boxes, spans, colors };
}

const B = 8; // Movement is looked for in squares this big
/** Server side. The edit that turns surface `at` into `want`, or null when it already matches. Lines y0 to y1 only. */
export function repaint(surfaces, at, want, y0 = 0, y1 = surfaces[at].h) {
  // Prefer a movement the neighbor used, so that squares join into larger copies.
  const s = surfaces[at],
    { w } = s,
    now = s.b.slice();
  let changed = 0;
  for (let o = y0 * w; o < y1 * w; o++) if (now[o] !== want[o]) changed++;
  if (!changed) return null;
  const copies = [],
    boxes = [];
  if (changed > 200) {
    const squares = [];
    for (let y = y0; y + B <= y1; y += B)
      for (let x = 0; x + B <= w; x += B) {
        let n = 0,
          flat = true;
        for (let j = 0; j < B; j++)
          for (let o = (y + j) * w + x, i = 0; i < B; i++, o++) {
            if (now[o] !== want[o]) n++;
            if (want[o] !== want[y * w + x]) flat = false;
          }
        if (n > 6) squares.push({ x, y, n, flat });
      }
    const votes = find(
      surfaces,
      want,
      w,
      squares.filter(q => !q.flat),
    );
    const moves = [...votes]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k]) => k.split(',').map(Number));
    surfaces.forEach((t, n) => n !== at && t.w === w && moves.push([n, 0, 0]));
    const best = new Map(),
      fills = new Map();
    for (const q of squares) {
      if (q.flat) {
        fills.set(`${q.x},${q.y}`, want[q.y * w + q.x]);
        continue;
      }
      let least = q.n - 5,
        pick = null;
      for (const m of q.near ? [...moves, ...q.near] : moves) {
        const t = surfaces[m[0]],
          sx = q.x + m[1],
          sy = q.y + m[2];
        // Part of a square may come from outside the picture. That part is simply painted afterwards.
        const l = Math.max(0, -sx),
          r = Math.min(B, t.w - sx),
          top = Math.max(0, -sy),
          end = Math.min(B, t.h - sy);
        if (l >= r || top >= end) continue;
        let n = B * B - (r - l) * (end - top);
        for (let j = top; j < end && n < least; j++)
          for (let i = l; i < r; i++) if (t.b[(sy + j) * t.w + sx + i] !== want[(q.y + j) * w + q.x + i]) n++;
        if (n < least) {
          least = n;
          pick = m;
          if (!n) break;
        }
      }
      if (pick) best.set(`${q.x},${q.y}`, pick.join());
    }
    for (const [x, y, W, H, v] of merge(best)) {
      const [n, dx, dy] = v.split(',').map(Number),
        t = surfaces[n],
        l = Math.max(x, -dx),
        top = Math.max(y, -dy);
      copies.push([n, l, top, Math.min(x + W, t.w - dx) - l, Math.min(y + H, t.h - dy) - top, l + dx, top + dy]);
    }
    for (const [x, y, W, H, c] of merge(fills)) boxes.push([x, y, W, H, c]);
    if (copies.length || boxes.length) {
      const t = surfaces.map((q, n) => (n === at ? { ...q, b: now } : q)),
        old = s.b;
      for (const c of copies)
        for (let j = 0; j < c[4]; j++)
          for (let i = 0; i < c[3]; i++)
            now[(c[2] + j) * w + c[1] + i] = (c[0] === at ? old : t[c[0]].b)[(c[6] + j) * t[c[0]].w + c[5] + i];
      for (const [x, y, W, H, c] of boxes) for (let j = 0; j < H; j++) now.fill(c, (y + j) * w + x, (y + j) * w + x + W);
    }
  }
  const spans = [];
  for (let o = y0 * w; o < y1 * w; o++) {
    if (now[o] === want[o]) continue;
    const p = spans.at(-1);
    if (p && o - (p[0] + p[1]) < 8) p[1] = o - p[0] + 1;
    else spans.push([o, 1]);
  }
  const colors = new Uint16Array(spans.reduce((n, p) => n + p[1], 0));
  let i = 0;
  for (const [o, n] of spans) {
    colors.set(want.subarray(o, o + n), i);
    i += n;
  }
  return { k: 'paint', at, copies, boxes, spans, colors };
}
// Where on any surface does each square already exist? Uses a rolling hash of every position.
// Returns how popular each movement is, and gives every square a few places of its own.
const MANY = 16777619,
  DOWN = 1500450271;
const power = (v, n) => {
  let p = 1;
  while (n--) p = Math.imul(p, v);
  return p;
};
function find(surfaces, want, w, squares) {
  const votes = new Map(),
    places = new Map();
  if (squares.length < 3) return votes;
  for (const q of squares) {
    let h = 0;
    for (let j = 0; j < B; j++) {
      let r = 0;
      for (let i = 0, o = (q.y + j) * w + q.x; i < B; i++) r = (Math.imul(r, MANY) + want[o + i] + 1) | 0;
      h = (Math.imul(h, DOWN) + r) | 0;
    }
    q.near = [];
    places.has(h) ? places.get(h).push(q) : places.set(h, [q]);
  }
  // A small filter keeps most positions away from the slower lookup.
  const maybe = new Uint8Array(65536);
  for (const h of places.keys()) maybe[h & 65535] = 1;
  const right = power(MANY, B),
    below = power(DOWN, B);
  surfaces.forEach((t, n) => {
    const W = t.w,
      { b } = t,
      row = new Int32Array(W * t.h),
      col = new Int32Array(W);
    for (let y = 0; y < t.h; y++) {
      const o = y * W;
      let h = 0;
      for (let x = 0; x < W; x++) {
        h = (Math.imul(h, MANY) + b[o + x] + 1) | 0;
        if (x >= B) h = (h - Math.imul(right, b[o + x - B] + 1)) | 0;
        if (x < B - 1) continue;
        const c = x - B + 1;
        row[o + c] = h;
        let v = (Math.imul(col[c], DOWN) + h) | 0;
        if (y >= B) v = (v - Math.imul(below, row[o + c - B * W])) | 0;
        col[c] = v;
        if (y < B - 1 || !maybe[v & 65535]) continue;
        const list = places.get(v);
        if (list)
          for (const q of list) {
            const move = [n, c - q.x, y - B + 1 - q.y];
            if (q.near.length < 4) q.near.push(move);
            if (list.length < 8) votes.set(move.join(), (votes.get(move.join()) ?? 0) + 1);
          }
      }
    }
  });
  return votes;
}
// Join neighboring squares that need the same thing.
function merge(m) {
  const out = [];
  for (const [k, v] of m) {
    if (!m.has(k)) continue;
    const [x, y] = k.split(',').map(Number),
      has = (i, j) => m.get(`${x + i * B},${y + j * B}`) === v;
    let w = 1,
      h = 1;
    while (has(w, 0)) w++;
    const row = j => {
      for (let i = 0; i < w; i++) if (!has(i, j)) return false;
      return true;
    };
    while (row(h)) h++;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) m.delete(`${x + i * B},${y + j * B}`);
    out.push([x, y, w * B, h * B, v]);
  }
  return out;
}

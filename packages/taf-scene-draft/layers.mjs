// The layered half of the engine: see-through layers in any order, sprites of any size, per-line tables, turning and blending.
// Every function draws lines y0 to y1. Tables hold one number a line, so scroll, windows and colors can change on every line.
const inside = (T, m, l, i) => {
  const a = T[m - 1],
    b = T[m],
    c = T[m + 1],
    d = T[m + 2];
  return (i >= a[l] && i < b[l]) || (i >= c[l] && i < d[l]);
};

// With target 2, the pixel being covered moves to the second picture first, so the two can be blended later.
const cover = (E, o) => {
  E.under[o] = E.g.b[o];
  E.underTags[o] = E.tags[o];
};

/** A tile map as a see-through layer. pri: 0 every tile, 1 only plain tiles, 2 only front tiles. mask, xs and ys name tables, 0 for none. */
export function plane(E, out, tags, bank, pal, per, y0, y1, x, y, first, cols, rows, pri, tag, mask, mosaic, xs, ys) {
  const {
      w,
      tiles,
      cells,
      attrs,
      bank: slots,
      palette,
      colors,
      tables: T,
      setup: {
        page: [pw, ph],
      },
    } = E,
    W = pw * 8 * cols,
    H = ph * 8 * rows;
  for (let l = y0; l < y1; l++) {
    const o = l * w,
      line = mosaic > 1 ? l - (l % mosaic) : l;
    let ty = (y + line - y0 + (ys ? T[ys - 1][l] : 0)) % H;
    if (ty < 0) ty += H;
    let left = (x + (xs ? T[xs - 1][l] : 0)) % W;
    if (left < 0) left += W;
    const row = ty >> 3,
      base = (first + ((row / ph) | 0) * cols) * ph * pw + (row % ph) * pw,
      fy = ty & 7;
    for (let i = 0; i < w;) {
      const tx = (left + i) % W,
        col = tx >> 3,
        c = base + ((col / pw) | 0) * ph * pw + (col % pw),
        look = attrs[c];
      const n = Math.min(8 - (tx & 7), w - i);
      if (!pri || (look & 64 ? 2 : 1) === pri) {
        const at = slots[bank + cells[c]] * 64 + (look & 32 ? 7 - fy : fy) * 8,
          p = pal + (look & 15) * per;
        for (let f = 0; f < n; f++) {
          const u = mosaic > 1 ? -1 : (tx & 7) + f,
            v = u < 0 ? 0 : tiles[at + (look & 16 ? 7 - u : u)];
          if (v && (!mask || inside(T, mask, l, i + f))) {
            if (E.cover) cover(E, o + i + f);
            out[o + i + f] = colors[palette[(p + v) % palette.length]];
            tags[o + i + f] = tag;
          }
        }
      }
      i += n;
    }
    if (mosaic > 1)
      for (let i = 0; i < w; i++) {
        const tx = (left + i - (i % mosaic)) % W,
          col = tx >> 3,
          c = base + ((col / pw) | 0) * ph * pw + (col % pw),
          look = attrs[c];
        if (pri && (look & 64 ? 2 : 1) !== pri) continue;
        const v = tiles[slots[bank + cells[c]] * 64 + (look & 32 ? 7 - fy : fy) * 8 + (look & 16 ? 7 - (tx & 7) : tx & 7)];
        if (v && (!mask || inside(T, mask, l, i))) {
          if (E.cover) cover(E, o + i);
          out[o + i] = colors[palette[(pal + (look & 15) * per + v) % palette.length]];
          tags[o + i] = tag;
        }
      }
  }
}

/**
 * A tile map whose columns scroll on their own. Tables across and down hold one number for each eight-pixel column, counted from the
 * left edge of the first tile. 0 leaves the column alone. Otherwise it is one more than the scroll to use instead of the layer's own.
 */
export function columns(E, out, tags, bank, pal, per, y0, y1, x, y, first, cols, rows, pri, tag, mask, mosaic, across, down) {
  const {
      w,
      tiles,
      cells,
      attrs,
      bank: slots,
      palette,
      colors,
      tables: T,
      setup: {
        page: [pw, ph],
      },
    } = E,
    W = pw * 8 * cols,
    H = ph * 8 * rows,
    wrap = (v, n) => ((v % n) + n) % n;
  for (let l = y0; l < y1; l++) {
    const line = mosaic > 1 ? l - (l % mosaic) : l;
    for (let i = 0; i < w; i++) {
      const s = (mosaic > 1 ? i - (i % mosaic) : i) + wrap(x, 8),
        k = s >> 3,
        a = across ? T[across - 1][k] : 0,
        d = down ? T[down - 1][k] : 0,
        tx = wrap(a ? a - 1 + s : x - wrap(x, 8) + s, W),
        ty = wrap(d ? d - 1 + line : y + line - y0, H),
        col = tx >> 3,
        row = ty >> 3,
        c = (first + ((row / ph) | 0) * cols + ((col / pw) | 0)) * ph * pw + (row % ph) * pw + (col % pw),
        look = attrs[c];
      if (pri && (look & 64 ? 2 : 1) !== pri) continue;
      const v = tiles[slots[bank + cells[c]] * 64 + (look & 32 ? 7 - (ty & 7) : ty & 7) * 8 + (look & 16 ? 7 - (tx & 7) : tx & 7)],
        o = l * w + i;
      if (!v || (mask && !inside(T, mask, l, i))) continue;
      if (E.cover) cover(E, o);
      out[o] = colors[palette[(pal + (look & 15) * per + v) % palette.length]];
      tags[o] = tag;
    }
  }
}

// Work out which sprite wins at each pixel, once, then let each pass pick its own priority.
// limit counts sprites on a line. strips counts tiles, from the last sprite back when it is negative.
export function winners(E, bank, pal, y0, y1, limit, strips) {
  const {
      w,
      tiles,
      bank: slots,
      sprites,
      setup: { rows16, depth, rank },
    } = E,
    per = 1 << depth,
    won = new Uint32Array(w * (y1 - y0));
  if (rank) return ranked(E, bank, pal, y0, y1, won);
  const heights = sprites.map(s => (s[4] >> 4) * 8),
    found = [];
  for (let l = y0; l < y1; l++) {
    found.length = 0;
    for (let i = 0; i < sprites.length; i++) {
      const r = l - sprites[i][1];
      if (r >= 0 && r < heights[i]) {
        if (found.length === limit) break;
        found.push(i);
      }
    }
    let left = Math.abs(strips);
    const back = strips < 0;
    for (let k = 0; k < found.length && left > 0; k++) {
      const s = sprites[found[back ? found.length - 1 - k : k]],
        [x, y, tile, look, size] = s,
        cw = size & 15,
        ch = size >> 4;
      let r = l - y;
      if (look & 32) r = ch * 8 - 1 - r;
      for (let c = 0; c < cw; c++) {
        const sx = x + c * 8;
        if (back && (sx <= -8 || sx >= w)) continue;
        if (left-- <= 0) break;
        const u = look & 16 ? cw - 1 - c : c,
          t = rows16 ? (tile & ~255) | ((tile + ((r >> 3) << 4)) & 0xf0) | ((tile + u) & 15) : tile + u * ch + (r >> 3),
          at = slots[bank + t] * 64 + (r & 7) * 8;
        for (let f = 0; f < 8; f++) {
          const i = sx + f,
            v = tiles[at + (look & 16 ? 7 - f : f)];
          if (!v || i < 0 || i >= w) continue;
          const o = (l - y0) * w + i;
          if (back || !won[o]) won[o] = (pal + (look & 15) * per + v) | ((look >> 6) << 12);
        }
      }
    }
  }
  return won;
}
// The other common rule: a lower priority number always wins, then the earlier sprite. These sprites can also be turned.
// A see-through pixel of a more important sprite still lifts the pixel below it, as the hardware does.
function ranked(E, bank, pal, y0, y1, won) {
  const { w, tiles, bank: slots, sprites, matrices, setup } = E,
    per = 1 << setup.depth;
  for (const [x, y, tile, look, size, how] of sprites) {
    const cw = size & 15,
      ch = (size >> 4) & 15,
      row = size >> 8 || cw,
      W = cw * 8,
      H = ch * 8,
      big = how & 1 ? 2 : 1,
      m = how >> 1 ? matrices[(how >> 1) - 1] : null,
      rank = (look >> 6) & 3,
      top = (rank << 12) | ((look >> 8) << 14) | 65536,
      base = pal + (look & 15) * per;
    for (let l = Math.max(y0, y); l < Math.min(y1, y + H * big); l++)
      for (let i = Math.max(0, x); i < Math.min(w, x + W * big); i++) {
        let u = i - x,
          v = l - y;
        if (m) {
          const p = u - (W * big) / 2,
            q = v - (H * big) / 2;
          u = (m[0] * p + m[1] * q + W * 128) >> 8;
          v = (m[2] * p + m[3] * q + H * 128) >> 8;
          if (u < 0 || v < 0 || u >= W || v >= H) continue;
        } else {
          if (look & 16) u = W - 1 - u;
          if (look & 32) v = H - 1 - v;
        }
        const o = (l - y0) * w + i,
          had = won[o];
        if (had && ((had >> 12) & 3) <= rank) continue;
        const c = tiles[slots[bank + tile + (u >> 3) + (v >> 3) * row] * 64 + (v & 7) * 8 + (u & 7)];
        if (c) won[o] = top | (base + c);
        else if (had) won[o] = top | (had & 4095);
      }
  }
  return won;
}

/** One pass over the sprites. Colors from tint up get the tag, lower ones get tag + 2, and sprites marked as glass get tag + 3. */
export function objects(E, out, tags, won, y0, y1, pri, tag, mask) {
  const {
    w,
    palette,
    colors,
    tables: T,
    setup: { tint = 0 },
  } = E;
  for (let l = y0; l < y1; l++)
    for (let i = 0; i < w; i++) {
      const v = won[(l - y0) * w + i];
      if (!v || ((v >> 12) & 3) !== pri || (mask && !inside(T, mask, l, i))) continue;
      if (E.cover) cover(E, l * w + i);
      out[l * w + i] = colors[palette[v & 4095]];
      tags[l * w + i] = v & 16384 ? tag + 3 : (v & 4095) >= tint ? tag : tag + 2;
    }
}

/** A turned, scaled or slanted map. x, y, dx and dy count in 1/256 pixel. ex and ey are the step a line, kept to a quarter pixel. warp names four tables that replace x, y, dx and dy on each line. size is the width of the square map. */
export function turn(E, out, tags, bank, y0, y1, x, y, dx, dy, ex, ey, first, tag, edge, mask, warp, mosaic, size) {
  const {
    w,
    tiles,
    cells,
    bank: slots,
    palette,
    colors,
    tables: T,
    setup: {
      page: [pw, ph],
    },
  } = E;
  for (let l = y0; l < y1; l++) {
    const q = l - (mosaic > 1 ? l % mosaic : 0) + 1;
    let X = x + ((ex * q) & ~63),
      Y = y + ((ey * q) & ~63),
      a = dx,
      c = dy;
    if (warp) [X, Y, a, c] = [T[warp - 1][l], T[warp][l], T[warp + 1][l], T[warp + 2][l]];
    for (let i = 0; i < w; i++) {
      const m = mosaic > 1 ? i - (i % mosaic) : i;
      let u = (X + a * m) >> 8,
        v = (Y + c * m) >> 8;
      const off = u < 0 || v < 0 || u >= size || v >= size;
      if (off && edge === 1) continue;
      u &= size - 1;
      v &= size - 1;
      const cx = u >> 3,
        cy = v >> 3,
        t = off && edge === 2 ? 0 : cells[(first + ((cy / ph) | 0) * 4 + ((cx / pw) | 0)) * ph * pw + (cy % ph) * pw + (cx % pw)];
      const p = tiles[slots[bank + t] * 64 + (v & 7) * 8 + (u & 7)];
      if (p && (!mask || inside(T, mask, l, i))) {
        if (E.cover) cover(E, l * w + i);
        out[l * w + i] = colors[palette[p]];
        tags[l * w + i] = tag;
      }
    }
  }
}

/** Add or subtract the second picture, or one color, in five bits a channel. how: 1 subtract, 2 halve, 4 use the second picture. A fixed color of -t reads table t. */
export function mix(E, y0, y1, how, wanted, fixed, mask) {
  const {
    w,
    g: { b },
    tags,
    under,
    underTags,
    tables: T,
  } = E;
  for (let l = y0; l < y1; l++) {
    const one = fixed < 0 ? T[-fixed - 1][l] : fixed;
    for (let i = 0, o = l * w; i < w; i++, o++) {
      if (!((wanted >> tags[o]) & 1) || (mask && !inside(T, mask, l, i))) continue;
      const second = how & 4 && underTags[o] !== 255,
        a = b[o],
        c = second ? under[o] : one,
        half = how & 2 && (second || !(how & 4)) ? 1 : 0;
      let out = 0;
      for (let s = 0; s < 15; s += 5) {
        const p = (a >> s) & 31,
          q = (c >> s) & 31,
          v = (how & 1 ? p - q : p + q) >> half;
        out |= (v < 0 ? 0 : v > 31 ? 31 : v) << s;
      }
      b[o] = out;
    }
  }
}
export function shut(E, y0, y1, mask) {
  const {
    w,
    g: { b },
    tables: T,
  } = E;
  for (let l = y0; l < y1; l++) for (let i = 0; i < w; i++) if (!mask || inside(T, mask, l, i)) b[l * w + i] = 0;
}
/** Turn 15-bit colors into the picture, at one of 16 brightness levels. */
export function light(E, y0, y1, level) {
  const {
      w,
      g: { b },
    } = E,
    up = v => ((((v << 3) | (v >> 2)) * level) / 15) | 0;
  for (let o = y0 * w; o < y1 * w; o++) {
    const c = b[o];
    b[o] = (up(c & 31) << 16) | (up((c >> 5) & 31) << 8) | up((c >> 10) & 31);
  }
}

/** Blend the picture with what it covered: a sixteenths of one plus b sixteenths of the other, up to full brightness. first and second say which tags take part. */
export function blend(E, y0, y1, first, second, a, b, mask) {
  const { w, g, tags, under, underTags, tables: T } = E;
  for (let l = y0; l < y1; l++) {
    const m = a < 0 ? T[-a - 1][l] : a,
      n = b < 0 ? T[-b - 1][l] : b;
    for (let i = 0, o = l * w; i < w; i++, o++) {
      if (!((first >> tags[o]) & 1) || underTags[o] > 7 || !((second >> underTags[o]) & 1) || (mask && !inside(T, mask, l, i)))
        continue;
      let c = 0;
      for (let s = 0; s < 15; s += 5) c |= Math.min(31, (((g.b[o] >> s) & 31) * m + ((under[o] >> s) & 31) * n) >> 4) << s;
      g.b[o] = c;
      tags[o] = 8; // Done, so a later pass leaves it alone
    }
  }
}
/** Move colors some sixteenths of the way to white (1) or black (0). */
export function fade(E, y0, y1, white, level, wanted, mask) {
  const { w, g, tags, tables: T } = E;
  for (let l = y0; l < y1; l++) {
    const k = level < 0 ? T[-level - 1][l] : level;
    if (k)
      for (let i = 0, o = l * w; i < w; i++, o++) {
        if (tags[o] > 7 || !((wanted >> tags[o]) & 1) || (mask && !inside(T, mask, l, i))) continue;
        let c = 0;
        for (let s = 0; s < 15; s += 5) {
          const v = (g.b[o] >> s) & 31;
          c |= (white ? v + (((31 - v) * k) >> 4) : v - ((v * k) >> 4)) << s;
        }
        g.b[o] = c;
      }
  }
}

/**
 * A painted surface as a layer. x and y are the first pixel read, in 1/256 pixel, dx and dy the step to the right, ex and ey the step down.
 * wrap 1 repeats the surface. A larger wrap is a length: rows then run on into each other, as in video memory.
 * pal is added to each color number, or -1 when the surface holds finished colors. key is the see-through color, or -1.
 */
export function sheet(E, out, tags, at, pal, y0, y1, x, y, dx, dy, ex, ey, wrap, key, tag, mask, warp) {
  const { w, surfaces, palette, colors, tables: T } = E,
    s = surfaces[at];
  // The plain case, a straight look at the surface, has a loop of its own because it covers the whole screen every frame.
  const plain = !warp && !dy && !ex && !mask && !E.cover && wrap < 2 && x >= 0 && y >= 0,
    fits = plain && (x + dx * (w - 1)) >> 8 < s.w && (y + ey * (y1 - y0 - 1)) >> 8 < s.h && dx >= 0 && ey >= 0;
  for (let l = y0; l < y1; l++) {
    let X = x + ex * (l - y0),
      Y = y + ey * (l - y0),
      a = dx,
      c = dy;
    if (fits) {
      const from = (Y >> 8) * s.w;
      for (let o = l * w, end = o + w; o < end; o++, X += dx) {
        const p = s.b[from + (X >> 8)];
        if (p === key) continue;
        out[o] = colors[pal < 0 ? p : palette[pal + p]];
        tags[o] = tag;
      }
      continue;
    }
    if (warp) [X, Y, a, c] = [T[warp - 1][l], T[warp][l], T[warp + 1][l], T[warp + 2][l]];
    for (let i = 0, o = l * w; i < w; i++, o++, X += a, Y += c) {
      let u = X >> 8,
        v = Y >> 8;
      if (u < 0 || v < 0 || u >= s.w || v >= s.h) {
        if (!wrap) continue;
        if (wrap === 1) {
          u = ((u % s.w) + s.w) % s.w;
          v = ((v % s.h) + s.h) % s.h;
        }
      }
      const p = s.b[wrap > 1 ? (((v * s.w + u) % wrap) + wrap) % wrap : v * s.w + u];
      if (p === key || (mask && !inside(T, mask, l, i))) continue;
      if (E.cover) cover(E, o);
      out[o] = colors[pal < 0 ? p : palette[pal + p]];
      tags[o] = tag;
    }
  }
}

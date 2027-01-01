// Client half of the draft: one small 2D and sound engine that knows nothing about any console or game.
// It keeps tiles, maps, palettes, sprites, images and voices, and runs whatever drawing list it was sent.
import { inflateRawSync } from 'node:zlib';
import { canvas, mix2, clamp3 } from './canvas.mjs';
import { blend, columns, fade, light, mix, objects, plane, sheet, shut, turn, winners } from './layers.mjs';
import { paint, readPaint } from './paint.mjs';
import { ShapeCoder, Shapes } from './shapes.mjs';
import { Player, readHall } from './player.mjs';
import { Stack } from './stack.mjs';
import { readArt } from './stretch.mjs';
import { In, defs, units } from './wire.mjs';

const TILES = 8192;

export class Engine {
  /**
   * decode turns one compressed piece of a sound stream into 16-bit samples. Only needed when the setup has a stream.
   * decode.clip does the same for recordings, and has a memory of its own.
   */
  constructor(setup, images = [], decode) {
    const s = (this.setup = {
      page: [32, 30],
      pages: 4,
      block: 2,
      depth: 2,
      banks: 512,
      palette: 32,
      sprites: 64,
      colors: [],
      opaque: false, // Does color 0 of a tile come from its own palette? Sprites still show in front of it.
      precision: 1,
      ...setup,
    });
    [this.w, this.h] = s.size;
    const [pw, ph] = s.page,
      cells = pw * ph * s.pages;
    this.tiles = new Uint8Array(TILES * 64);
    this.cells = new Uint16Array(cells);
    this.attrs = new Uint8Array(Math.ceil(pw / s.block) * Math.ceil(ph / s.block) * s.pages);
    this.bank = new Uint16Array(s.banks);
    this.palette = new (s.colors.length > 65536 ? Uint32Array : Uint16Array)(s.palette);
    this.sprites = Array.from({ length: s.sprites }, () =>
      [0, 9999, 0, 0, 0x11].concat(0).slice(0, (this.fields = s.matrices ? 6 : s.sized ? 5 : 4)),
    ); // x, y, tile, look, size, turn
    this.matrices = Array.from({ length: s.matrices ?? 0 }, () => [256, 0, 0, 256]);
    this.surfaces = (s.surfaces ?? []).map(([w, h]) => ({ w, h, b: new Uint16Array(w * h) }));
    this.art = []; // Pictures that shapes can stretch
    this.stack = s.stack ? new Stack({ size: s.size, ...s.stack }, this.surfaces) : null;
    this.tables = Array.from({ length: s.tables ?? 0 }, () => new Int32Array(this.h));
    this.tags = new Uint8Array(this.w * this.h); // Which layer each pixel came from
    if (s.second) {
      this.under = new Int32Array(this.w * this.h);
      this.underTags = new Uint8Array(this.w * this.h);
    }
    this.colors = Int32Array.from(s.colors);
    this.images = images.map(a => Object.assign(canvas(1, 1), a));
    this.g = canvas(this.w, this.h, 0);
    this.pad = canvas(...(s.pad ?? [1, 1]));
    this.solid = new Uint8Array(this.w * this.h); // 0 backdrop, 1 background, 2 in front of sprites
    this.list = [];
    this.past = Buffer.alloc(0);
    this.decodeClip = decode?.clip ?? (() => new Int16Array(0));
    this.sound = s.sound ? new Synth(s.sound) : null;
    this.player = s.player ? new Player(s.player) : null;
    this.stream = s.stream ? { ...s.stream, decode, queue: [], idle: true } : null;
  }

  /** Apply one packet. Returns the picture as 0xRRGGBB and this frame's samples. Both are reused. */
  frame(packet) {
    const past = this.past,
      raw = packet[0]
        ? inflateRawSync(packet.subarray(1), { maxOutputLength: 1 << 22, ...(past.length ? { dictionary: past } : {}) })
        : packet.subarray(1);
    this.past = Buffer.concat([past, raw]).subarray(-32768);
    const r = new In(raw);
    const groups = Array.from({ length: raw[r.i++] }, () => readEdits(r, this.setup.depth, this.fields, this.surfaces, this));
    this.list = readList(r, this.list);
    const patches = readRuns(r);
    this.draw(groups, this.list, patches);
    let samples = this.sound?.frame(r);
    if (this.player) {
      // Both halves run at the same rate. Add them, keeping any leftover for the next frame.
      const more = this.player.frame(r),
        out = new Int16Array(more.length);
      const left = (this.left = [...(this.left ?? []), ...(samples ?? [])]);
      for (let i = 0; i < out.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(more[i] + (left[i] ?? 0))));
      this.left = left.slice(out.length);
      samples = out;
    }
    if (this.stream && samples) samples = this.#streamed(samples);
    if (r.i !== raw.length) throw Error('Packet length mismatch');
    return { picture: this.g.b, samples };
  }

  // A stream can run at another rate than the player. Then it is stretched to fit, in a straight line between samples.
  #fit(samples) {
    const { stream: t } = this,
      { queue, sides } = t,
      step = t.rate && this.setup.player ? t.rate / this.setup.player.rate : 1;
    if (step === 1) {
      for (const v of samples) queue.push(v);
      return;
    }
    const n = samples.length / sides,
      last = (t.last ??= new Array(sides).fill(0)),
      get = (i, c) => (i < 0 ? last[c] : samples[i * sides + c]);
    let at = t.at ?? 0;
    for (; at < n - 1; at += step) {
      const i = Math.floor(at);
      for (let c = 0; c < sides; c++) queue.push(get(i, c) + (get(i + 1, c) - get(i, c)) * (at - i));
    }
    for (let c = 0; c < sides; c++) last[c] = samples[(n - 1) * sides + c];
    t.at = at - n;
  }

  // Add the sound that arrived ready made. A new start waits a moment, so uneven pieces never leave a gap.
  #streamed(samples) {
    const { queue, sides, gain, wait } = this.stream,
      out = this.sound?.sides === 2 || this.player ? 2 : 1,
      many = samples.length / out;
    if (!queue.length) return samples;
    if (this.stream.idle) queue.unshift(...new Array(wait * sides).fill(0));
    const got = queue.splice(0, many * sides);
    this.stream.idle = !queue.length;
    for (let i = 0; i < samples.length; i++) {
      const s = got[sides === 2 ? i : (i / out) | 0] ?? 0;
      samples[i] = Math.max(-32768, Math.min(32767, samples[i] + s * gain));
    }
    return samples;
  }

  /** What is needed to draw shapes into a surface: the painter, and the memory of earlier shapes. */
  shapes(at) {
    if (!this.surfaces[at]) throw Error('Bad shapes');
    return ((this.drawn ??= [])[at] ??= { painter: new Shapes(this.surfaces[at], this.art), // Surfaces shown in turn hold almost the same shapes, so they can share one memory.
      coder: this.setup.together ? (this.coder ??= new ShapeCoder(this.setup.camera)) : new ShapeCoder(this.setup.camera) });
  }
  edit(e) {
    const { setup: s } = this;
    if (e.k === 'tiles') e.data.forEach((d, i) => this.tiles.set(d, (e.at + i) * 64));
    else if (e.k === 'bank') for (let i = 0; i < e.n; i++) this.bank[e.at + i] = e.slot + i;
    else if (e.k === 'banks') for (const [n, slot, many] of e.runs) for (let i = 0; i < many; i++) this.bank[n + i] = slot + i;
    else if (e.k === 'redraw') {
      // Read every old tile before changing any, since one tile's new number can be another's old one.
      const now = e.xor && e.off !== undefined ? e.n.map((n, i) => {
              const was = this.shown(n + e.off, e.depth);
              return e.data[i].map((v, j) => v ^ was[j]);
            }) : e.data;
      e.n.forEach((n, i) => {
        if (e.at[i] < 0 || e.at[i] >= TILES || n >= this.bank.length) throw Error('Bad tile');
        this.tiles.set(now[i], e.at[i] * 64);
        this.bank[n] = e.at[i];
      });
    }
    else if (e.k === 'cells' || e.k === 'attrs') {
      const [pw, ph] = s.page,
        b = e.k === 'cells' ? 1 : s.block,
        W = Math.ceil(pw / b),
        H = Math.ceil(ph / b);
      for (let y = 0, i = 0; y < e.h; y++)
        for (let x = 0; x < e.w; x++) this[e.k][(e.page * H + e.y + y) * W + e.x + x] = e.data[i++];
    } else if (e.k === 'palette') this.palette.set(e.data, e.at);
    else if (e.k === 'wave') this.sound.waves[e.at] = e.data;
    else if (e.k === 'sample') {
      if (!this.raw) this.player.add(e);
    } else if (e.k === 'clip') {
      if (!this.raw) this.player.addClip(e, this.decodeClip(e.data).subarray(e.skip));
    } else if (e.k === 'room') {
      if (!this.raw) this.player.room(e);
    } else if (e.k === 'sprites') for (const [i, d] of e.data) for (let j = 0; j < d.length; j++) this.sprites[i][j] += d[j];
    else if (e.k === 'stream') {
      if (!this.raw) this.#fit(this.stream.decode(e.data));
    } else if (e.k === 'matrix') for (const [i, d] of e.data) this.matrices[i] = this.matrices[i].map((v, j) => v + d[j]);
    else if (e.k === 'paint') paint(this.surfaces, e);
    else if (e.k === 'art') this.art[e.at] = e;
    else if (e.k === 'rows') Object.assign(this.shapes(e.at).painter.stretcher, { rows: e.rows, odd: e.odd, bytes: e.bytes });
    else if (e.k === 'shapes') this.shapes(e.at).painter.draw(e.list);
    else if (e.k === 'hall') {
      if (!this.raw) this.player.setHall(e);
    } else if (e.k === 'table') {
      // Each number says how much more this line changed than the line above.
      let more = 0;
      e.data.forEach((v, l) => {
        more += v;
        this.tables[e.at][l] += more;
      });
    }
  }

  /** The artwork a tile number shows now, cut to a number of bit planes. */
  shown(n, depth) {
    const at = (this.bank[n] ?? 0) * 64;
    return this.tiles.slice(at, at + 64).map(v => v & ((1 << depth) - 1));
  }

  draw(groups, list, patches = []) {
    const { g, w, h } = this,
      b = g.b,
      S = units(this.setup.precision);
    let next = 0,
      cx = 0,
      cy = 0;
    let target = false,
      won,
      wonKey;
    const lights = [];
    const apply = () => {
      wonKey = '';
      for (const e of groups[next++] ?? []) this.edit(e);
    };
    this.cover = false;
    apply();
    for (const q of list) {
      const [name, t] = defs[q[0]],
        base = name.replace('p_', ''),
        dst = name === base ? g : this.pad;
      const a = [...t].map((k, i) => q[i + 1] / S[k] - (k === 'I' || k === 'X' ? cx : k === 'J' || k === 'Y' ? cy : 0));
      if (name === 'mark') apply();
      else if (name === 'cam') [cx, cy] = a;
      else if (name === 'target') {
        target = a[0] === 1;
        this.cover = a[0] === 2;
      } else if (name === 'plane') plane(this, target ? this.under : b, target ? this.underTags : this.tags, ...a);
      else if (name === 'columns') columns(this, target ? this.under : b, target ? this.underTags : this.tags, ...a);
      else if (name === 'turn') turn(this, target ? this.under : b, target ? this.underTags : this.tags, ...a);
      else if (name === 'objects') {
        const [bank, pal, y0, y1, limit, strips, ...rest] = a,
          key = a.slice(0, 6).join();
        if (key !== wonKey) won = winners(this, bank, pal, y0, y1, limit, strips);
        wonKey = key;
        objects(this, target ? this.under : b, target ? this.underTags : this.tags, won, y0, y1, ...rest);
      } else if (name === 'mix') mix(this, ...a);
      else if (name === 'shut') shut(this, ...a);
      else if (name === 'blend') blend(this, ...a);
      else if (name === 'fade') fade(this, ...a);
      else if (name === 'sheet') sheet(this, target ? this.under : b, target ? this.underTags : this.tags, ...a);
      else if (name === 'stack') this.stack.draw(b);
      else if (name === 'light') lights.push(a);
      else if (name === 'tiles') this.#tiles(...a);
      else if (name === 'sprites') this.#sprites(...a);
      else if (name === 'fill') {
        (target ? this.under : b).fill(this.colors[a[2]], a[0] * w, a[1] * w);
        this.solid.fill(0, a[0] * w, a[1] * w);
        (target ? this.underTags : this.tags).fill(target ? 255 : 5, a[0] * w, a[1] * w);
        if (this.cover) this.underTags.fill(255, a[0] * w, a[1] * w);
      } else if (name === 'image') this.#image(...a);
      else if (name === 'grad')
        for (let y = Math.max(0, a[0]); y < h; y++) b.fill(mix2(a[1], a[2], clamp3((y - a[0]) / a[3])), y * w, (y + 1) * w);
      else if (name === 'beam')
        for (let i = 0; i < a[1]; i++) {
          const k = a[3] * (1 - Math.abs(i - a[1] / 2) / (a[1] / 2)),
            x = (a[0] + i) | 0;
          if (x >= 0 && x < w) for (let y = 0; y < h; y++) b[y * w + x] = mix2(b[y * w + x], a[2], k);
        }
      else if (name === 'wash') for (let i = 0; i < b.length; i++) b[i] = mix2(b[i], a[0], a[1]);
      else if (name === 'iris') {
        const R = (1 - a[0]) * Math.hypot(w, h);
        for (let j = 0; j < h; j++)
          for (let i = 0; i < w; i++) if ((i - a[1]) ** 2 + (j - a[2]) ** 2 > R * R) b[j * w + i] = a[3];
      } else if (name === 'clear') this.pad.b.fill(-1);
      else if (base === 'outline') this.pad.outline(a[0]);
      else if (base === 'stamp')
        dst.stamp(a[0] < 0 ? this.pad : this.images[a[0]], a[1], a[2], {
          flip: !!a[3],
          sx: a[4],
          sy: a[5],
          turn: a[6],
          flat: a[7],
          a: a[8],
        });
      else dst[base](...a);
    }
    for (const [at, colors] of patches) for (let i = 0; i < colors.length; i++) b[at + i] = this.colors[colors[i]];
    if (!this.raw) for (const a of lights) light(this, ...a);
  }

  // A picture at x, y. Wraps sideways when asked. Each row can slide a little further than the last.
  // Pixels of -2 and below are translucent colors from the picture's own list.
  #image(n, x, y, wrap, slide) {
    const s = this.images[n],
      {
        w,
        h,
        g: { b },
      } = this;
    for (let j = Math.max(0, -y); j < s.h && y + j < h; j++) {
      const o = (y + j) * w,
        left = x + slide * j;
      for (let i = 0; i < w; i++) {
        let u = Math.floor(i - left);
        if (wrap) u = ((u % s.w) + s.w) % s.w;
        else if (u < 0 || u >= s.w) continue;
        const c = s.b[j * s.w + u];
        if (c >= 0) b[o + i] = c;
        else if (c < -1) b[o + i] = mix2(b[o + i], ...s.glass[-2 - c]);
      }
    }
  }

  // A tile map seen through lines y0 to y1, from column clip to the right edge. What is left of clip stays as it was.
  // pages holds four page numbers, a two by two screen area that wraps.
  #tiles(bank, pal, y0, y1, x, y, clip, pages) {
    const {
        w,
        setup: s,
        colors,
        palette,
        solid,
        g: { b },
      } = this,
      [pw, ph] = s.page,
      bs = s.block;
    const aw = Math.ceil(pw / bs),
      ah = Math.ceil(ph / bs),
      per = 1 << s.depth;
    for (let l = y0; l < y1; l++) {
      const o = l * w,
        ty = (y + l - y0) % (ph * 16),
        row = ty >> 3,
        py = (row / ph) | 0,
        cy = row % ph;
      b.fill(colors[palette[pal]], o + clip, o + w);
      solid.fill(0, o + clip, o + w);
      for (let i = clip; i < w;) {
        const tx = (x + i) % (pw * 16),
          col = tx >> 3,
          px = (col / pw) | 0,
          cx = col % pw;
        const page = (pages >> ((py * 2 + px) * 4)) & 15;
        const look = this.attrs[(page * ah + ((cy / bs) | 0)) * aw + ((cx / bs) | 0)];
        const at = this.bank[bank + this.cells[(page * ph + cy) * pw + cx]] * 64 + (look & 32 ? 7 - (ty & 7) : ty & 7) * 8;
        for (let f = tx & 7; f < 8 && i < w; f++, i++) {
          const v = this.tiles[at + (look & 16 ? 7 - f : f)];
          if (v) {
            b[o + i] = colors[palette[pal + (look & 15) * per + v]];
            solid[o + i] = look & 64 ? 2 : 1;
          } else if (s.opaque) b[o + i] = colors[palette[pal + (look & 15) * per]];
        }
      }
    }
  }

  // Earlier sprites win, then the winner is placed in front of or behind the background.
  #sprites(bank, pal, y0, y1, tall, limit, clip) {
    const {
        w,
        setup: s,
        colors,
        palette,
        solid,
        g: { b },
      } = this,
      H = tall * 8,
      per = 1 << s.depth;
    const taken = new Uint8Array(w);
    for (let l = y0; l < y1; l++) {
      let count = 0;
      const o = l * w;
      for (const [x, y, tile, look] of this.sprites) {
        let r = l - y;
        if (r < 0 || r >= H) continue;
        if (++count > limit) break;
        if (count === 1) taken.fill(0);
        if (look & 32) r = H - 1 - r;
        const at = this.bank[bank + tile + (r >> 3)] * 64 + (r & 7) * 8;
        for (let f = 0; f < 8; f++) {
          const v = this.tiles[at + (look & 16 ? 7 - f : f)],
            i = x + f;
          if (!v || i < clip || i >= w || taken[i]) continue;
          taken[i] = 1;
          if (solid[o + i] === 2 || (look & 64 && solid[o + i])) continue;
          b[o + i] = colors[palette[pal + (look & 15) * per + v]];
        }
      }
    }
  }
}

function readEdits(r, plain, fields, surfaces, E) {
  const out = [],
    { b } = r,
    n = () => r.u(),
    run = (k, f) => Array.from({ length: k }, f),
    tile = depth => {
      const px = new Uint8Array(64);
      for (let p = 0; p < depth; p++)
        for (let y = 0; y < 8; y++) for (let x = 0, v = b[r.i++]; x < 8; x++) px[y * 8 + x] |= ((v >> (7 - x)) & 1) << p;
      return px;
    };
  for (let k; (k = b[r.i++]);) {
    if (k === 1 || k === 8) {
      const depth = k === 8 ? n() : plain,
        at = n(),
        count = n();
      out.push({
        k: 'tiles',
        at,
        data: run(count, () => tile(depth)),
      });
    } else if (k === 18) {
      const e = { k: 'redraw', depth: n(), off: n() ? r.v() : undefined, xor: true },
        many = n();
      let at = -1;
      e.n = run(many, () => (at += n() + 1));
      at = -1;
      e.at = run(many, () => (at += r.v() + 1));
      e.data = run(many, () => tile(e.depth));
      out.push(e);
    } else if (k === 19) {
      const many = n(),
        gaps = run(many, n),
        steps = run(many, () => r.v()),
        sizes = run(many, n);
      let to = 0,
        slot = 0;
      out.push({
        k: 'banks',
        runs: sizes.map((size, i) => {
          const one = [(to += gaps[i]), (slot += steps[i]), size];
          to += size;
          slot += size;
          return one;
        }),
      });
    } else if (k === 20) {
      if (!E.stack) throw Error('No stack');
      E.stack.read(r);
    } else if (k === 21) out.push({ k: 'art', ...readArt(r) });
    else if (k === 22) out.push({ k: 'rows', at: n(), rows: n(), odd: n(), bytes: n() });
    else if (k === 2) out.push({ k: 'bank', at: n(), slot: n(), n: n() });
    else if (k === 3 || k === 4) {
      const e = { k: k === 3 ? 'cells' : 'attrs', page: n(), x: n(), y: n(), w: n(), h: n() };
      e.data = run(e.w * e.h, n);
      out.push(e);
    } else if (k === 5) out.push({ k: 'palette', at: n(), data: run(n(), n) });
    else if (k === 6) {
      const c = n();
      let at = -1;
      const ids = run(c, () => (at += n() + 1)),
        masks = run(c, () => b[r.i++]),
        d = ids.map(() => new Array(fields).fill(0));
      for (let j = 0; j < fields; j++) for (let i = 0; i < c; i++) if ((masks[i] >> j) & 1) d[i][j] = r.v();
      out.push({ k: 'sprites', data: ids.map((id, i) => [id, d[i]]) });
    } else if (k === 12) out.push({ k: 'matrix', data: run(n(), () => [n(), run(4, () => r.v())]) });
    else if (k === 13) out.push(readPaint(r, surfaces));
    else if (k === 15) {
      const at = n();
      out.push({ k: 'shapes', at, list: E.shapes(at).coder.read(r) });
    } else if (k === 17) {
      const e = { k: 'clip', at: n(), from: n(), size: n(), skip: n() },
        many = n();
      if (e.at > 65535 || e.size > 1 << 21 || r.i + many > b.length) throw Error('Bad sound');
      out.push({ ...e, data: b.subarray(r.i, (r.i += many)) });
    } else if (k === 16) out.push(readHall(r));
    else if (k === 14) {
      const many = n();
      if (r.i + many > b.length) throw Error('Bad sound');
      out.push({ k: 'stream', data: b.subarray(r.i, (r.i += many)) });
    } else if (k === 7) out.push({ k: 'wave', at: n(), data: run(n(), n) });
    else if (k === 9) {
      const at = n(),
        data = [];
      for (let c = n(); c--;) {
        const many = n(),
          v = r.v();
        for (let i = 0; i < many; i++) data.push(v);
      }
      out.push({ k: 'table', at, data });
    } else if (k === 10) {
      const e = { k: 'sample', at: n(), from: n(), size: n(), loop: r.v() },
        many = n();
      if (e.from + many > e.size || e.size > 1 << 20 || r.i + many > b.length) throw Error('Bad sound');
      e.data = b.subarray(r.i, (r.i += many));
      out.push(e);
    } else if (k === 11)
      out.push({
        k: 'room',
        delay: n(),
        feedback: r.v(),
        left: r.v(),
        right: r.v(),
        noise: n(),
        main: [r.v(), r.v()],
        taps: run(8, () => r.v()),
      });
    else throw Error('Unknown edit ' + k);
  }
  return out;
}

// The new drawing list, given the last one: keep a run, skip ahead, change some fields, or add.
function readList(r, prev) {
  const { b } = r,
    cur = [];
  let p = 0;
  for (let c; (c = b[r.i++]) !== 255;) {
    if (c === undefined) throw Error('Packet ended early');
    if (c < 128)
      for (let i = 0; i <= c; i++) {
        if (p >= prev.length) throw Error('Nothing to keep');
        cur.push(prev[p++]);
      }
    else if (c === 254) p += r.v();
    else {
      const n = defs[c & 63][1].length,
        q = [c & 63],
        old = c < 192 ? null : prev[p++];
      let m = old ? b[r.i++] : 0;
      if (old && n > 8) m |= b[r.i++] << 8;
      for (let i = 0; i < n; i++) q.push(old ? old[i + 1] + ((m >> i) & 1 ? r.v() : 0) : r.v());
      cur.push(q);
    }
  }
  return cur;
}

function readRuns(r) {
  const out = [];
  let at = 0;
  for (let n = r.u(); n--;) {
    at += r.u();
    const k = r.u();
    out.push([at, Array.from({ length: k }, () => r.u())]);
    at += k;
  }
  return out;
}

// Voices step through a short waveform or a shift register. Each belongs to a mixing bus with its own loudness curve.
// In stereo a volume holds both sides, left + right * 1024, and samples come in pairs.
export class Synth {
  constructor({ clock, rate = 48000, tick = 1, waves, voices, buses, filters = [0, 0], gain = 1, stereo = false }) {
    Object.assign(this, { clock, rate, tick, waves: [...waves], buses, filters, gain, sides: stereo ? 2 : 1 });
    this.voices = voices.map(v => ({
      step: 0,
      vol: 0,
      wave: 0,
      pos: 0,
      left: 0,
      bit: 1,
      reg: 1,
      value: 0,
      ...v,
      last: [0, 0, 0, 0],
    }));
    this.at = 0; // Position inside the current sample, in clocks
    this.low = [
      [0, 0],
      [0, 0],
    ];
    this.sum = [0, 0];
  }
  frame(r) {
    const total = r.u(),
      n = r.u(),
      times = [],
      which = [];
    let t = 0;
    for (let i = 0; i < n; i++) times.push((t += r.u()) * this.tick);
    for (let i = 0; i < n; i++) which.push(r.b[r.i++]);
    const events = which.map((k, i) => {
      const v = this.voices[k >> 2],
        f = k & 3;
      return [times[i], v, f, f === 3 ? r.v() : (v.last[f] += r.v())];
    });
    return this.run(events, total);
  }
  run(events, total) {
    const per = this.clock / this.rate,
      { voices, buses, low, filters, sides, sum } = this,
      out = [],
      q = [0, 0];
    let now = 0,
      e = 0;
    const levels = new Array(buses.length).fill(0);
    const level = () => {
      for (let s = 0; s < sides; s++) {
        levels.fill(0);
        for (const v of voices) levels[v.bus] += v.value * (sides === 1 ? v.vol : s ? v.vol >> 10 : v.vol & 1023);
        q[s] = 0;
        for (let i = 0; i < buses.length; i++) q[s] += buses[i][Math.min(levels[i], buses[i].length - 1)];
      }
    };
    const look = v => {
      v.value = v.noise ? ((v.reg >> 14) & 1 ? 0 : 1) : (this.waves[v.wave]?.[v.pos % this.waves[v.wave].length] ?? 0);
    };
    voices.forEach(look);
    level();
    const due = t => {
      while (e < events.length && events[e][0] <= t) {
        const [, v, f, x] = events[e++];
        if (f === 0) v.step = x;
        else if (f === 1) v.vol = x;
        else if (f === 2) v.noise ? (v.bit = x) : (v.wave = x);
        else v.pos = x;
        look(v);
        level();
      }
    };
    while (now < total) {
      due(now);
      let d = Math.min(total - now, per - this.at);
      if (e < events.length) d = Math.min(d, events[e][0] - now);
      for (const v of voices) if (v.step && v.left < d) d = Math.max(0, v.left);
      for (let s = 0; s < sides; s++) sum[s] += q[s] * d;
      now += d;
      this.at += d;
      let moved = false;
      for (const v of voices)
        if (v.step) {
          v.left -= d;
          while (v.left <= 0) {
            v.left += v.step;
            if (v.noise) v.reg = ((v.reg << 1) | (((v.reg >> v.bit) ^ (v.reg >> 14)) & 1)) & 0x7fff;
            else v.pos = (v.pos + 1) % (this.waves[v.wave]?.length || 1);
            look(v);
            moved = true;
          }
        }
      if (moved) level();
      if (this.at >= per - 1e-9) {
        for (let s = 0; s < sides; s++) {
          const x = sum[s] / per,
            f = low[s];
          f[0] += (x - f[0]) * filters[0];
          f[1] += (x - f[0] - f[1]) * filters[1];
          out.push(Math.max(-32768, Math.min(32767, Math.round((x - f[0] - f[1]) * this.gain))));
          sum[s] = 0;
        }
        this.at = 0;
      }
    }
    due(Infinity);
    return Int16Array.from(out);
  }
}

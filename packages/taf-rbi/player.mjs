// Two more kinds of voice: recorded sounds, and four-operator FM. Both keep moving on their own between events.
const INFO = 16; // Samples in a packed block
/** Unpack four-bit blocks: a header with a shift and one of four predictors, then 16 steps. */
export function unpack(bytes, from, out, at) {
  let p1 = at > 0 ? out[at - 1] : 0,
    p2 = at > 1 ? out[at - 2] : 0;
  for (let i = from; i + 9 <= bytes.length; i += 9) {
    const shift = bytes[i] >> 4,
      filter = (bytes[i] >> 2) & 3;
    for (let k = 0; k < INFO; k++) {
      let n = k & 1 ? bytes[i + 1 + (k >> 1)] & 15 : bytes[i + 1 + (k >> 1)] >> 4;
      if (n > 7) n -= 16;
      let v = shift < 13 ? (n * (1 << shift)) / 2 : n < 0 ? -2048 : 0;
      v +=
        filter === 1
          ? (p1 * 15) / 16
          : filter === 2
            ? (p1 * 61) / 32 - (p2 * 15) / 16
            : filter === 3
              ? (p1 * 115) / 64 - (p2 * 13) / 16
              : 0;
      v = Math.max(-16384, Math.min(16383, v)); // Kept at half size, so the predictor has headroom
      out[at++] = v;
      p2 = p1;
      p1 = v;
    }
  }
  return at;
}
export class Player {
  constructor({ rate, fm = 0, samples = 0, gain = 1, most = 8192, tremolo = [0, 0, 0, 0], vibrato = [0, 0] }) {
    // most: where one FM voice clips. tremolo: speed, then three depths. vibrato: speed and depth.
    Object.assign(this, { most, tremolo, vibrato, clock: 0, sway: { loud: [0, 0, 0, 0], pitch: 0 } });
    this.rate = rate;
    this.gain = gain;
    this.fm = fm;
    this.sounds = [];
    this.voices = [
      ...Array.from({ length: fm }, () => ({
        on: 0,
        shape: 0,
        left: 1,
        right: 1,
        a: 0,
        b: 0,
        ops: Array.from({ length: 4 }, () => ({ step: 0, phase: 0, level: 1023, att: 1023, speed: 0, look: 0 })),
      })),
      ...Array.from({ length: samples }, () => ({
        sound: null,
        pos: 0,
        step: 0,
        level: 0,
        slide: 0,
        left: 0,
        right: 0,
        echo: 0,
        noise: 0,
      })),
    ];
    this.last = new Map();
    this.echo = null;
    this.hall = null;
    this.reg = 0x4000;
    this.noiseAt = 0;
  }
  /** A piece of a packed sound. It can start playing before the rest arrives. */
  add({ at, from, size, loop, data }) {
    const s = from
      ? this.sounds[at]
      : (this.sounds[at] = { bytes: new Uint8Array(size), pcm: new Float32Array((size / 9) * INFO), got: 0, have: 0, loop });
    s.bytes.set(data, from);
    s.got = from + data.length;
    s.have = unpack(s.bytes.subarray(0, s.got), (s.have / INFO) * 9, s.pcm, s.have);
  }
  /** A piece of a recording that is already unpacked. size is its length in samples. */
  addClip({ at, from, size }, pcm) {
    const s = from ? this.sounds[at] : (this.sounds[at] = { pcm: new Float32Array(size), have: 0, loop: -1 }),
      n = s ? Math.min(pcm.length, s.pcm.length - s.have) : 0;
    if (!s) throw Error('Bad sound');
    for (let i = 0; i < n; i++) s.pcm[s.have + i] = pcm[i] / 2;
    s.have += n;
  }
  room({ delay, feedback, left, right, taps, main, noise }) {
    const n = Math.max(1, delay);
    if (!this.echo || this.echo.L.length !== n)
      this.echo = { L: new Float32Array(n), R: new Float32Array(n), at: 0, l: new Float32Array(8), r: new Float32Array(8), k: 0 };
    Object.assign(this.echo, { feedback: feedback / 128, left: left / 128, right: right / 128, taps: taps.map(t => t / 128) });
    this.main = main.map(m => m / 128);
    this.noiseStep = noise;
  }
  setHall(h) {
    if (!h.size) this.hall = null;
    else if (this.hall?.b.length === h.size) this.hall.change(h);
    else this.hall = new Hall(h);
  }
  frame(r) {
    const total = r.u(),
      n = r.u(),
      times = [],
      codes = [];
    let t = 0;
    for (let i = 0; i < n; i++) times.push((t += r.u()));
    for (let i = 0; i < n; i++) codes.push(r.u());
    const events = codes.map((c, i) => {
      const v = (this.last.get(c) ?? 0) + r.v();
      this.last.set(c, v);
      return [times[i], c >> 5, c & 31, v];
    });
    return this.run(events, total);
  }
  run(events, total) {
    const out = new Float32Array(total * 2);
    let e = 0;
    const due = t => {
      for (; e < events.length && events[e][0] <= t; e++) this.set(events[e][1], events[e][2], events[e][3]);
    };
    for (let i = 0; i < total; i++) {
      due(i);
      if (this.fm && !(this.clock++ & 63)) this.#wobble();
      let L = 0,
        R = 0,
        eL = 0,
        eR = 0;
      for (let v = 0; v < this.voices.length; v++) {
        const c = this.voices[v];
        if (v < this.fm) {
          const s = tone(c, this.sway, this.most);
          L += s * c.left;
          R += s * c.right;
        } else {
          const s = this.play(c);
          if (!s) continue;
          L += s * c.left;
          R += s * c.right;
          if (c.echo) {
            eL += s * c.left;
            eR += s * c.right;
          }
        }
      }
      if (this.hall) {
        const [a, b] = this.hall.step(eL, eR);
        L += a;
        R += b;
      }
      const E = this.echo;
      if (E) {
        // An eight-tap filter on a delay line that feeds back into itself.
        E.k = (E.k + 1) & 7;
        E.l[E.k] = E.L[E.at];
        E.r[E.k] = E.R[E.at];
        let a = 0,
          b = 0;
        for (let q = 0; q < 8; q++) {
          a += E.l[(E.k + q + 1) & 7] * E.taps[q];
          b += E.r[(E.k + q + 1) & 7] * E.taps[q];
        }
        E.L[E.at] = clip(eL + a * E.feedback);
        E.R[E.at] = clip(eR + b * E.feedback);
        if (++E.at >= E.L.length) E.at = 0;
        L = L * this.main[0] + a * E.left;
        R = R * this.main[1] + b * E.right;
        this.noiseAt += this.noiseStep;
        while (this.noiseAt >= 65536) {
          this.noiseAt -= 65536;
          this.reg = (this.reg >> 1) | (((this.reg ^ (this.reg >> 1)) & 1) << 14);
        }
      }
      out[i * 2] = L * this.gain;
      out[i * 2 + 1] = R * this.gain;
    }
    due(Infinity);
    return out;
  }
  // Two slow triangles that every FM voice can follow.
  #wobble() {
    const t = this.clock / this.rate,
      wave = hz => Math.abs(((t * hz) % 1) * 2 - 1);
    const [hz, ...depths] = this.tremolo;
    if (hz) for (let i = 0; i < 3; i++) this.sway.loud[i + 1] = depths[i] * wave(hz);
    this.sway.pitch = this.vibrato[1] * (wave(this.vibrato[0]) * 2 - 1);
  }
  set(v, f, x) {
    const c = this.voices[v];
    if (v >= this.fm) {
      if (f === 0) {
        c.sound = x ? (this.sounds[x - 1] ?? null) : null;
        c.pos = 0;
      } else if (f === 1) c.step = x / 4096;
      else if (f === 2) c.level = x / 256;
      else if (f === 3) c.slide = x;
      else if (f === 4) c.left = x / 128;
      else if (f === 5) c.right = x / 128;
      else if (f === 6) {
        c.echo = x & 1;
        c.noise = x >> 1;
      } else if (f === 7) c.pos = x;
      return;
    }
    if (f === 0) {
      for (let i = 0; i < 4; i++) if ((x >> i) & 1) c.ops[i].phase = 0;
    } else if (f === 1) c.shape = x;
    else if (f === 2) {
      c.left = x & 1;
      c.right = x >> 1;
    } else if (f > 23) c.ops[f - 24].look = x;
    else {
      const o = c.ops[(f - 8) >> 2],
        k = f & 3;
      if (k === 0) o.step = x / 1048576;
      else if (k === 1) o.level = x;
      else if (k === 2) o.speed = x;
      else o.att = x;
    }
  }
  play(c) {
    // level slides in a straight line for a small slide number, or by a share of itself for one past 1000.
    if (c.slide) {
      c.level += Math.abs(c.slide) < 1000 ? c.slide / 262144 : (c.level * (c.slide - Math.sign(c.slide) * 1000)) / 1048576;
      if (c.level < 0) c.level = 0;
      else if (c.level > 1) c.level = 1;
    }
    if (!c.level) {
      if (c.sound) c.pos += c.step;
      return 0;
    }
    if (c.noise) return ((this.reg << 17) >> 16) * c.level;
    const s = c.sound;
    if (!s) return 0;
    const p = c.pos | 0,
      f = c.pos - p,
      end = s.pcm.length;
    let v = 0;
    if (p + 3 < s.have || (s.loop >= 0 && s.have === end)) {
      const at = q => (q < end ? s.pcm[q] : s.loop >= 0 ? s.pcm[s.loop + ((q - end) % (end - s.loop))] : 0),
        w = SMOOTH[(f * 256) | 0];
      v = at(p) * w[0] + at(p + 1) * w[1] + at(p + 2) * w[2] + at(p + 3) * w[3];
    }
    c.pos += c.step;
    if (c.pos >= end) {
      if (s.loop >= 0) c.pos = s.loop + ((c.pos - end) % (end - s.loop));
      else c.sound = null;
    }
    return v * 2 * c.level;
  }
}
/**
 * A hall: sound bounces off a near and a far wall into a long memory, four delays read it back, and two all-pass steps smear the result.
 * It runs at half the rate. Loudness numbers are in 1/32768, places in half-rate samples from a point that moves along.
 */
export class Hall {
  constructor(h) {
    this.b = new Float32Array(h.size);
    this.at = 0;
    this.odd = 0;
    this.in = [0, 0];
    this.last = [0, 0];
    this.next = [0, 0];
    this.change(h);
  }
  change(h) {
    this.h = h;
  }
  step(l, r) {
    this.in[0] += l / 2;
    this.in[1] += r / 2;
    if ((this.odd ^= 1)) return [(this.last[0] + this.next[0]) / 2, (this.last[1] + this.next[1]) / 2];
    const { h, b, at } = this,
      n = b.length,
      g = v => v / 32768,
      get = p => b[(at + p + n * 2) % n],
      put = (p, v) => (b[(at + p) % n] = clip(v));
    this.last = this.next;
    this.next = [0, 1].map(s => {
      const x = this.in[s] * g(h.into[s]);
      for (const [to, from] of [
        [h.near[s], h.nearFrom[s]],
        [h.cross[s], h.crossFrom[s]],
      ]) {
        const old = get(to - 1);
        put(to, (x + get(from) * g(h.wall) - old) * g(h.damp) + old);
      }
      let v = 0;
      for (let i = 0; i < 4; i++) v += get(h.combs[i * 2 + s]) * g(h.comb[i]);
      for (let i = 0; i < 2; i++) {
        const to = h.passes[i * 2 + s],
          old = get(to - h.gap[i]);
        v = clip(v - old * g(h.pass[i]));
        put(to, v);
        v = v * g(h.pass[i]) + old;
      }
      return v * g(h.out[s]);
    });
    this.in = [0, 0];
    this.at = (at + 1) % n;
    return this.next.map((v, s) => this.last[s]);
  }
}
const PARTS = {
  out: 2,
  into: 2,
  damp: 0,
  wall: 0,
  comb: 4,
  pass: 2,
  gap: 2,
  near: 2,
  nearFrom: 2,
  cross: 2,
  crossFrom: 2,
  combs: 8,
  passes: 4,
};
export function writeHall(o, h) {
  o.u(h.size);
  for (const [k, n] of Object.entries(PARTS)) for (const v of n ? h[k] : [h[k]]) o.v(v);
}
export function readHall(r) {
  const h = { k: 'hall', size: r.u() };
  for (const [k, n] of Object.entries(PARTS)) h[k] = n ? Array.from({ length: n }, () => r.v()) : r.v();
  if (h.size > 1 << 20) throw Error('Bad sound');
  return h;
}
const clip = v => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);
// Four soft weights for reading between two samples.
const SMOOTH = Array.from({ length: 256 }, (_, i) => {
  const f = i / 256,
    w = [f + 1, f, 1 - f, 2 - f].map(x => Math.exp((-x * x) / 0.8)),
    s = w.reduce((a, b) => a + b);
  return w.map(v => v / s);
});

const TAU = Math.PI * 2;
// The four shapes of the common PC sound chip: a sine, its top half, both halves turned up, and only the rising quarters.
const shapes = [
  p => Math.sin(TAU * p),
  p => Math.max(0, Math.sin(TAU * p)),
  p => Math.abs(Math.sin(TAU * p)),
  p => ((((p * 2) % 1) + 1) % 1 < 0.5 ? Math.abs(Math.sin(TAU * p)) : 0),
];
function run(o, mod, sway) {
  o.phase = (o.phase + o.step * (o.look > 15 ? 1 + sway.pitch * (o.look >> 4) : 1)) % 1;
  // Loudness falls in even steps of decibels. A rise closes a share of the distance each time.
  if (o.speed > 0) o.att = Math.min(1023, o.att + o.speed / 12288);
  else if (o.speed < 0) o.att = Math.max(0, o.att + ((o.att + 1) * o.speed) / 196608);
  const quiet = o.att + o.level + (o.look & 12 ? sway.loud[(o.look >> 2) & 3] : 0);
  return quiet >= 832 ? 0 : shapes[o.look & 3](o.phase + mod) * 8188 * 2 ** (-quiet / 64);
}
function tone(c, sway, most) {
  const [o1, o2, o3, o4] = c.ops,
    a = c.shape & 7,
    fb = c.shape >> 3;
  if (
    o1.att >= 1023 &&
    o2.att >= 1023 &&
    o3.att >= 1023 &&
    o4.att >= 1023 &&
    !(o1.speed < 0 || o2.speed < 0 || o3.speed < 0 || o4.speed < 0)
  )
    return 0;
  const s1 = run(o1, fb ? (c.a + c.b) / 2 ** (9 - fb) / 2048 : 0, sway),
    m = v => v / 2048;
  c.b = c.a;
  c.a = s1;
  let out;
  if (a === 0) out = run(o4, m(run(o3, m(run(o2, m(s1), sway)), sway)), sway);
  else if (a === 1) out = run(o4, m(run(o3, m(s1 + run(o2, 0, sway)), sway)), sway);
  else if (a === 2) out = run(o4, m(s1 + run(o3, m(run(o2, 0, sway)), sway)), sway);
  else if (a === 3) out = run(o4, m(run(o2, m(s1), sway) + run(o3, 0, sway)), sway);
  else if (a === 4) out = run(o2, m(s1), sway) + run(o4, m(run(o3, 0, sway)), sway);
  else if (a === 5) out = run(o2, m(s1), sway) + run(o3, m(s1), sway) + run(o4, m(s1), sway);
  else if (a === 6) out = run(o2, m(s1), sway) + run(o3, 0, sway) + run(o4, 0, sway);
  else out = s1 + run(o2, 0, sway) + run(o3, 0, sway) + run(o4, 0, sway);
  return Math.max(-most, Math.min(most - 1, out));
}

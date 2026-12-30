// Small instruments described by plain data. A patch is one sound. Give it a
// `play` string, in the PLAY language of BASIC and ANSI music, and it is a tune.
const TAU = Math.PI*2;
export const waves = ['sine','triangle','square','saw','noise','fm'];
export const noteHz = n => 440*2**((n-69)/12);

const range = (low,high,fallback) => ({low,high,fallback});
const numbers = {
  freq:range(10,12000,440), to:range(10,12000), slide:range(.001,10), duty:range(.02,.98,.5),
  attack:range(0,10,.002), hold:range(0,20,.04), decay:range(.001,20,.15), sustain:range(0,1,0),
  vibrato:range(0,24,0), vibratoRate:range(.1,60,6), ratio:range(.05,32,2), index:range(0,40,3),
  lowpass:range(20,20000), lowpassTo:range(20,20000), highpass:range(10,20000),
  drive:range(0,1,0), crush:range(1,16), downsample:range(1,64,1), arpRate:range(1,120,16),
  delay:range(0,10,0), level:range(0,1,1), tempo:range(32,255,120),
};
const others = new Set(['wave','arp','play','layers']);

/** Check a patch and fill in its defaults. Throws with the offending field. */
export function checkPatch(patch, where = 'synth', nested = false) {
  if (!patch || typeof patch !== 'object') throw new TypeError(where+': expected a patch');
  const out = {};
  for (const [key,value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (others.has(key)) continue;
    const spec = numbers[key];
    if (!Object.hasOwn(numbers,key)) throw new TypeError(where+': unknown field '+key);
    if (!Number.isFinite(value) || value < spec.low || value > spec.high) throw new RangeError(where+': '+key+' must be '+spec.low+' to '+spec.high);
    out[key] = value;
  }
  for (const [key,spec] of Object.entries(numbers)) if (spec.fallback !== undefined) out[key] ??= spec.fallback;
  out.wave = patch.wave ?? 'square';
  if (!waves.includes(out.wave)) throw new TypeError(where+': unknown wave '+out.wave);
  if (patch.arp !== undefined) {
    if (!Array.isArray(patch.arp) || !patch.arp.length || patch.arp.length > 16 || !patch.arp.every(n => Number.isFinite(n) && Math.abs(n) <= 48))
      throw new TypeError(where+': arp must list 1 to 16 semitone offsets');
    out.arp = [...patch.arp];
  }
  if (patch.play !== undefined) {
    const tune = parsePlay(patch.play,out.tempo,where);
    out.notes = tune.notes;
    out.span = tune.seconds;
  }
  if (patch.layers !== undefined) {
    if (nested || !Array.isArray(patch.layers) || !patch.layers.length || patch.layers.length > 8) throw new TypeError(where+': layers must list 1 to 8 patches');
    out.layers = patch.layers.map((layer,i) => checkPatch(layer,where+' layer '+(i+1),true));
  }
  return out;
}

/** T tempo, O octave, L length, N note, P rest, < > octave, A-G with # + - and dots. */
export function parsePlay(text, tempo = 120, where = 'play') {
  if (typeof text !== 'string' || text.length > 4096) throw new TypeError(where+': play must be a string of up to 4096 characters');
  const source = text.toUpperCase().replace(/\s+/g,''), notes = [];
  let octave = 4, length = 4, gate = 7/8, at = 0, i = 0;
  const bad = () => new SyntaxError(where+': cannot read "'+source.slice(i,i+8)+'" at '+(i+1));
  const number = () => { const m = /^\d+/.exec(source.slice(i)); if (!m) return; i += m[0].length; return Number(m[0]); };
  const beats = given => {
    const n = given ?? number() ?? length;
    if (n < 1 || n > 64) throw bad();
    let value = 4/n, dot = value;
    while (source[i] === '.') { value += dot /= 2; i++; }
    return value*60/tempo;
  };
  const steps = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  while (i < source.length) {
    const c = source[i++];
    if (c === '<') octave = Math.max(0,octave-1);
    else if (c === '>') octave = Math.min(8,octave+1);
    else if (c === 'O') { octave = number(); if (!(octave <= 8)) throw bad(); }
    else if (c === 'T') { tempo = number(); if (!(tempo >= 32 && tempo <= 255)) throw bad(); }
    else if (c === 'L') { length = number(); if (!(length >= 1 && length <= 64)) throw bad(); }
    else if (c === 'M') {
      const mode = source[i++];
      if (mode === 'L') gate = 1; else if (mode === 'S') gate = 3/4; else if (mode === 'N') gate = 7/8;
      else if (mode !== 'F' && mode !== 'B') throw bad();
    } else if (c === 'P' || c === 'R') at += beats();
    else if (c === 'N') {
      const n = number();
      if (!(n >= 0 && n <= 84)) throw bad();
      const seconds = beats(length);
      if (n) notes.push({at,note:n+23,seconds:seconds*gate});
      at += seconds;
    } else if (c in steps) {
      let note = 12*(octave+1)+steps[c];
      if (source[i] === '#' || source[i] === '+') { note++; i++; } else if (source[i] === '-') { note--; i++; }
      const seconds = beats();
      notes.push({at,note,seconds:seconds*gate});
      at += seconds;
    } else { i--; throw bad(); }
  }
  if (!notes.length) throw new SyntaxError(where+': play has no notes');
  return {notes,seconds:at};
}

const single = p => p.delay+p.attack+p.hold+p.decay;
export function patchSeconds(patch) {
  const own = patch.notes ? Math.max(patch.span,patch.notes.at(-1).at+patch.notes.at(-1).seconds+patch.decay)+patch.delay : single(patch);
  return patch.layers ? Math.max(...patch.layers.map(patchSeconds)) : own;
}

class Tone {
  constructor(p, rate, speed, seed) {
    this.p = p; this.rate = rate; this.speed = speed;
    this.age = -Math.round(p.delay*rate);
    this.ph = this.mod = this.lp = this.lp2 = this.hp = this.hx = this.held = this.env = 0;
    this.skip = 0; this.seed = seed; this.noise = 0; this.index = 0;
    this.note = p.notes ? null : {at:0,hz:p.freq,seconds:p.attack+p.hold};
    this.end = Math.ceil(patchSeconds(p)*rate);
  }
  render(out, n) {
    const {p, rate} = this;
    for (let from = 0; from < n; from += 32) this.#run(out,from,Math.min(n,from+32),p,rate);
    return this.age < this.end;
  }
  #run(out, from, to, p, rate) {
    if (p.notes) while (this.index < p.notes.length && p.notes[this.index].at*rate <= this.age+16) {
      const note = p.notes[this.index++];
      this.note = {at:note.at,hz:noteHz(note.note),seconds:note.seconds};
    }
    if (!this.note) { this.age += to-from; return; }
    const t = Math.max(0,this.age/rate-this.note.at), base = this.note.hz*this.speed;
    // Everything that bends pitch or tone moves at the control rate.
    const span = p.slide ?? this.note.seconds+(p.notes ? 0 : p.decay), along = Math.min(1,t/span);
    let hz = p.to ? base*(p.to/p.freq)**along : base;
    if (p.arp) hz *= 2**(p.arp[Math.floor(t*p.arpRate)%p.arp.length]/12);
    if (p.vibrato) hz *= 2**(p.vibrato*Math.sin(TAU*p.vibratoRate*t)/12);
    const inc = Math.min(.49,hz/rate);
    const cut = p.lowpass ? 1-Math.exp(-TAU*Math.min(rate*.45,p.lowpass*((p.lowpassTo ?? p.lowpass)/p.lowpass)**along)/rate) : 0;
    const high = p.highpass ? Math.exp(-TAU*p.highpass/rate) : 0;
    const steps = p.crush ? 2**(p.crush-1) : 0, push = 1+p.drive*12, trim = 1/Math.tanh(push);
    const start = this.note.at*rate, attack = p.attack*rate, gate = this.note.seconds*rate;
    // Decay reaches -60 dB at its end. Sustain holds until the gate closes.
    const fall = 6.9/(p.decay*rate);
    for (let i = from; i < to; i++, this.age++) {
      if (this.age < 0) continue;
      const age = this.age-start;
      let e = age < attack ? age/attack : p.sustain ? p.sustain+(1-p.sustain)*Math.exp(-fall*(age-attack)) : 1;
      if (age > gate) e *= Math.exp(-fall*(age-gate));
      this.env += (e-this.env)*.12;             // retriggers do not click
      if (this.skip-- <= 0) {
        this.skip = p.downsample-1;
        let v;
        const ph = this.ph;
        if (p.wave === 'sine') v = Math.sin(TAU*ph);
        else if (p.wave === 'triangle') v = 1-4*Math.abs(ph-.5);
        else if (p.wave === 'saw') v = 2*ph-1-blep(ph,inc);
        else if (p.wave === 'square') { const q = ph < p.duty; v = (q ? 1 : -1)+blep(ph,inc)-blep((ph+1-p.duty)%1,inc)-(2*p.duty-1); }
        else if (p.wave === 'fm') { this.mod = (this.mod+inc*p.ratio)%1; v = Math.sin(TAU*ph+p.index*this.env*Math.sin(TAU*this.mod)); }
        else v = this.noise;
        if (steps) v = Math.round(v*steps)/steps;
        this.held = v;
      }
      this.ph += p.wave === 'noise' ? Math.min(1,inc*16) : inc;
      if (this.ph >= 1) {
        this.ph -= Math.floor(this.ph);
        let s = this.seed; s ^= s<<13; s ^= s>>>17; s ^= s<<5; this.seed = s;
        this.noise = (s|0)/0x80000000;
      }
      let y = this.held;
      if (cut) { this.lp += cut*(y-this.lp); this.lp2 += cut*(this.lp-this.lp2); y = this.lp2; }
      if (high) { this.hp = high*(this.hp+y-this.hx); this.hx = y; y = this.hp; }
      if (p.drive) y = Math.tanh(y*push)*trim;
      out[i] += y*this.env*p.level*.5;
    }
  }
}
function blep(ph, d) {
  if (ph < d) { const t = ph/d; return t+t-t*t-1; }
  if (ph > 1-d) { const t = (ph-1)/d; return t*t+t+t+1; }
  return 0;
}

let serial = 1;
export class SynthVoice {
  constructor(asset, rate, {speed = 1} = {}) {
    this.asset = asset; this.rate = rate; this.speed = speed;
    this.length = Math.ceil(patchSeconds(asset.patch)*rate);
    this.reset();
  }
  reset() {
    const {patch} = this.asset;
    this.age = 0;
    this.tones = (patch.layers ?? [patch]).map(p => new Tone(p,this.rate,this.speed,Math.imul(serial++,0x9e3779b1)|1));
  }
  skip(seconds) {
    let left = Math.floor(seconds*this.rate);
    if (this.asset.loop) left %= this.length;
    const scrap = new Float32Array(1024);
    for (left = Math.min(left,this.length); left > 0; left -= 1024) for (const tone of this.tones) tone.render(scrap,Math.min(1024,left));
    this.age = Math.min(this.length,Math.floor(this.asset.loop ? seconds*this.rate%this.length : seconds*this.rate));
  }
  render(left, right, n) {
    for (let at = 0; at < n;) {
      const run = Math.min(n-at,this.length-this.age), out = left.subarray(at,at+run);
      for (const tone of this.tones) tone.render(out,run);
      this.age += run; at += run;
      if (this.age < this.length) break;
      if (!this.asset.loop) { right.set(left.subarray(0,n)); return false; }
      this.reset();
    }
    right.set(left.subarray(0,n));
    return true;
  }
}

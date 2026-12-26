// The engine's core. Pure arithmetic with no host APIs, so the same code runs
// in an AudioWorklet, in Node and in an offline render.
import { SynthVoice } from './synth.js';
import { SampleVoice } from './sample.js';
import { ModuleVoice } from './tracker/player.js';
import { FmVoice } from './fm/player.js';

export const channels = ['effects','music','ambience'];
const BLOCK = 128, TAILS = 32;

const kinds = {synth:SynthVoice, sample:SampleVoice, module:ModuleVoice, fm:FmVoice};

export class Mixer {
  #left = new Float32Array(BLOCK);
  #right = new Float32Array(BLOCK);
  #buses = Object.fromEntries(channels.map(name => [name,{duck:1,l:new Float32Array(BLOCK),r:new Float32Array(BLOCK)}]));

  /** `assets` maps an ID to an entry of a bank. Data is decoded on first use. */
  constructor(assets, rate = 48000) {
    this.assets = assets;
    this.rate = rate;
    this.voices = new Map();
    this.space = new Space(rate);
    this.limiter = new Limiter(rate);
  }

  start(id, assetId, {channel = 'effects', level = 1, gain = 1, pan = 0, speed = 1, at = 0} = {}) {
    const asset = this.assets.get(assetId);
    if (!asset || this.voices.has(id)) return false;
    if (this.voices.size >= TAILS) this.#reap();
    const source = new kinds[asset.kind](asset,this.rate,{speed});
    if (at > 0) source.skip(at);
    const fadeIn = at > 0 ? Math.max(asset.fadeIn,.03) : asset.fadeIn;
    this.voices.set(id,{source, asset, channel, level, gain, pan, now:level, fade:fadeIn ? 0 : 1,
      step:fadeIn ? 1/(fadeIn*this.rate) : 0, ending:false, paused:false});
    return true;
  }
  /** Fade over the asset's own time, or `seconds`. The voice then removes itself. */
  stop(id, seconds) {
    const voice = this.voices.get(id);
    if (!voice || voice.ending) return;
    if (voice.paused && !voice.fade) { this.voices.delete(id); return; }
    voice.ending = true;
    voice.paused = false;
    voice.step = -1/(Math.max(.006,seconds ?? voice.asset.fadeOut)*this.rate);
  }
  pause(id) {
    const voice = this.voices.get(id);
    if (voice && !voice.ending) { voice.paused = true; voice.step = -1/(.012*this.rate); }
  }
  resume(id) {
    const voice = this.voices.get(id);
    if (voice?.paused) { voice.paused = false; voice.step = 1/(.012*this.rate); }
  }
  setLevel(id, level) {
    const voice = this.voices.get(id);
    if (voice) voice.level = level;
  }
  /** Forget everything at once, without a fade. */
  clear() {
    this.voices.clear();
    this.space = new Space(this.rate);
    this.limiter = new Limiter(this.rate);
  }

  #reap() {
    // Only fading tails can exceed the session's voice limit, so lose the quietest.
    let quiet;
    for (const [id,v] of this.voices) if (!quiet || v.ending > quiet[1].ending || (v.ending === quiet[1].ending && v.fade < quiet[1].fade)) quiet = [id,v];
    this.voices.delete(quiet[0]);
  }

  render(outL, outR, length = outL.length) {
    for (let from = 0; from < length; from += BLOCK) this.#block(outL,outR,from,Math.min(BLOCK,length-from));
  }

  #block(outL, outR, from, n) {
    const left = this.#left, right = this.#right, {space, rate} = this;
    let duck = 1;
    space.begin(n);
    for (const bus of Object.values(this.#buses)) { bus.l.fill(0,0,n); bus.r.fill(0,0,n); }
    for (const [id,v] of this.voices) {
      if (v.paused && !v.fade) continue;
      left.fill(0,0,n);
      right.fill(0,0,n);
      const alive = v.source.render(left,right,n), {asset} = v, bus = this.#buses[v.channel];
      if (asset.duck < 1 && !v.ending && !v.paused) duck = Math.min(duck,asset.duck);
      // Balance keeps a stereo source's image. Centre is unity on both sides.
      const p = Math.max(-1,Math.min(1,v.pan+asset.pan)), base = asset.gain*v.gain;
      const gl = base*Math.cos(Math.max(0,p)*Math.PI/2), gr = base*Math.cos(Math.max(0,-p)*Math.PI/2);
      const slew = (v.level-v.now)/n;
      for (let i = 0; i < n; i++) {
        v.now += slew;
        if (v.step) {
          v.fade += v.step;
          if (v.fade >= 1) { v.fade = 1; v.step = 0; }
          else if (v.fade <= 0) { v.fade = 0; v.step = 0; }
        }
        const g = v.now*v.fade*v.fade;
        left[i] *= g*gl; right[i] *= g*gr;
        bus.l[i] += left[i]; bus.r[i] += right[i];
      }
      v.now = v.level;
      if (asset.room || asset.echo) space.feed(left,right,n,asset.room,asset.echo);
      if (!alive || (v.ending && !v.fade)) this.voices.delete(id);
    }
    // An effect may push the music and ambience down, quickly, and let them back slowly.
    for (const name of channels) {
      const bus = this.#buses[name], target = name === 'effects' ? 1 : duck;
      const k = 1-Math.exp(-1/(rate*(target < bus.duck ? .015 : .25)));
      for (let i = 0; i < n; i++) {
        bus.duck += k*(target-bus.duck);
        space.l[i] += bus.l[i]*bus.duck;
        space.r[i] += bus.r[i]*bus.duck;
      }
    }
    space.end(n);
    this.limiter.process(space.l,space.r,outL,outR,from,n);
  }
}

/** One echo and one small feedback delay network, shared by every voice. */
class Space {
  constructor(rate) {
    this.l = new Float32Array(BLOCK); this.r = new Float32Array(BLOCK);
    this.room = new Float32Array(BLOCK); this.echoL = new Float32Array(BLOCK); this.echoR = new Float32Array(BLOCK);
    this.lines = [1687,1931,2297,2689].map(n => new Float32Array(Math.round(n*rate/44100)));
    this.at = [0,0,0,0]; this.low = [0,0,0,0];
    this.dl = new Float32Array(Math.round(rate*.33)); this.dr = new Float32Array(this.dl.length);
    this.di = 0; this.quiet = Infinity; this.rate = rate;
  }
  begin(n) { for (const b of [this.l,this.r,this.room,this.echoL,this.echoR]) b.fill(0,0,n); this.fed = false; }
  feed(left, right, n, room, echo) {
    this.fed = true;
    for (let i = 0; i < n; i++) {
      this.room[i] += (left[i]+right[i])*.5*room;
      this.echoL[i] += left[i]*echo; this.echoR[i] += right[i]*echo;
    }
  }
  end(n) {
    this.quiet = this.fed ? 0 : this.quiet+n;
    if (this.quiet > this.rate*8) return;       // the tail is long gone
    const {lines, at, low, dl, dr} = this;
    for (let i = 0; i < n; i++) {
      const a = lines[0][at[0]], b = lines[1][at[1]], c = lines[2][at[2]], d = lines[3][at[3]];
      const wet = [a,b,c,d], half = (a+b+c+d)*.5;
      for (let j = 0; j < 4; j++) {
        low[j] += .45*((wet[j]-half)-low[j]);
        lines[j][at[j]] = this.room[i]*.5+low[j]*.86+1e-20;
        if (++at[j] === lines[j].length) at[j] = 0;
      }
      const el = dl[this.di], er = dr[this.di];
      dl[this.di] = this.echoL[i]+er*.42; dr[this.di] = this.echoR[i]+el*.42;
      if (++this.di === dl.length) this.di = 0;
      this.l[i] += (a-c)*.7+el; this.r[i] += (b-d)*.7+er;
    }
  }
}

/** Look ahead 1.5 ms, so a pile-up of voices turns down instead of clipping. */
export class Limiter {
  constructor(rate, ceiling = .97) {
    this.ceiling = ceiling;
    this.size = Math.max(16,Math.round(rate*.0015));
    this.l = new Float32Array(this.size); this.r = new Float32Array(this.size);
    this.gains = new Float32Array(this.size).fill(1);
    this.sum = this.size; this.i = 0; this.t = 0; this.held = 1;
    this.queue = []; this.release = 1-Math.exp(-1/(rate*.12));
  }
  process(inL, inR, outL, outR, from, n) {
    const {size, queue, gains, ceiling} = this;
    for (let i = 0; i < n; i++, this.t++) {
      const peak = Math.max(Math.abs(inL[i]),Math.abs(inR[i])), need = peak > ceiling ? ceiling/peak : 1;
      while (queue.length && queue.at(-1)[1] >= need) queue.pop();
      queue.push([this.t,need]);
      if (queue[0][0] <= this.t-size) queue.shift();
      const floor = queue[0][1];                // the lowest gain anyone in the window needs
      this.held = Math.min(floor,this.held+(1-this.held)*this.release);
      this.sum += this.held-gains[this.i];
      gains[this.i] = this.held;
      const g = Math.min(1,this.sum/size);
      outL[from+i] = this.l[this.i]*g; outR[from+i] = this.r[this.i]*g;
      this.l[this.i] = inL[i]; this.r[this.i] = inR[i];
      if (++this.i === size) { this.i = 0; let s = 0; for (const x of gains) s += x; this.sum = s; }
    }
  }
}

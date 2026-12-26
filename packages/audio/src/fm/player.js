// Plays a song on the chip the way a game's own driver did: nine voices, shared
// out as notes arrive.
import { chipRate, Opl2 } from './opl2.js';
import { loadInstruments, loadSong } from './song.js';
import { hermite } from '../sample.js';

const slots = [0,1,2,8,9,10,16,17,18];
// Loudness by MIDI level. Half way up the scale is already most of the volume.
const curve = [[0,0],[8,13],[16,25],[24,36],[32,50],[40,63],[48,73],[56,82],[64,89],[80,101],[96,112],[112,120],[127,127]];
const loud = Uint8Array.from({length:128},(_,n) => { const i = curve.findIndex(p => p[0] >= n), [x,y] = curve[i], [a,b] = curve[Math.max(0,i-1)]; return x === a ? y : Math.round(b+(y-b)*(n-a)/(x-a)); });

const loaded = new WeakMap();
export function songOf(asset) {
  let made = loaded.get(asset);
  if (!made) loaded.set(asset,made = {song:loadSong(asset.data.subarray(0,asset.split)),instruments:loadInstruments(asset.data.subarray(asset.split))});
  return made;
}

export class FmPlayer {
  constructor({song, instruments}, rate, {loop = false, voices = 9} = {}) {
    this.song = song; this.instruments = instruments; this.loop = loop;
    // Eighteen voices, as on a Sound Blaster 16, are two of these chips side by side.
    this.chips = Array.from({length:Math.ceil(voices/9)},() => new Opl2()); this.step = chipRate/rate; this.rate = rate;
    this.block = new Float32Array(64);
    this.reset();
  }
  reset() {
    for (const chip of this.chips) { chip.reset(); chip.write(1,32); }
    this.channels = Array.from({length:16},() => ({program:0,volume:100,expression:127,bend:0,hold:false}));
    this.voices = this.chips.flatMap(chip => slots.map((slot,i) => ({chip,slot,i,on:false,age:0,ch:-1,note:0,held:false,second:false,voice:null})));
    this.index = 0; this.time = 0; this.serial = 0; this.used = 64; this.frac = 0; this.recent = [0,0,0,0]; this.ended = false;
  }
  // --- Notes -----------------------------------------------------------
  #off(v) { if (v.on) { v.chip.write(0xb0+v.i,v.pitch>>8&31); v.on = false; v.held = false; v.age = ++this.serial; } }
  #pitch(v) {
    const {bend} = this.channels[v.ch], hz = 440*2**((v.key+bend-69)/12);
    let block = 0, f = hz*2**20/chipRate;
    while (f >= 1023.5 && block < 7) { f /= 2; block++; }
    v.pitch = Math.min(1023,Math.round(f))|block<<10;
    v.chip.write(0xa0+v.i,v.pitch&255);
    v.chip.write(0xb0+v.i,v.pitch>>8|(v.on ? 32 : 0));
  }
  #level(v) {
    const {mod, car, link} = v.voice, ch = this.channels[v.ch], whole = loud[v.velocity]*loud[ch.volume]*loud[ch.expression]/(127*127);
    // Each level step is 0.75 dB. Quiet by scaling what is left above silence.
    const set = (op,o) => v.chip.write(0x40+v.slot+o,op.level&0xc0|63-Math.round((63-(op.level&63))*whole/127));
    set(car,3);
    if (link&1) set(mod,0); else v.chip.write(0x40+v.slot,mod.level);
  }
  #claim(second) {
    const free = this.voices.filter(v => !v.on).sort((a,b) => a.age-b.age)[0];
    if (free || second) return free;            // a doubled voice never takes a note away
    const spare = this.voices.filter(v => v.second)[0] ?? this.voices.reduce((a,b) => a.age <= b.age ? a : b);
    this.#off(spare);
    return spare;
  }
  #on(e) {
    const ch = this.channels[e.ch], instrument = this.instruments.find(ch.program,e.drum,e.a);
    if (!instrument) return;
    this.#release(e.ch,e.a,true);
    instrument.voices.forEach((voice,n) => {
      const v = this.#claim(n > 0);
      if (!v) return;
      let key = instrument.fixed >= 0 ? instrument.fixed : e.drum ? 60 : e.a+voice.offset;
      while (key < 0) key += 12; while (key > 95 && instrument.fixed < 0) key -= 12;
      Object.assign(v,{ch:e.ch,note:e.a,velocity:e.b,voice,second:n > 0,key:key+(n ? instrument.fine : 0),age:++this.serial,held:false});
      const {chip} = v;
      [voice.mod,voice.car].forEach((op,o) => { const s = v.slot+o*3; chip.write(0x20+s,op.mode); chip.write(0x60+s,op.speed); chip.write(0x80+s,op.hold); chip.write(0xe0+s,op.form); });
      chip.write(0xc0+v.i,voice.link);
      this.#level(v);
      v.on = true;
      this.#pitch(v);
    });
  }
  #release(ch, note, now) { for (const v of this.voices) if (v.on && v.ch === ch && v.note === note) if (this.channels[ch].hold && !now) v.held = true; else this.#off(v); }
  #event(e) {
    const ch = this.channels[e.ch], mine = f => { for (const v of this.voices) if (v.on && v.ch === e.ch) f(v); };
    switch (e.type) {
      case 'on': this.#on(e); break;
      case 'off': this.#release(e.ch,e.a,false); break;
      case 'program': ch.program = e.a; break;
      case 'volume': ch.volume = e.a; mine(v => this.#level(v)); break;
      case 'expression': ch.expression = e.a; mine(v => this.#level(v)); break;
      case 'bend': ch.bend = e.a; mine(v => this.#pitch(v)); break;
      case 'hold': ch.hold = e.a >= 64; if (!ch.hold) mine(v => { if (v.held) this.#off(v); }); break;
      case 'silence': mine(v => this.#off(v)); break;
      case 'reset': ch.bend = 0; ch.expression = 127; ch.hold = false; mine(v => { this.#pitch(v); this.#level(v); }); break;
    }
  }

  // --- Time ------------------------------------------------------------
  /** Fire what is due and move on by one short block of chip samples. */
  #advance(sound) {
    const {events, seconds, loopAt} = this.song;
    while (this.index < events.length && events[this.index].at <= this.time) this.#event(events[this.index++]);
    if (this.time >= seconds) {
      if (this.loop) {
        for (const v of this.voices) this.#off(v);
        this.time = loopAt+(this.time-seconds);
        this.index = events.findIndex(e => e.at >= loopAt);
        if (this.index < 0) this.index = events.length;
        while (this.index < events.length && events[this.index].at <= this.time) this.#event(events[this.index++]);
      } else if (!this.ended) { for (const v of this.voices) this.#off(v); this.ended = true; }
    }
    const next = Math.min(events[this.index]?.at ?? Infinity,this.ended ? Infinity : seconds);
    this.fill = Math.max(1,Math.min(64,Math.ceil((next-this.time)*chipRate)));
    this.block.fill(0);
    if (sound) for (const chip of this.chips) chip.render(this.block,this.fill);
    this.time += this.fill/chipRate;
  }
  render(left, right, n) {
    const r = this.recent;
    for (let i = 0; i < n; i++) {
      while (this.frac >= 1) {
        if (this.used >= (this.fill ?? 0)) { if (this.ended && this.chips.every(chip => chip.quiet)) return false; this.#advance(true); this.used = 0; }
        r[0] = r[1]; r[1] = r[2]; r[2] = r[3]; r[3] = this.block[this.used++];
        this.frac--;
      }
      const y = hermite(r[0],r[1],r[2],r[3],this.frac)*1.4;
      left[i] += y; right[i] += y;
      this.frac += this.step;
    }
    return true;
  }
  /** Reach a moment by running the last stretch and only the settings before it. */
  skip(seconds) {
    const {song} = this;
    if (this.loop && seconds >= song.seconds) seconds = song.loopAt+(seconds-song.loopAt)%(song.seconds-song.loopAt || 1);
    const from = Math.max(0,seconds-4);
    for (; this.index < song.events.length && song.events[this.index].at < from; this.index++) { const e = song.events[this.index]; if (e.type !== 'on' && e.type !== 'off') this.#event(e); }
    this.time = from;
    while (this.time < seconds && !this.ended) this.#advance(true);
    this.used = this.fill ?? 64;                // the next sample starts a new block
  }
}
export class FmVoice {
  constructor(asset, rate, {speed = 1} = {}) {
    // Tempo and pitch move together, as with every other sound.
    this.player = new FmPlayer(songOf(asset),rate/speed,{loop:asset.loop,voices:asset.voices});
  }
  skip(seconds) { this.player.skip(seconds); }
  render(left, right, n) { return this.player.render(left,right,n); }
}

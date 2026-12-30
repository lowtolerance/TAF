// One player for every format. It works a tick at a time, as the trackers did,
// and mixes between ticks. Quirks that differ by format are marked with it.
import { hermite } from '../sample.js';
import { CUT, OFF, charge, loadModule, s3mSpecial, trackerBudget } from './load.js';

const loaded = new WeakMap();
export function moduleOf(asset, budget) {
  let module = loaded.get(asset);
  if (!module) loaded.set(asset,module = loadModule(asset.data,budget));
  return module;
}
const clamp = (n,low,high) => n < low ? low : n > high ? high : n;

// Offset of a 64-step waveform. Vibrato and tremolo share it.
function wave(type, pos) {
  pos &= 63;
  if ((type&3) === 1) return 1-pos/32;                        // ramp down
  if ((type&3) >= 2) return pos < 32 ? 1 : -1;
  return Math.sin(pos*Math.PI/32);
}

class Channel {
  constructor(pan) {
    Object.assign(this,{inst:0, sample:null, instrument:null, active:false, pos:0, step:0, period:0, target:0, note:0,
      volume:0, pan, home:pan, fine:0, held:true, fade:32768, volTick:0, panTick:0, autoPos:0, autoAge:0,
      vibPos:0, vibSpeed:0, vibDepth:0, vibWave:0, tremPos:0, tremSpeed:0, tremDepth:0, tremWave:0,
      toneSpeed:0, offset:0, loopRow:0, loops:0, tremorAt:0, retrigAt:0, bend:0, swell:0, arp:0, mute:false,
      memory:{}, last:0, cell:null, fx:'', arg:0, l:0, r:0, toL:0, toR:0, ghost:null});
  }
}

export class ModulePlayer {
  constructor(module, rate, {loop = true, separation = module.mix} = {}) {
    this.module = module; this.rate = rate; this.loop = loop; this.separation = separation;
    this.unit = module.tuning === 'mod' ? 1 : 4;               // period units per slide step
    this.s3m = module.format === 'S3M'; this.xm = module.format === 'XM';
    this.reset();
  }
  reset() {
    const {module} = this;
    this.channels = module.pans.map(pan => new Channel(pan));
    this.order = 0; this.row = 0; this.tick = 0; this.speed = module.speed; this.tempo = module.tempo; this.global = module.global;
    this.left = 0; this.carry = 0; this.ended = false; this.seen = new Set();
    this.elapsed = 0; this.pending = false; this.hold = false;
  }
  /** Where the song is. Rows are what a visual should follow. */
  get position() { return {order:this.order, pattern:this.module.orders[this.order], row:this.row, tick:this.tick}; }

  period(note, sample) {
    const n = note-1+sample.relative;
    if (this.module.tuning === 'linear') return 7680-n*64-sample.fine/2;
    return 27392*2**(-(n+sample.fine/128)/12);
  }
  hz(period) {
    const {tuning} = this.module;
    if (tuning === 'mod') return 3546895/period;
    if (tuning === 'linear') return 8363*2**((4608-period)/768);
    return 8363*1712/period;
  }
  #limit(period) {
    const {tuning, limits} = this.module;
    if (tuning === 'mod') return limits ? clamp(period,113,856) : clamp(period,28,3424);
    return tuning === 'linear' ? clamp(period,1,31999) : clamp(period,64,32767);
  }
  #shift(period, semitones) { return this.module.tuning === 'linear' ? period-semitones*64 : period*2**(-semitones/12); }

  // --- One row ---------------------------------------------------------
  #startRow() {
    const {module} = this, key = this.order*1024+this.row;
    // A repeated row ends the song unless a pattern loop brought us back.
    if (this.seen.has(key)) {
      this.seen.clear();
      if (!this.loop) { this.ended = true; return; }
    }
    this.seen.add(key);
    this.jump = null; this.loopTo = -1; this.delay = 0;
    const cells = module.patterns[module.orders[this.order]][this.row];
    this.channels.forEach((ch,i) => {
      const cell = cells[i];
      ch.cell = cell; ch.fx = cell?.fx ?? ''; ch.arg = cell?.arg ?? 0;
      if (this.s3m && ch.fx) {
        if (ch.arg) ch.last = ch.arg;
        // ScreamTracker keeps one last value for most of its effects.
        else if (/^(sVol|sDown|sUp|sTremor|sArp|sVibVol|sToneVol|sMulti|trem|sSpecial)$/.test(ch.fx)) ch.arg = ch.last;
        if (ch.fx === 'sSpecial') { ch.fx = s3mSpecial[ch.arg>>4]; ch.arg &= 15; }
      }
      ch.bend = 0;
      ch.swell = 0; ch.arp = 0;
      if (!this.xm) ch.mute = false;
      if (cell && !(ch.fx === 'delay' && ch.arg)) this.#trigger(ch,cell);
      if (cell) this.#firstTick(ch,cell);
      // ProTracker rests both waves on the first tick. The others hold them there.
      if (module.tuning !== 'mod') {
        if (/^(vib|vibVol|sVibVol|fineVib)$/.test(ch.fx) || cell?.vfx === 'vib') this.#vibrato(ch,ch.fx === 'fineVib' ? .5 : 2,false);
        if (ch.fx === 'trem') this.#tremolo(ch,false);
      }
    });
  }

  #memory(ch, name, arg) { return arg ? ch.memory[name] = arg : ch.memory[name] ?? 0; }

  #trigger(ch, cell) {
    const {module} = this, {note} = cell, tone = ['tone','toneVol','sToneVol'].includes(ch.fx) || cell.vfx === 'tone';
    if (cell.inst || cell.vol >= 0) ch.mute = false;
    if (cell.inst) {
      ch.inst = cell.inst;
      const instrument = module.instruments[cell.inst];
      const key = note && note < CUT ? note : ch.note;
      const sample = instrument?.samples[instrument.map?.[key-1] ?? 0] ?? instrument?.samples[0];
      if (sample) {
        ch.volume = sample.volume;
        if (sample.pan !== null) ch.pan = sample.pan;
        if (module.tuning === 'mod') ch.fine = sample.fine;
      }
      if (note !== OFF) { ch.held = true; ch.fade = 32768; ch.volTick = ch.panTick = 0; ch.autoAge = 0; }
    }
    if (note === OFF) this.#keyOff(ch);
    else if (note === CUT) { ch.volume = 0; ch.active = false; }
    else if (note || cell.period) {
      const instrument = module.instruments[ch.inst], sample = instrument?.samples[instrument.map ? instrument.map[note-1] ?? 0 : 0];
      if (!sample || !sample.length) { ch.active = false; if (note) ch.note = note; }
      else {
        const period = cell.period ? Math.round(cell.period*2**(-(ch.fx === 'finetune' ? ch.arg<<28>>28 : ch.fine)/96)) : this.period(note,ch.fx === 'finetune' && this.xm ? {...sample,fine:(ch.arg-8)*16} : sample);
        ch.target = period;
        if (tone && ch.active) { ch.note = note; }
        else {
          this.#ghost(ch);
          Object.assign(ch,{note, period, instrument, sample, pos:0, active:true, retrigAt:0});
          if (!cell.inst && this.xm) { ch.held = true; ch.fade = 32768; ch.volTick = ch.panTick = 0; ch.autoAge = 0; }
          if (!(ch.vibWave&4)) ch.vibPos = 0;
          if (!(ch.tremWave&4)) ch.tremPos = 0;
          ch.autoPos = 0;
          if (ch.fx === 'offset') this.#offset(ch);
        }
      }
    }
    if (cell.vol >= 0) ch.volume = cell.vol;
  }
  #offset(ch) {
    if (ch.arg) ch.offset = ch.arg;
    const at = ch.offset*256;
    if (at >= ch.sample.length) { if (ch.sample.loop >= 0 && !this.xm) ch.pos = ch.sample.loop; else ch.active = false; }
    else ch.pos = at;
  }
  // The old note fades for a moment under the new one, so it cannot click.
  #ghost(ch) { if (ch.active && ch.l+ch.r > 1e-4) ch.ghost = {sample:ch.sample,pos:ch.pos,step:ch.step,l:ch.l,r:ch.r,left:Math.round(this.rate*.003)}; }
  #keyOff(ch) {
    ch.held = false;
    if (!ch.instrument?.volume) ch.volume = 0;
  }

  #firstTick(ch, cell) {
    const {arg} = ch, high = arg>>4, low = arg&15, {unit} = this;
    switch (ch.fx) {
      case 'vol': ch.volume = Math.min(64,arg); break;
      case 'speed': if (arg) this.speed = arg; break;
      case 'tempo': if (arg >= 32) this.tempo = arg; break;
      case 'jump': this.jump = {order:arg,row:this.jump?.broke ? this.jump.row : 0}; break;
      case 'break': this.jump = {order:this.jump?.order ?? this.order+1,row:high*10+low,broke:true}; break;
      case 'loop':
        if (!arg) ch.loopRow = this.row;
        else if (!ch.loops) { ch.loops = arg; this.loopTo = ch.loopRow; }
        else if (--ch.loops) this.loopTo = ch.loopRow;
        else if (this.s3m) ch.loopRow = this.row+1;
        break;
      case 'patternDelay': this.delay ||= arg; break;
      case 'vibWave': ch.vibWave = arg; break;
      case 'tremWave': ch.tremWave = arg; break;
      case 'pan': ch.pan = arg; break;
      case 'pan16': ch.pan = arg*17; break;
      case 'panX': if (arg <= 128) ch.pan = Math.min(255,arg*2); break;
      case 'global': if (arg <= 64 || !this.s3m) this.global = Math.min(64,arg); break;
      case 'tone': if (arg) ch.toneSpeed = arg; break;
      case 'vib': case 'fineVib': if (high) ch.vibSpeed = high; if (low) ch.vibDepth = low; break;
      case 'trem': if (high) ch.tremSpeed = high; if (low) ch.tremDepth = low; break;
      case 'fineUp': ch.period = this.#limit(ch.period-(this.xm ? this.#memory(ch,'fineUp',arg) : arg)*unit); break;
      case 'fineDown': ch.period = this.#limit(ch.period+(this.xm ? this.#memory(ch,'fineDown',arg) : arg)*unit); break;
      case 'xfineUp': ch.period = this.#limit(ch.period-this.#memory(ch,'xfineUp',arg)); break;
      case 'xfineDown': ch.period = this.#limit(ch.period+this.#memory(ch,'xfineDown',arg)); break;
      case 'fineVolUp': ch.volume = Math.min(64,ch.volume+(this.xm ? this.#memory(ch,'fineVolUp',arg) : arg)); break;
      case 'fineVolDown': ch.volume = Math.max(0,ch.volume-(this.xm ? this.#memory(ch,'fineVolDown',arg) : arg)); break;
      case 'envelope': ch.volTick = arg; ch.panTick = arg; break;
      case 'keyOff': if (!arg) this.#keyOff(ch); break;
      case 'multi': case 'sMulti':
        if (this.xm) { if (high) ch.memory.multiVol = high; if (low) ch.memory.multiEvery = low; }
        break;
      case 'sUp': case 'sDown': {
        const way = ch.fx === 'sUp' ? -1 : 1;
        if (arg >= 0xf0) ch.period = this.#limit(ch.period+way*low*4);
        else if (arg >= 0xe0) ch.period = this.#limit(ch.period+way*low);
        break;
      }
      case 'sVol': case 'sVibVol': case 'sToneVol':
        if (low === 15 && high) ch.volume = Math.min(64,ch.volume+high);
        else if (high === 15 && low) ch.volume = Math.max(0,ch.volume-low);
        else if (this.module.fast) this.#s3mSlide(ch);
        break;
    }
    if (cell.vfx) {
      const n = cell.varg;
      switch (cell.vfx) {
        case 'fineVolDown': ch.volume = Math.max(0,ch.volume-n); break;
        case 'fineVolUp': ch.volume = Math.min(64,ch.volume+n); break;
        case 'vibSpeed': if (n) ch.vibSpeed = n; break;
        case 'vib': if (n) ch.vibDepth = n; break;
        case 'pan16': ch.pan = n*17; break;
        case 'tone': if (n) ch.toneSpeed = n; break;
      }
    }
  }
  #s3mSlide(ch) {
    const high = ch.arg>>4, low = ch.arg&15;
    if (low === 15 && high || high === 15 && low) return;
    if (low) ch.volume = Math.max(0,ch.volume-low); else ch.volume = Math.min(64,ch.volume+high);
  }

  // --- Later ticks -----------------------------------------------------
  #laterTick(ch) {
    const {arg, cell} = ch, high = arg>>4, low = arg&15, {unit, tick} = this;
    switch (ch.fx) {
      case 'arp': if (arg) ch.arp = [0,high,low][(this.xm ? this.speed-tick : tick)%3]; break; // FastTracker counts down
      case 'sArp': ch.arp = [0,high,low][tick%3]; break;
      case 'up': ch.period = this.#limit(ch.period-(this.xm ? this.#memory(ch,'up',arg) : arg)*unit); break;
      case 'down': ch.period = this.#limit(ch.period+(this.xm ? this.#memory(ch,'down',arg) : arg)*unit); break;
      case 'sUp': if (arg < 0xe0) ch.period = this.#limit(ch.period-arg*4); break;
      case 'sDown': if (arg < 0xe0) ch.period = this.#limit(ch.period+arg*4); break;
      case 'tone': this.#tone(ch); break;
      case 'vib': this.#vibrato(ch,2); break;
      case 'fineVib': this.#vibrato(ch,.5); break;
      case 'toneVol': this.#tone(ch); this.#slide(ch,arg); break;
      case 'vibVol': this.#vibrato(ch,2); this.#slide(ch,arg); break;
      case 'sToneVol': this.#tone(ch); this.#s3mSlide(ch); break;
      case 'sVibVol': this.#vibrato(ch,2); this.#s3mSlide(ch); break;
      case 'sVol': this.#s3mSlide(ch); break;
      case 'trem': this.#tremolo(ch); break;
      case 'volSlide': this.#slide(ch,arg); break;
      case 'globalSlide': { const n = this.#memory(ch,'global',arg); this.global = clamp(this.global+(n>>4 ? n>>4 : -(n&15)),0,64); break; }
      case 'panSlide': { const n = this.#memory(ch,'panSlide',arg); ch.pan = clamp(ch.pan+(n>>4 ? n>>4 : -(n&15)),0,255); break; }
      case 'cut': if (tick === arg) { ch.volume = 0; } break;
      case 'delay': if (tick === arg && cell) { this.#trigger(ch,cell); } break;
      case 'retrig': if (arg && tick%arg === 0) this.#retrigger(ch); break;
      case 'keyOff': if (tick === arg) this.#keyOff(ch); break;
    }
    if (cell?.vfx) {
      const n = cell.varg;
      switch (cell.vfx) {
        case 'volDown': ch.volume = Math.max(0,ch.volume-n); break;
        case 'volUp': ch.volume = Math.min(64,ch.volume+n); break;
        case 'vib': this.#vibrato(ch,2); break;
        case 'panLeft': ch.pan = Math.max(0,ch.pan-n); break;
        case 'panRight': ch.pan = Math.min(255,ch.pan+n); break;
        case 'tone': if (!['tone','toneVol'].includes(ch.fx)) this.#tone(ch); break;
      }
    }
  }
  // These two count across rows, so they run on every tick.
  #everyTick(ch) {
    const {arg} = ch;
    if (ch.fx === 'multi' || ch.fx === 'sMulti') {
      const every = this.xm ? ch.memory.multiEvery ?? 0 : arg&15, change = this.xm ? ch.memory.multiVol ?? 0 : arg>>4;
      if (every && ++ch.retrigAt >= every+(this.tick === 0 && ch.cell?.note ? 1 : 0)) {
        ch.retrigAt = 0;
        const v = ch.volume;
        ch.volume = clamp([v,v-1,v-2,v-4,v-8,v-16,v*2/3,v/2,v,v+1,v+2,v+4,v+8,v+16,v*3/2,v*2][change],0,64)|0;
        this.#retrigger(ch);
      }
    }
    if (ch.fx === 'sTremor' || ch.fx === 'tremor' && this.tick) {
      const n = this.xm ? this.#memory(ch,'tremor',arg) : arg, on = (n>>4)+1, off = (n&15)+1;
      ch.mute = ch.tremorAt%(on+off) >= on;
      ch.tremorAt++;
    }
  }
  #retrigger(ch) { if (ch.sample) { this.#ghost(ch); ch.pos = 0; ch.active = true; } }
  #slide(ch, arg) {
    if (this.xm) arg = this.#memory(ch,'volSlide',arg);
    ch.volume = clamp(ch.volume+(arg>>4 ? arg>>4 : -(arg&15)),0,64);
  }
  #tone(ch) {
    if (!ch.target || !ch.period) return;
    const n = ch.toneSpeed*this.unit;
    ch.period = ch.period < ch.target ? Math.min(ch.target,ch.period+n) : Math.max(ch.target,ch.period-n);
  }
  #vibrato(ch, scale, move = true) {
    ch.bend = wave(ch.vibWave,ch.vibPos)*ch.vibDepth*scale*this.unit;
    if (move) ch.vibPos += ch.vibSpeed;
  }
  #tremolo(ch, move = true) {
    ch.swell = wave(ch.tremWave,ch.tremPos)*ch.tremDepth*(this.s3m ? 2 : 4);
    if (move) ch.tremPos += ch.tremSpeed;
  }

  // --- Envelopes and the mix -------------------------------------------
  #envelope(env, tick, held) {
    const {points} = env;
    let i = 0;
    while (i < points.length-1 && points[i+1][0] <= tick) i++;
    const [x,y] = points[i], after = points[i+1];
    const value = after && after[0] > x ? y+(after[1]-y)*clamp((tick-x)/(after[0]-x),0,1) : y;
    let next = tick+1;
    if (held && env.sustain >= 0 && env.sustain < points.length && tick === points[env.sustain][0]) next = tick;
    else if (env.loop && points[env.loop[1]] && next >= points[env.loop[1]][0] && !(env.sustain === env.loop[1] && !held)) next = points[env.loop[0]][0];
    return [value,Math.min(next,points.at(-1)[0]+1)];
  }

  #settle(ch) {
    if (!ch.active) { ch.toL = ch.toR = 0; return; }
    const {instrument} = ch;
    let volume = clamp(ch.volume+ch.swell,0,64)/64*this.global/64, pan = ch.pan, bend = ch.bend;
    if (instrument.volume) {
      const [value,next] = this.#envelope(instrument.volume,ch.volTick,ch.held);
      volume *= value/64; ch.volTick = next;
    }
    if (!ch.held && instrument.map) {
      volume *= ch.fade/32768;
      ch.fade = Math.max(0,ch.fade-instrument.fadeout);
      if (!ch.fade) { ch.active = false; ch.toL = ch.toR = 0; this.#ghost(ch); return; }
    }
    if (instrument.panning) {
      const [value,next] = this.#envelope(instrument.panning,ch.panTick,ch.held);
      pan += (value-32)*(128-Math.abs(pan-128))/32; ch.panTick = next;
    }
    if (instrument.vibrato?.depth) {
      const {type, sweep, depth, rate} = instrument.vibrato, phase = ch.autoPos&255;
      const shape = type === 1 ? (phase < 128 ? 1 : -1) : type === 2 ? ((phase+128&255)-128)/128 : type === 3 ? -((phase+128&255)-128)/128 : Math.sin(phase*Math.PI/128);
      bend += -shape*depth*(sweep ? Math.min(1,ch.autoAge/sweep) : 1);
      ch.autoPos += rate; if (ch.held) ch.autoAge++;
    }
    if (ch.mute) volume = 0;
    let period = ch.period+bend;
    if (ch.arp) period = this.#shift(period,ch.arp);
    ch.step = this.hz(Math.max(1,period))/this.rate;
    const place = (clamp(pan,0,255)-127.5)/127.5*(this.xm ? 1 : this.separation*(this.s3m ? 1.6 : 1));
    ch.toL = volume*Math.sqrt((1-clamp(place,-1,1))/2); ch.toR = volume*Math.sqrt((1+clamp(place,-1,1))/2);
  }

  #advance() {
    if (this.tick === 0) {
      this.#startRow();
      if (this.ended) return;
    } else for (const ch of this.channels) this.#laterTick(ch);
    for (const ch of this.channels) { this.#everyTick(ch); this.#settle(ch); }
    this.elapsed += 2.5/this.tempo;
    this.carry += this.rate*2.5/this.tempo;
    this.left = Math.floor(this.carry);
    this.carry -= this.left;
    this.pending = true;
  }
  #nextTick() {
    if (++this.tick < this.speed) return;
    this.tick = 0;
    if (this.delay) { this.delay--; this.tick = 0; this.hold = true; return; }
    const {orders, patterns} = this.module, was = this.order;
    if (this.loopTo >= 0 && this.loopTo <= this.row) {
      for (let r = this.loopTo; r <= this.row; r++) this.seen.delete(this.order*1024+r);
      this.row = this.loopTo;
      return;
    }
    if (this.jump) { this.order = this.jump.order; this.row = this.jump.row; }
    else if (++this.row >= patterns[orders[this.order]].length) { this.order++; this.row = 0; }
    if (this.order >= orders.length) {
      this.order = this.module.restart;
      this.row = Math.min(this.row,patterns[orders[this.order]].length-1);
      if (!this.loop) { this.ended = true; return; }
    }
    if (this.order !== was) for (const ch of this.channels) { ch.loopRow = 0; ch.loops = 0; }
    if (this.row >= patterns[orders[this.order]].length) this.row = 0;
  }
  // The tempo, speed, row delay and jumps are all decided on the first
  // tick. Build the visual timeline without mixing samples or simulating
  // envelopes through thousands of intervening ticks.
  scanRow() {
    this.#startRow();
    if (this.ended) return 0;
    const duration = (1+this.delay)*this.speed*2.5/this.tempo;
    this.delay = 0;
    this.tick = this.speed-1;
    this.#nextTick();
    return duration;
  }

  /** One tick. A delayed row runs its later ticks again without new notes. */
  #tickOnce() {
    if (this.pending) this.#nextTick();
    if (this.ended) return;
    if (this.hold) {
      this.hold = false;
      for (const ch of this.channels) { this.#laterTick(ch); this.#settle(ch); }
      this.elapsed += 2.5/this.tempo;
      this.carry += this.rate*2.5/this.tempo; this.left = Math.floor(this.carry); this.carry -= this.left;
    } else this.#advance();
  }

  render(left, right, n) {
    for (let at = 0; at < n;) {
      if (!this.left) { this.#tickOnce(); if (this.ended) return false; }
      const run = Math.min(this.left,n-at);
      for (const ch of this.channels) this.#mix(ch,left,right,at,run);
      at += run; this.left -= run;
    }
    return true;
  }
  /** Run the song without making sound. */
  skip(seconds) {
    for (let n = Math.floor(seconds*this.rate); n > 0;) {
      if (!this.left) { this.#tickOnce(); if (this.ended) return; }
      const run = Math.min(this.left,n);
      for (const ch of this.channels) if (ch.active) {
        const s = ch.sample;
        ch.pos += ch.step*run;
        if (s.loop >= 0) { if (ch.pos >= s.end) ch.pos = s.loop+(ch.pos-s.loop)%(s.end-s.loop); }
        else if (ch.pos >= s.length) ch.active = false;
        ch.ghost = null;
      }
      n -= run; this.left -= run;
    }
  }
  #mix(ch, left, right, from, n) {
    const {ghost} = ch;
    if (ghost) {
      const run = Math.min(n,ghost.left), {data, loop, end, length} = ghost.sample, total = this.rate*.003;
      for (let i = 0; i < run; i++) {
        if (ghost.pos >= (loop >= 0 ? end : length)) { if (loop < 0) { ghost.left = 0; break; } ghost.pos = loop+(ghost.pos-loop)%(end-loop); }
        const k = Math.floor(ghost.pos), y = hermite(data[k],data[k+1],data[k+2],data[k+3],ghost.pos-k)*(ghost.left-i)/total;
        left[from+i] += y*ghost.l*.5; right[from+i] += y*ghost.r*.5;
        ghost.pos += ghost.step;
      }
      ghost.left -= run;
      if (ghost.left <= 0) ch.ghost = null;
    }
    if (!ch.active) { ch.l = ch.toL; ch.r = ch.toR; return; }
    if (ch.l+ch.r+ch.toL+ch.toR < 1e-6) {
      ch.pos += ch.step*n;
      const s = ch.sample;
      if (s.loop >= 0) { if (ch.pos >= s.end) ch.pos = s.loop+(ch.pos-s.loop)%(s.end-s.loop); } else if (ch.pos >= s.length) ch.active = false;
      return;
    }
    const {data, loop, end, length} = ch.sample, {step, toL, toR} = ch, stop = loop >= 0 ? end : length, glide = 1-Math.exp(-1/(this.rate*.0012));
    let {pos, l, r} = ch;
    for (let i = from; i < from+n; i++) {
      if (pos >= stop) {
        if (loop < 0) { ch.active = false; break; }
        pos = loop+(pos-loop)%(end-loop);
      }
      const k = Math.floor(pos), y = hermite(data[k],data[k+1],data[k+2],data[k+3],pos-k)*.5;
      l += glide*(toL-l); r += glide*(toR-r);
      left[i] += y*l; right[i] += y*r;
      pos += step;
    }
    ch.pos = pos; ch.l = l; ch.r = r;
  }
}

/** When every row plays, up to the end or the first row that comes round again. */
const timelines = new WeakMap();
export function moduleTimeline(module, budget = trackerBudget()) {
  let line = timelines.get(module);
  if (line) return line;
  const player = new ModulePlayer(module,1000,{loop:false}), rows = [];
  let seconds = 0;
  while (!player.ended) {
    const {order,row} = player;
    charge(budget,'playedCells',module.channels);
    const duration = player.scanRow();
    if (!duration) break;
    rows.push([seconds,order,row]);
    seconds += duration;
    if (seconds > 3600+1e-6) throw new Error('Tracker module exceeds one hour');
  }
  const back = rows.find(([,o,r]) => o === player.order && r === player.row);
  line = {rows,seconds,loopAt:back?.[0] ?? 0};
  timelines.set(module,line);
  return line;
}

function loopTime(seconds, end, start) {
  // A sum of tracker ticks can be a few ulps longer than the exact
  // boundary. Use the same tolerance as the visual row lookup.
  if (seconds < end-1e-6) return seconds;
  const offset = Math.max(0,seconds-end)%(end-start);
  return offset >= end-start-1e-6 ? start : start+offset;
}

/** The order, pattern and row sounding `seconds` into a song that loops. */
export function modulePosition(module, seconds) {
  const {rows, seconds:end, loopAt} = moduleTimeline(module);
  seconds = loopTime(seconds,end,loopAt);
  let low = 0, high = rows.length-1;
  while (low < high) { const mid = low+high+1>>1; if (rows[mid][0] <= seconds+1e-6) low = mid; else high = mid-1; }
  const [,order,row] = rows[low];
  const pattern = module.orders[order];
  // The instrument struck on each channel, or zero. Enough to light a meter.
  return {order,row,pattern,hits:module.patterns[pattern][row].map(c => c && c.note !== OFF && c.note !== CUT && (c.note || c.period) ? c.inst || -1 : 0)};
}

export class ModuleVoice {
  constructor(asset, rate, {speed = 1} = {}) {
    if (!Number.isFinite(speed) || speed < .25 || speed > 4) throw new RangeError('Invalid module playback speed');
    this.asset = asset;
    this.speed = speed;
    this.player = new ModulePlayer(moduleOf(asset),rate/speed,{loop:asset.loop,...asset.separation !== undefined && {separation:asset.separation}});
  }
  get position() { return this.player.position; }
  skip(seconds) {
    // 'at' is wall time. Apply speed once and discard completed loops so
    // joining a running song cannot require hours of catch-up work.
    const {loop, seconds:end, loopAt = 0} = this.asset;
    const at = seconds*this.speed;
    this.player.skip(loop ? loopTime(at,end,loopAt) : Math.min(at,end));
  }
  render(left, right, n) { return this.player.render(left,right,n); }
}

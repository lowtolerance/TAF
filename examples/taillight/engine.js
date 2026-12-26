// Taillight's synth and sequencer. Pure arithmetic with no host APIs, so the
// same file renders WAVs in Node and streams audio in a browser.
export const OFF = 1;                       // a note cell that damps the string
export const CHANNELS = 8;
const TAU = Math.PI*2;

export const KINDS = ['pluck','bow','kick','snare','hat'];
// Every knob is 0..1 so the instrument editor can treat them alike.
export const KNOBS = [
  ['decay','Ring'], ['bright','Bright'], ['pick','Pick pos'], ['drive','Drive'],
  ['level','Level'], ['pan','Pan'], ['echo','Echo'], ['room','Room'],
];

export const rowSeconds = song => 60/song.bpm/4;
export const freq = n => 440*2**((n-69)/12);

/** Where playback is after `t` seconds. Shared by every audio backend. */
export function locate(song, from, t) {
  const step = rowSeconds(song);
  let row = from.row + Math.floor(t/step);
  const frac = t/step - Math.floor(t/step);
  const rowsAt = i => song.patterns[song.order[i].p].rows;
  if (from.loop === 'pattern') {
    const n = rowsAt(from.order);
    return {order:from.order, row:row%n, frac, count:row};
  }
  const total = song.order.reduce((sum,_,i) => sum+rowsAt(i), 0);
  const count = row;
  let order = from.order;
  for (let i = 0; i < order; i++) row += rowsAt(i);
  row %= total;
  for (order = 0; row >= rowsAt(order); order++) row -= rowsAt(order);
  return {order, row, frac, count};
}

let seed = 0x2f6e2b1;
function noise() {
  seed ^= seed<<13; seed ^= seed>>>17; seed ^= seed<<5;
  return (seed|0)/0x80000000;
}

class Voice {
  constructor(sr) {
    this.sr = sr;
    this.buf = new Float32Array(Math.ceil(sr/24)+8);
    this.on = false;
  }

  start(inst, n, vel, fx, arg) {
    const {sr} = this, p = inst;
    Object.assign(this, {inst, kind:p.kind, vel, age:0, on:true, n, hz:freq(n), target:freq(n), glide:1,
      bend:0, vib:0, gate:1, fall:1, lp:0, lp2:0, dc:0, dx:0, ph:0, ph2:.31, ph3:.67, env:0});
    this.pan(p);
    this.damp = .5-.46*p.bright;
    this.t60 = .25+7*p.decay**1.6;
    if (p.kind !== 'pluck') return;
    if (fx === 'M') { this.t60 = .16+(15-arg)*.03; this.damp = Math.min(.8,this.damp+.22+arg*.012); }
    // One period of noise is the pluck. A softer touch and a dull tone lose
    // highs, and the pick position cancels the harmonics that have a node there.
    const len = Math.min(this.buf.length-4, Math.round(sr/this.hz));
    const cut = Math.min(.95, .12+.5*p.bright+.38*vel);
    const raw = new Float32Array(len), period = fx === 'N' ? len>>1 : len;
    let y = 0, mean = 0;
    for (let i = 0; i < period; i++) { y += cut*(noise()-y); raw[i] = y; }
    for (let i = period; i < len; i++) raw[i] = raw[i-period];
    const gap = Math.max(1,Math.round(len*(.06+.44*p.pick)));
    this.buf.fill(0);
    let peak = 1e-6;
    for (let i = 0; i < len; i++) {
      const v = raw[i]-.85*raw[(i-gap+len)%len];
      this.buf[i] = v; mean += v/len;
    }
    for (let i = 0; i < len; i++) { this.buf[i] -= mean; peak = Math.max(peak,Math.abs(this.buf[i])); }
    const amp = (fx === 'N' ? .6 : .9)*(.25+.75*vel)*Math.min(1.25,(196/this.hz)**.16)/peak;
    for (let i = 0; i < len; i++) this.buf[i] *= amp;
    this.w = len;
  }

  pan(p) {
    const a = p.pan*Math.PI/2;
    this.l = Math.cos(a)*p.level*1.25; this.r = Math.sin(a)*p.level*1.25;
    this.echo = p.echo; this.room = p.room;
  }

  // Damp, then stop. A replaced or silenced string fades instead of clicking.
  release(seconds = .06) { this.fall = Math.exp(-6.9/(seconds*this.sr)); }

  render(out, from, to) {
    const {sr, kind, inst} = this;
    let i = from;
    while (i < to && this.on) {
      const end = Math.min(to,i+32);            // control rate
      const seconds = this.age/sr;
      this.hz += (this.target-this.hz)*this.glide;
      const bend = this.bend*(1-Math.exp(-seconds*7));
      const hz = this.hz*2**((bend+this.vib*Math.sin(seconds*TAU*5.4)*Math.min(1,seconds*4))/12);
      if (kind === 'pluck') this.pluck(out,i,end,hz,inst);
      else if (kind === 'bow') this.bow(out,i,end,hz,inst);
      else this.drum(out,i,end,hz,inst);
      this.age += end-i;
      i = end;
      if (this.gate < .0008) this.on = false;
    }
  }

  pluck(out, from, to, hz, p) {
    const {buf, sr, damp} = this, size = buf.length;
    const w = TAU*hz/sr;
    const lag = Math.atan2(damp*Math.sin(w),1-damp*Math.cos(w))/w; // loop filter delay
    const len = Math.max(2,sr/hz-lag);
    const mag = (1-damp)/Math.sqrt(1-2*damp*Math.cos(w)+damp*damp);
    const loop = Math.min(.99995, 10**(-3/(hz*this.t60))/mag);
    const drive = p.drive, push = 1+drive*26, trim = drive > .01 ? 1/(1+drive*1.35) : 1.75;
    const tone = 1-Math.exp(-TAU*(drive > .01 ? 2900+1800*p.bright : 9000)/sr);
    const whole = Math.floor(len), part = len-whole;
    let {w:at, lp, lp2, dc, dx, gate} = this;
    let sum = 0;
    for (let i = from; i < to; i++) {
      let a = at-whole; if (a < 0) a += size;
      let b = a-1; if (b < 0) b += size;
      const x = buf[a]*(1-part)+buf[b]*part;
      lp = x*(1-damp)+lp*damp;
      // Loop gain over one can only correct what the filter removed.
      buf[at] = lp*loop;
      if (++at === size) at = 0;
      dc = x-dx+.9985*dc; dx = x;               // DC blocker
      let y = dc*trim;
      if (drive > .01) y = Math.tanh(dc*push)*trim;
      lp2 += tone*(y-lp2);
      gate *= this.fall;
      out[i] = lp2*gate;
      sum += Math.abs(dc);
    }
    if (sum/(to-from) < .00012 && this.age > sr*.1) this.on = false;
    Object.assign(this,{w:at,lp,lp2,dc,dx,gate});
  }

  bow(out, from, to, hz, p) {
    const {sr} = this, inc = hz/sr;
    const saw = (ph,d) => {
      let v = 2*ph-1;                           // PolyBLEP keeps high notes clean
      if (ph < d) { const t = ph/d; v -= t+t-t*t-1; }
      else if (ph > 1-d) { const t = (ph-1)/d; v -= t*t+t+t+1; }
      return v;
    };
    const attack = 1-Math.exp(-1/(sr*(.02+.5*p.pick)));
    const sweep = 260+(700+5200*p.bright)*(.35+.65*this.vel)*(.4+.6*this.env);
    const cut = 1-Math.exp(-TAU*sweep/sr), push = 1+p.drive*7;
    const a = inc*1.0035, b = inc*.9962;
    let {ph,ph2,ph3,lp,lp2,env,gate} = this;
    for (let i = from; i < to; i++) {
      ph += inc; if (ph >= 1) ph--;
      ph2 += a; if (ph2 >= 1) ph2--;
      ph3 += b; if (ph3 >= 1) ph3--;
      env += attack*(1-env);
      const x = (saw(ph,inc)+saw(ph2,a)+saw(ph3,b))*.24;
      lp += cut*(x-lp); lp2 += cut*(lp-lp2);
      gate *= this.fall;
      out[i] = Math.tanh(lp2*push)*env*gate*this.vel*.8;
    }
    Object.assign(this,{ph,ph2,ph3,lp,lp2,env,gate});
  }

  drum(out, from, to, hz, p) {
    const {sr, kind, vel} = this;
    const open = kind === 'hat' && this.n%12 > 5;
    const life = kind === 'kick' ? .12+.5*p.decay : kind === 'snare' ? .06+.32*p.decay : (open ? .16+.6*p.decay : .02+.09*p.decay);
    const k = Math.exp(-1/(sr*life*.42)), body = kind === 'kick' ? freq(24+this.n%12) : 178*2**(this.n%12/12);
    const hp = kind === 'hat' ? .55-.35*p.bright : .82-.4*p.bright;
    let {ph,lp,lp2,env,gate,age} = this;
    if (!age) env = 1;
    for (let i = from; i < to; i++, age++) {
      env *= k;
      gate *= this.fall;
      const t = age/sr;
      let y;
      if (kind === 'kick') {
        ph += body*(1+4.6*Math.exp(-t*38))/sr;
        y = Math.tanh(Math.sin(TAU*ph)*(1.5+p.drive*3))*env*.95+noise()*Math.exp(-t*420)*.32*p.bright;
      } else {
        const n = noise();
        lp += hp*.45*(n-lp); lp2 += .35*(n-lp-lp2);
        if (kind === 'snare') {
          ph += body*(1+.7*Math.exp(-t*60))/sr;
          y = Math.sin(TAU*ph)*Math.exp(-t*24)*.55+(n-lp)*env*.62;
        } else y = (n-lp-lp2*.7)*env*.6;
      }
      out[i] = y*gate*vel*(age < 24 ? age/24 : 1);
    }
    Object.assign(this,{ph,lp,lp2,env,gate});
    if (env < .0006) this.on = false;
  }
}

export class Engine {
  constructor(song, sr = 44100) {
    this.song = song;
    this.sr = sr;
    // Two voices per channel. The outgoing note fades under the new one.
    this.voices = Array.from({length:CHANNELS},() => [new Voice(sr),new Voice(sr)]);
    this.turn = new Uint8Array(CHANNELS);
    this.mute = new Array(CHANNELS).fill(false);
    this.last = new Array(CHANNELS).fill(0);
    this.playing = false;
    this.pending = [];
    const scale = sr/44100;
    this.lines = [1687,1931,2297,2689].map(n => new Float32Array(Math.round(n*scale)));
    this.li = [0,0,0,0]; this.ll = [0,0,0,0];
    this.dl = new Float32Array(sr*2); this.dr = new Float32Array(sr*2);
    this.di = 0; this.el = this.er = 0;
    this.tmp = new Float32Array(2048);
    this.dry = [new Float32Array(2048),new Float32Array(2048),new Float32Array(2048),new Float32Array(2048)];
    this.peak = 0;
  }

  play(from) {
    this.from = {...from};
    this.at = {order:from.order, row:from.row};
    this.wait = 0;
    this.carry = 0;
    this.pending.length = 0;
    this.playing = true;
  }

  stop() {
    this.playing = false;
    this.pending.length = 0;
    for (const pair of this.voices) for (const v of pair) if (v.on) v.release(.18);
  }

  note(ch, inst, n, vel, fx, arg) {
    const p = this.song.insts[inst];
    if (!p) return;
    const pair = this.voices[ch], old = pair[this.turn[ch]];
    if (fx === 'H' && old.on && old.kind !== 'kick') { // legato, no new pluck
      old.target = freq(n); old.n = n;
      old.glide = arg ? .25/(1+arg*2.4) : .5;
      return;
    }
    if (old.on) old.release(.02);
    this.turn[ch] ^= 1;
    const v = pair[this.turn[ch]];
    v.start(p,n,vel,fx,arg);
    if (fx === 'B') v.bend = arg/2;             // quarter-tone units
    if (fx === 'V') v.vib = arg*.055;
  }

  #row() {
    const {song, at, sr} = this;
    const pattern = song.patterns[song.order[at.order].p];
    const step = rowSeconds(song)*sr;
    for (let ch = 0; ch < CHANNELS; ch++) {
      const c = pattern.tracks[ch][at.row];
      if (!c || this.mute[ch]) continue;
      if (c.i) this.last[ch] = c.i;
      const live = this.voices[ch][this.turn[ch]];
      if (c.n === OFF) { if (live.on) live.release(.09); }
      else if (c.n) {
        const inst = (c.i || this.last[ch])-1, vel = (c.v ?? 12)/15;
        const hit = when => this.pending.push({when, run:() => this.note(ch,inst,c.n,vel,c.f,c.a)});
        if (c.f === 'R' && c.a > 1) for (let k = 0; k < c.a; k++) hit(step*k/c.a);
        else hit(c.f === 'D' ? step*c.a/16 : 0);
      } else if (live.on) {
        if (c.f === 'B') { live.bend = c.a/2; }
        if (c.f === 'V') live.vib = c.a*.055;
      }
      if (c.f === 'X') this.pending.push({when:step*c.a/16, run:() => {
        const v = this.voices[ch][this.turn[ch]]; if (v.on) v.release(.03);
      }});
    }
    at.row++;
    if (at.row >= pattern.rows) {
      at.row = 0;
      if (this.from.loop !== 'pattern') at.order = (at.order+1)%song.order.length;
    }
  }

  process(L, R, offset = 0, count = L.length) {
    const {sr} = this;
    let done = 0;
    while (done < count) {
      let n = Math.min(count-done,2048);
      if (this.playing) {
        if (this.wait <= 0) {
          this.#row();
          const exact = rowSeconds(this.song)*sr+this.carry;
          this.wait = Math.floor(exact);
          this.carry = exact-this.wait;
        }
        n = Math.min(n,this.wait);
        for (let i = this.pending.length-1; i >= 0; i--) if (this.pending[i].when < 1) {
          this.pending[i].run(); this.pending.splice(i,1);
        }
        for (const p of this.pending) n = Math.min(n,Math.max(1,Math.floor(p.when)));
        this.wait -= n;
        for (const p of this.pending) p.when -= n;
      }
      this.#mix(L,R,offset+done,n);
      done += n;
    }
  }

  #mix(L, R, start, n) {
    const {tmp, sr, lines, li, ll, dl, dr} = this;
    const [dryL,dryR,echo,room] = this.dry;
    for (const bus of this.dry) bus.fill(0,0,n);
    for (const pair of this.voices) for (const v of pair) {
      if (!v.on) continue;
      tmp.fill(0,0,n);
      v.render(tmp,0,n);
      const {l,r,echo:e,room:m} = v;
      for (let i = 0; i < n; i++) {
        const x = tmp[i];
        dryL[i] += x*l; dryR[i] += x*r; echo[i] += x*e*(l+r); room[i] += x*m*(l+r);
      }
    }
    // A dotted-eighth ping-pong echo, then a four-line feedback network.
    const time = Math.min(dl.length-1,Math.round(rowSeconds(this.song)*3*sr));
    let {di,el,er} = this, peak = 0;
    const g = .845;
    for (let i = 0; i < n; i++) {
      let k = di-time; if (k < 0) k += dl.length;
      const a = dl[k], b = dr[k];
      el += .32*(b*.46-el); er += .32*(a*.62-er);
      dl[di] = echo[i]*.5+el; dr[di] = er;
      if (++di === dl.length) di = 0;
      const send = room[i]*.24+(a+b)*.1;
      const x0 = lines[0][li[0]], x1 = lines[1][li[1]], x2 = lines[2][li[2]], x3 = lines[3][li[3]];
      const s = (x0+x1+x2+x3)*.5;
      ll[0] += .42*(x0-s-ll[0]); ll[1] += .42*(x1-s-ll[1]);
      ll[2] += .42*(x2-s-ll[2]); ll[3] += .42*(x3-s-ll[3]);
      lines[0][li[0]] = send+ll[0]*g; lines[1][li[1]] = send+ll[1]*g;
      lines[2][li[2]] = -send+ll[2]*g; lines[3][li[3]] = send+ll[3]*g;
      for (let q = 0; q < 4; q++) if (++li[q] === lines[q].length) li[q] = 0;
      const outL = Math.tanh((dryL[i]+a*.75+x0+x2)*.82), outR = Math.tanh((dryR[i]+b*.75+x1+x3)*.82);
      L[start+i] = outL; R[start+i] = outR;
      peak = Math.max(peak,Math.abs(outL),Math.abs(outR));
    }
    Object.assign(this,{di,el,er});
    this.peak = Math.max(peak,this.peak*.9);
  }
}

/** 16-bit stereo WAV from two float channels. */
export function wav(L, R, sr) {
  const bytes = new Uint8Array(44+L.length*4), v = new DataView(bytes.buffer);
  const tag = (at,text) => { for (let i = 0; i < 4; i++) bytes[at+i] = text.charCodeAt(i); };
  tag(0,'RIFF'); v.setUint32(4,36+L.length*4,true); tag(8,'WAVE'); tag(12,'fmt ');
  v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,2,true);
  v.setUint32(24,sr,true); v.setUint32(28,sr*4,true); v.setUint16(32,4,true); v.setUint16(34,16,true);
  tag(36,'data'); v.setUint32(40,L.length*4,true);
  for (let i = 0, at = 44; i < L.length; i++, at += 4) {
    v.setInt16(at,Math.max(-1,Math.min(1,L[i]))*32767,true);
    v.setInt16(at+2,Math.max(-1,Math.min(1,R[i]))*32767,true);
  }
  return bytes;
}

/** Render in slices so other sessions and timers keep running. */
export async function renderSong(song, {from={order:0,row:0,loop:'song'}, seconds, tail=0, sr=44100, mute, progress, signal} = {}) {
  const engine = new Engine(song,sr);
  if (mute) engine.mute = [...mute];
  engine.play(from);
  const body = Math.round(seconds*sr), total = body+Math.round(tail*sr);
  const L = new Float32Array(total), R = new Float32Array(total), slice = sr>>2;
  for (let at = 0; at < total;) {
    signal?.throwIfAborted();
    const n = Math.min(at < body ? body-at : total-at,slice);
    engine.process(L,R,at,n);
    at += n;
    if (at === body) engine.stop();
    progress?.(at/total);
    await new Promise(done => setTimeout(done));
  }
  return wav(L,R,sr);
}

export const songSeconds = song =>
  song.order.reduce((n,o) => n+song.patterns[o.p].rows,0)*rowSeconds(song);

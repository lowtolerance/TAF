// The Yamaha YM3812, the FM chip on an AdLib card: nine channels of two
// operators, written from the chip's published behaviour. Registers in, samples
// out at the chip's own rate. Rhythm mode and timers are left out, since games
// drive the nine melodic channels.
export const chipRate = 3579545/72;

// The chip has no multiplier. It adds logarithms from one table, a quarter of a
// sine, then looks up the power in another.
const logSine = Uint16Array.from({length:256},(_,i) => Math.round(-Math.log2(Math.sin((i+.5)*Math.PI/512))*256));
const power = Uint16Array.from({length:256},(_,i) => Math.round(2**((255-i)/256)*1024));
const SILENT = 0x1000;
const multiples = [1,2,4,6,8,10,12,14,16,18,20,20,24,24,30,30];       // in halves
const keyScale = [0,32,40,45,48,51,53,55,56,58,59,60,61,62,63,64], keyShift = [8,1,2,0];
// How far the envelope moves on each of eight steps, by the low bits of a rate.
const slow = [[0,1,0,1,0,1,0,1],[0,1,0,1,1,1,0,1],[0,1,1,1,0,1,1,1],[0,1,1,1,1,1,1,1]];
const quick = [[1,1,1,1,1,1,1,1],[1,1,1,2,1,1,1,2],[1,2,1,2,1,2,1,2],[1,2,2,2,1,2,2,2]];
const ATTACK = 0, DECAY = 1, SUSTAIN = 2, RELEASE = 3, OFF = 4;

function wave(phase, form, level) {
  phase &= 1023;
  const i = phase&255, quarter = phase&256 ? logSine[255-i] : logSine[i];
  let sum = quarter, down = false;
  if (form === 0) down = (phase&512) !== 0;
  else if (form === 1) { if (phase&512) sum = SILENT; }
  else if (form === 3) sum = phase&256 ? SILENT : logSine[i];
  sum += level<<3;
  if (sum >= SILENT) return down ? -1 : 0;       // negative zero is one step down
  const y = power[sum&255]<<1>>(sum>>8);
  return down ? ~y : y;
}

class Operator {
  phase = 0; env = 511; stage = OFF; mult = 1; keep = false; ksr = false; vibrato = false; tremolo = false;
  level = 0; ksl = 0; attack = 0; decay = 0; sustain = 0; release = 0; form = 0; base = 0; out = 0; before = 0;
}

export class Opl2 {
  constructor() { this.reset(); }
  reset() {
    this.ops = Array.from({length:18},() => new Operator());
    this.channels = Array.from({length:9},(_,c) => {
      const first = Math.floor(c/3)*6+c%3;
      return {mod:this.ops[first],car:this.ops[first+3],fnum:0,block:0,on:false,feedback:0,add:false,code:0};
    });
    this.clock = 0; this.waves = false; this.deepTremolo = false; this.deepVibrato = false; this.split = 0;
  }

  write(reg, value) {
    reg &= 255; value &= 255;
    if (reg === 1) { this.waves = (value&32) !== 0; return; }
    if (reg === 8) { this.split = value>>6&1; return; }
    if (reg === 0xbd) { this.deepTremolo = (value&128) !== 0; this.deepVibrato = (value&64) !== 0; return; }
    const group = reg&0xe0;
    if (group === 0xa0 || group === 0xc0) {
      const c = this.channels[reg&15];
      if (!c) return;
      if (reg >= 0xc0) { if (reg < 0xd0) { c.feedback = value>>1&7; c.add = (value&1) !== 0; } return; }
      if (reg < 0xb0) c.fnum = c.fnum&0x300|value;
      else {
        c.fnum = c.fnum&255|(value&3)<<8; c.block = value>>2&7;
        const on = (value&32) !== 0;
        if (on !== c.on) {
          c.on = on;
          for (const op of [c.mod,c.car]) if (on) { op.stage = ATTACK; op.start = true; } else if (op.stage !== OFF) op.stage = RELEASE;
        }
      }
      return this.#tune(c);
    }
    const slot = reg&31, row = slot>>3, col = slot&7;
    if (row > 2 || col > 5) return;
    const op = this.ops[row*6+col];
    if (group === 0x20) {
      op.mult = multiples[value&15]; op.ksr = (value&16) !== 0; op.keep = (value&32) !== 0; op.vibrato = (value&64) !== 0; op.tremolo = (value&128) !== 0;
    } else if (group === 0x40) { op.level = value&63; op.ksl = value>>6; this.#tune(this.channels[row*3+col%3]); }
    else if (group === 0x60) { op.attack = value>>4; op.decay = value&15; }
    else if (group === 0x80) { op.sustain = (value>>4) === 15 ? 31 : value>>4; op.release = value&15; }
    else if (group === 0xe0) op.form = value&3;
  }
  #tune(c) {
    c.code = c.block<<1|c.fnum>>(9-this.split)&1;
    const loss = Math.max(0,(keyScale[c.fnum>>6]<<2)-((8-c.block)<<5));
    for (const op of [c.mod,c.car]) op.base = (op.level<<2)+(loss>>keyShift[op.ksl]);
  }

  // Envelopes move on a clock divided by the rate. High notes move faster.
  #envelope(op, code) {
    const {stage} = op;
    if (stage === OFF) return;
    if (stage === DECAY && op.env>>4 >= op.sustain) { op.stage = op.keep ? SUSTAIN : RELEASE; }
    if (op.stage === SUSTAIN) { if (!op.keep) op.stage = RELEASE; return; }
    const four = op.stage === ATTACK ? op.attack : op.stage === DECAY ? op.decay : op.release;
    if (!four) return;
    const rate = Math.min(63,four*4+(op.ksr ? code : code>>2)), high = rate>>2;
    let move;
    if (high < 13) {
      const shift = 12-high;
      if (this.clock&(1<<shift)-1) return;
      move = slow[rate&3][this.clock>>shift&7];
    } else if (high < 15) move = quick[rate&3][this.clock&7]<<high-13;
    else move = 4;
    if (!move) return;
    if (op.stage === ATTACK) {
      if (high === 15) op.env = 0; else op.env += ~op.env*move>>3;
      if (op.env <= 0) { op.env = 0; op.stage = DECAY; }
    } else {
      op.env += move;
      if (op.env >= 511) { op.env = 511; op.stage = op.stage === RELEASE ? OFF : op.stage; }
    }
  }

  /** Add `n` samples to `out`. One channel at full level peaks near 1/8. */
  render(out, n) {
    for (let i = 0; i < n; i++) {
      this.clock = this.clock+1>>>0;
      const beat = (this.clock>>6)%210, shake = (beat < 105 ? beat : 210-beat)>>(this.deepTremolo ? 2 : 4), sway = this.clock>>10&7;
      let sum = 0;
      for (let k = 0; k < 9; k++) {
        const c = this.channels[k], {mod, car} = c;
        if (mod.stage === OFF && car.stage === OFF) { mod.out = mod.before = 0; continue; }
        const range = this.#sway(c.fnum,sway);
        for (const op of [mod,car]) {
          if (op.start) { op.start = false; op.phase = 0; }
          this.#envelope(op,c.code);
        }
        const fed = c.feedback ? mod.out+mod.before>>9-c.feedback : 0;
        mod.before = mod.out;
        mod.out = wave((mod.phase>>9)+fed,this.waves ? mod.form : 0,Math.min(511,mod.env+mod.base+(mod.tremolo ? shake : 0)));
        car.out = wave((car.phase>>9)+(c.add ? 0 : mod.out),this.waves ? car.form : 0,Math.min(511,car.env+car.base+(car.tremolo ? shake : 0)));
        sum += c.add ? mod.out+car.out : car.out;
        for (const op of [mod,car]) op.phase = op.phase+(((c.fnum+(op.vibrato ? range : 0))<<c.block>>1)*op.mult>>1)&0x7ffff;
      }
      out[i] += Math.max(-32768,Math.min(32767,sum))/32768;
    }
  }
  #sway(fnum, at) {
    let by = fnum>>7&7;
    if (!(at&3)) return 0;
    if (at&1) by >>= 1;
    if (!this.deepVibrato) by >>= 1;
    return at&4 ? -by : by;
  }
  get quiet() { return this.ops.every(op => op.stage === OFF); }
}

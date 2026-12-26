// Compare the OPL2 with DOSBox's, one feature at a time.
// Run: node check/chip.js <folder with @malvineous/opl>
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { Opl2 } from '../src/fm/opl2.js';

const OPL = createRequire(resolve(process.argv[2] ?? '.','package.json'))('@malvineous/opl');
const base = {20:1,23:1,40:24,43:0,60:0xf4,63:0xf4,80:0x55,83:0x55,'c0':0};
// Registers are written in hex. `pitch` is [fnum, block]. The key lifts at 60%.
const make = (more = {},[f,b] = [0x244,4]) => ({regs:{...base,...more},f,b});
const cases = {
  'plain FM':make(), 'sine alone':make({40:63}), 'heavy modulation':make({40:0}), additive:make({40:0,c0:1}),
  ...Object.fromEntries([1,3,5,7].map(n => ['feedback '+n,make({40:10,c0:n*2})])),
  ...Object.fromEntries([1,2,3].map(n => ['waveform '+n,make({e0:n,e3:n})])),
  ...Object.fromEntries([0,2,5,11,13,15].map(n => ['multiple '+n,make({20:n})])),
  ...Object.fromEntries([1,2,3,4,5,6,7,8,9,10,11,12,13,14].map(n => ['attack '+n,make({40:63,63:n<<4|4})])),
  ...Object.fromEntries([1,3,5,7,9,11,13,15].map(n => ['decay '+n,make({40:63,63:0xf0|n,83:0xa5})])),
  ...Object.fromEntries([1,4,7,10,15].map(n => ['release '+n,make({40:63,23:0x21,83:n})])),
  'held':make({23:0x21,20:0x21}), 'key scaled rate':make({23:0x11,63:0xf6},[0x300,6]), 'low rate':make({63:0xf6},[0x300,6]),
  ...Object.fromEntries([1,2,3].flatMap(n => [2,5,7].map(b => ['level scaling '+n+' block '+b,make({40:63,43:n<<6},[0x300,b])]))),
  'carrier level 20':make({43:20}), tremolo:make({23:0xa1,40:63}), 'deep tremolo':make({23:0xa1,40:63,bd:128}), vibrato:make({23:0x61,20:0x61}), 'deep vibrato':make({23:0x61,20:0x61,bd:64}),
};
const n = 49716, lift = Math.round(n*.6/512)*512;
function play(chip, render, {regs,f,b}) {
  chip.write(1,32);
  for (const [r,v] of Object.entries(regs)) chip.write(parseInt(r,16),v);
  chip.write(0xa0,f&255); chip.write(0xb0,32|b<<2|f>>8);
  const out = new Float32Array(n);
  for (let at = 0; at < n; at += 512) { if (at === lift) chip.write(0xb0,b<<2|f>>8); out.set(render(Math.min(512,n-at)),at); }
  return out;
}
const span = 249, rms = (x,at) => Math.sqrt(x.subarray(at,at+span).reduce((s,v) => s+v*v,0)/span);
let off = 0;                                    // DOSBox doubles its output, so it is halved above
for (const [name,c] of Object.entries(cases)) {
  const chip = new Opl2(), theirs = await OPL.create(49716,1);
  const a = play(chip,k => { const x = new Float32Array(k); chip.render(x,k); return x; },c);
  const b = play(theirs,k => { const b = theirs.generate(k); return Float32Array.from(new Int16Array(b.buffer,b.byteOffset,k),v => v/65536); },c);
  let peak = 0, worst = 0, at = 0, xy = 0, xx = 0, yy = 0;
  for (let t = 0; t+span < n; t += span) peak = Math.max(peak,rms(b,t));
  for (let t = 0; t+span < n; t += span) { const d = Math.abs(rms(a,t)-rms(b,t))/peak; if (d > worst) { worst = d; at = t/n; } }
  let same = 0, lag = 0;                         // one sample of difference in when a write lands is fine
  for (let l = -3; l <= 3; l++) { xy = xx = yy = 0; for (let i = 3; i < n-3; i++) { const x = a[i], y = b[i+l]; xy += x*y; xx += x*x; yy += y*y; } const s = xy/Math.sqrt(xx*yy); if (s > same) { same = s; lag = l; } }
  const bad = !(worst < .05 && same > .98); off += bad;
  if (bad || process.argv[3]) console.log((bad ? 'DIFF ' : 'ok   ')+name.padEnd(28)+' level '+worst.toFixed(3)+' @'+at.toFixed(2)+'  waveform '+same.toFixed(4)+' lag '+lag+' gain '+(rms(a,5000)/rms(b,5000)).toFixed(3));
}
console.log(off+' of '+Object.keys(cases).length+' differ');

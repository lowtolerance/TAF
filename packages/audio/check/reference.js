// Compare the player with libopenmpt, tick by tick. Needs an ffmpeg built with
// libopenmpt, so this is a tool to run by hand: npm run check:reference
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModulePlayer, moduleTimeline } from '../src/tracker/player.js';
import { loadModule } from '../src/tracker/load.js';
import { writeMod, writeS3m, writeXm } from '../test/fixtures/write.js';

const rate = 48000, tick = 960;
// 16 samples to a cycle puts C-4 at 523 Hz, ten cycles in a tick.
const sine = Float32Array.from({length:64},(_,i) => Math.sin(i*Math.PI/8)*.9);
const long = Float32Array.from({length:16384},(_,i) => Math.sin(i*Math.PI/8*(1+Math.floor(i/2048)*.25))*.9);
const N = (n,f,p,more) => ({n,i:1,f,p,...more}), F = (f,p,more) => ({f,p,...more});
const hold = (cell,count) => Array.from({length:count},() => cell);
const rows = (...list) => [...list.flat(),...hold(null,64)].slice(0,16).map(c => [c]);

const mod = {
  'plain notes':rows(N(49),null,N(53),null,N(56),null,N(61)), arpeggio:rows(N(49),hold(F(0,0x47),6)), 'porta up':rows(N(49),hold(F(1,4),8)),
  'porta down':rows(N(49),hold(F(2,4),8)), 'tone porta':rows(N(49),null,N(56,3,6),hold(F(3,0),8)), vibrato:rows(N(49),hold(F(4,0x46),10)),
  'tone + slide':rows(N(49),N(56,3,5),hold(F(5,2),8)), 'vibrato + slide':rows(N(49),F(4,0x48),hold(F(6,2),8)), tremolo:rows(N(49,0,0),F(12,40),hold(F(7,0x46),10)),
  'volume slide':rows(N(49),hold(F(10,3),6),hold(F(10,0x20),4)), 'set volume':rows(N(49),F(12,20),F(12,50),F(12,5)), 'fine porta':rows(N(49),F(14,0x18),F(14,0x18),F(14,0x28)),
  'fine volume':rows(N(49),F(14,0xb8),F(14,0xb8),F(14,0xa4)), retrigger:rows(N(49),F(14,0x92),F(14,0x93)), cut:rows(N(49),F(14,0xc3)), delay:rows(N(49),null,N(56,14,0xd3)),
  'pattern loop':rows(N(49,14,0x60),N(53),F(14,0x62),N(56)), 'pattern delay':rows(N(49),F(14,0xe3),N(53)), speed:rows(N(49),F(15,3),N(53),null,N(56)), tempo:rows(N(49),F(15,150),N(53),null,N(56)),
  break:rows(N(49),F(13,0),N(56)), 'square vibrato':rows(N(49,14,0x42),hold(F(4,0x44),10)),
};
const xm = {...mod,
  'volume column':rows(N(49),{x:0x65},{x:0x65},{x:0x73},{x:0x84},{x:0x94}), 'column vibrato':rows(N(49,4,0x40),hold({x:0xb6},8)), 'column tone porta':rows(N(49),{n:56,x:0xf2},hold({x:0xf0},8)),
  'global volume':rows(N(49),F(16,32),hold(F(17,1),4)), 'multi retrig':rows(N(49),hold(F(27,0x23),6)), tremor:rows(N(49),hold(F(29,0x21),8)), 'extra fine':rows(N(49),F(33,0x1f),F(33,0x2f)), 'key off':rows(N(49),null,{n:97},null,null),
};
delete xm['fine porta'];
const S = (letter,p,more) => F(letter.charCodeAt(0)-64,p,more), T = (n,letter,p) => N(n,letter.charCodeAt(0)-64,p);
const s3m = {
  'plain notes':mod['plain notes'], 'volume slide D':rows(N(49),hold(S('D',3),5),hold(S('D',0x20),3)), 'fine slide D':rows(N(49),S('D',0xf8),S('D',0xf8),S('D',0x4f)),
  'porta E':rows(N(49),hold(S('E',4),6)), 'fine porta E':rows(N(49),S('E',0xf8),S('E',0xe8)), 'porta F':rows(N(49),hold(S('F',4),6)), 'memory':rows(N(49),S('F',4),hold(S('F',0),5)),
  'tone porta G':rows(N(49),T(56,'G',6),hold(S('G',0),8)), 'vibrato H':rows(N(49),hold(S('H',0x46),8)), 'fine vibrato U':rows(N(49),hold(S('U',0x4c),8)), tremor:rows(N(49),hold(S('I',0x21),8)),
  arpeggio:rows(N(49),hold(S('J',0x47),6)), 'vibrato + slide K':rows(N(49),S('H',0x48),hold(S('K',2),6)), 'retrig Q':rows(N(49),hold(S('Q',0x23),6)), 'tremolo R':rows(N(49),{v:40},hold(S('R',0x46),8)),
  'note cut':rows(N(49),null,{n:254}), 'cut SC':rows(N(49),S('S',0xc3)), 'delay SD':rows(N(49),null,T(56,'S',0xd3)), 'global V':rows(N(49),S('V',32)), 'tempo T':rows(N(49),S('T',150),N(53)), 'speed A':rows(N(49),S('A',3),N(53)),
};
const env = {points:[[0,0],[6,64],[20,24],[40,40],[60,0]],sustain:2};
const instruments = {
  'envelope, sustain and fade':[{envelope:env,fadeout:1200},rows(N(49),hold(null,5),{n:97})], 'envelope loop':[{envelope:{points:[[0,64],[8,10],[16,60]],loop:[0,2]},fadeout:500},rows(N(49))],
  'auto vibrato':[{vibrato:{depth:12,rate:6,sweep:30}},rows(N(49))], 'ping-pong':[{pingpong:true,loop:8,data:Float32Array.from({length:8},(_,i) => Math.cos(Math.PI*(i+.5)/8)*.9)},rows(N(49),null,N(61))], 'fine and relative':[{fine:40,relative:5},rows(N(49),N(53))],
};

function mine(bytes) {
  const player = new ModulePlayer(loadModule(bytes),rate,{loop:false}), l = new Float32Array(rate*3), r = new Float32Array(rate*3);
  player.render(l,r,l.length);
  const out = l.map((x,i) => x+r[i]);
  out.seconds = moduleTimeline(loadModule(bytes)).seconds;
  return out;
}
const dir = mkdtempSync(join(tmpdir(),'taf-ref-'));
function theirs(bytes,name) {
  const file = join(dir,'t.'+name);
  writeFileSync(file,bytes);
  const {stdout,status,stderr} = spawnSync('ffmpeg',['-v','error','-f','libopenmpt','-i',file,'-t','3','-ar',String(rate),'-ac','1','-f','f32le','-'],{maxBuffer:1<<28});
  if (status) throw new Error(String(stderr));
  const out = new Float32Array(rate*3);
  out.set(new Float32Array(stdout.buffer.slice(stdout.byteOffset,stdout.byteOffset+(stdout.length&~3))).subarray(0,out.length));
  return out;
}
// Leave out the start of a tick. Both players ramp there, each in its own way.
const edge = 260;
const rms = (x,at) => { let s = 0; for (let i = at+edge; i < at+tick; i++) s += x[i]*x[i]; return Math.sqrt(s/(tick-edge)); };
// Pitch from upward zero crossings, interpolated, inside one tick.
function pitch(x,at) {
  let first = -1, last = 0, n = -1;
  for (let i = at+edge; i < at+tick; i++) if (x[i-1] < 0 && x[i] >= 0) { const t = i-x[i]/(x[i]-x[i-1]); if (n < 0) first = t; last = t; n++; }
  return n > 1 ? rate*n/(last-first) : 0;
}
function compare(bytes, kind, name) {
  const a = mine(bytes), b = theirs(bytes,kind), count = name.startsWith('tempo') ? 12 : Math.min(140,Math.floor(a.seconds*rate/tick)-1);
  const top = x => { let m = 0; for (let t = 0; t < count; t++) m = Math.max(m,rms(x,t*tick)); return m; }, peak = top(a), scale = peak/top(b);
  let volume = 0, cents = 0, vAt = 0, pAt = 0;
  if (process.argv[2] && (kind+' '+name).includes(process.argv[2])) { // print one trace
    const show = (x,k) => Array.from({length:Math.min(count,72)},(_,t) => [Math.round(1200*Math.log2((pitch(x,t*tick) || 523.25)/523.25)),(rms(x,t*tick)*k/peak).toFixed(2)]);
    const x = show(a,1), y = show(b,scale);
    console.log(kind,name,'\n p mine  ',x.map(v => v[0]).join(' '),'\n p theirs',y.map(v => v[0]).join(' '),'\n v mine  ',x.map(v => v[1]).join(' '),'\n v theirs',y.map(v => v[1]).join(' '));
  }
  for (let t = 0; t < count; t++) {
    const x = rms(a,t*tick)/peak, y = rms(b,t*tick)*scale/peak, v = Math.abs(x-y);
    if (v > volume) { volume = v; vAt = t; }
    const p = pitch(a,t*tick), q = pitch(b,t*tick);
    if (p && q && x > .1 && y > .1) { const c = Math.abs(1200*Math.log2(p/q)); if (c > cents) { cents = c; pAt = t; } }
  }
  return {volume,cents,vAt,pAt};
}
let off = 0;
const cases = [
  ...Object.entries(mod).map(([n,p]) => ['mod',n,writeMod({orders:[0,0],patterns:[p],instruments:[{data:sine,loop:64}]})]),
  ...Object.entries(xm).map(([n,p]) => ['xm',n,writeXm({channels:2,orders:[0,0],patterns:[p],instruments:[{data:sine,loop:64}]})]),
  ...['porta up','vibrato','tone porta','arpeggio'].map(n => ['xm',n+', Amiga periods',writeXm({channels:2,linear:false,orders:[0,0],patterns:[xm[n]],instruments:[{data:sine,loop:64}]})]),
  ...Object.entries(instruments).map(([n,[s,p]]) => ['xm',n,writeXm({channels:2,orders:[0,0],patterns:[p],instruments:[{data:sine,loop:64,...s}]})]),
  ...Object.entries(s3m).map(([n,p]) => ['s3m',n,writeS3m({orders:[0,0],patterns:[p],instruments:[{data:sine,loop:64}]})]),
  ['mod','sample offset',writeMod({orders:[0],patterns:[rows(N(49),null,N(49,9,0x20),null,N(49,9,0))],instruments:[{data:long}]})],
  ['xm','sample offset',writeXm({channels:2,orders:[0],patterns:[rows(N(49),null,N(49,9,0x20),null,N(49,9,0))],instruments:[{data:long}]})],
];
if (process.argv[3]) for (const f of [mine,theirs]) { const x = f(cases.find(c => c[0]+' '+c[1] === process.argv[3])[2],process.argv[3].split(" ")[0]); let i = x.length-1; while (i > 0 && Math.abs(x[i]) < .01) i--; console.log(f.name,"last sound at",(i/rate).toFixed(4)); }
for (const [kind,name,bytes] of cases) {
  const {volume,cents,vAt,pAt} = compare(bytes,kind,name), bad = volume > .05 || cents > 8;
  off += bad;
  console.log((bad ? 'DIFF ' : 'ok   ')+kind.padEnd(4)+name.padEnd(30)+' volume '+volume.toFixed(3)+' @'+vAt+'  pitch '+cents.toFixed(1)+' cents @'+pAt);
}
rmSync(dir,{recursive:true});
console.log(off+' of '+cases.length+' differ');

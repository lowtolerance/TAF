// Writes mile-markers.xm, the demo's music. Every sample is computed here, so
// the tune is original and free to reuse. Run: node examples/soundcheck/compose.js
import { writeFileSync } from 'node:fs';
import { writeXm } from '../../test/fixtures/write.js';

const TAU = Math.PI*2, rate = 22050;
let seed = 1911;
const noise = () => { seed = Math.imul(seed,1664525)+1013904223>>>0; return seed/2147483648-1; };
const make = (seconds,f) => { const x = Float32Array.from({length:Math.round(seconds*rate)},(_,i) => f(i/rate,i)); const m = x.reduce((a,v) => Math.max(a,Math.abs(v)),0); return x.map((v,i) => v/m*.95*Math.min(1,(x.length-i)/200)); };
const at22k = {relative:17,fine:-28};           // C-4 plays a 22,050 Hz sample as recorded

// A plucked string at C4, by delay line.
const period = rate/261.63, whole = Math.floor(period-.5), string = Float32Array.from({length:whole+1},() => noise());
for (let k = 0; k < 2; k++) for (let i = 1; i <= whole; i++) string[i] = (string[i]+string[i-1])/2;
let head = 0, last = 0;
const pluck = make(1.5,() => { const x = string[head]; const y = (x*.62+last*.38)*.9965; last = x; string[head] = y; head = (head+1)%string.length; return x; });
const cycle = (n,f) => Float32Array.from({length:n},(_,i) => f(i/n));
const lead = cycle(64,p => (Math.sin(TAU*p)+.45*Math.sin(TAU*2*p)+.3*Math.sin(TAU*3*p)+.12*Math.sin(TAU*5*p))*.55);
const bass = cycle(64,p => Math.tanh(2.2*(Math.sin(TAU*p)+.5*Math.sin(TAU*2*p+.4)+.2*Math.sin(TAU*3*p)))*.9);
// Four slightly different saws whose beats line up, so the loop has no seam.
const span = 64*128, pad = Float32Array.from({length:span},(_,i) => { let y = 0; for (const c of [127,128,129,130]) for (let h = 1; h < 9; h++) y += Math.sin(TAU*c*h*i/span+c*h)/h**1.5; return y*.16; });
const kick = make(.34,t => Math.sin(TAU*(47*t+3.3*(1-Math.exp(-36*t))))*Math.exp(-9*t)+noise()*.25*Math.exp(-300*t));
let low = 0;
const snare = make(.3,t => { const n = noise(); low += .35*(n-low); return (n-low)*Math.exp(-15*t)+.6*Math.sin(TAU*(182*t+.5*(1-Math.exp(-60*t))))*Math.exp(-22*t); });
let old = 0;
const hat = make(.09,t => { const n = noise(), y = n-old; old = n; return y*Math.exp(-55*t); });
let wash = 0;
const crash = make(1.6,t => { const n = noise(), y = n-wash; wash = n*.8; return y*Math.exp(-2.6*t); });

const env = (...points) => ({points});
const instruments = [
  {name:'Mile Markers',data:pluck,volume:52,pan:88,...at22k,fadeout:900,envelope:env([0,64],[200,64])},
  {name:'an original demo tune',data:bass,loop:64,volume:46,relative:12,fadeout:3000,envelope:env([0,64],[6,50],[40,34])},
  {name:'for TAF audio',data:lead,loop:64,volume:36,pan:150,relative:12,fadeout:900,envelope:{points:[[0,0],[3,64],[30,48],[90,44]],sustain:3},vibrato:{depth:5,rate:7,sweep:40}},
  {name:'',data:pad,loop:span,volume:30,relative:12,fadeout:260,envelope:{points:[[0,0],[40,64],[120,54]],sustain:2}},
  {name:'All samples computed',data:kick,volume:64,...at22k,eight:false}, {name:'in compose.js',data:snare,volume:50,pan:134,...at22k},
  {name:'',data:hat,volume:26,pan:176,...at22k}, {name:'',data:crash,volume:30,pan:110,...at22k},
].map(s => s.envelope && !s.envelope.sustain ? {...s,envelope:{points:s.envelope.points}} : s);

const names = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
const N = s => { const [,l,x,o] = /^([A-G])([#b]?)(\d)$/.exec(s); return names[l]+(x === '#' ? 1 : x === 'b' ? -1 : 0)+Number(o)*12+1; };
// Chords: bass root, then the notes the picking hand walks through.
const chords = {
  Dm:['D2','D3','A3','D4','E4','F4','A4'], Bb:['Bb1','Bb2','F3','D4','E4','F4','A4'], F:['F2','F3','C4','E4','G4','A4','C5'],
  C:['C2','C3','G3','D4','E4','G4','C5'], Gm:['G1','G2','D3','Bb3','D4','F4','A4'], Am:['A1','A2','E3','C4','E4','G4','B4'],
};
const walk = [1,4,6,3,5,2,4,6,1,5,3,6,4,2,5,3];   // threes across the fours
const pads = {Dm:['A3','F4'],Bb:['D4','F4'],F:['C4','A4'],C:['G3','E4'],Gm:['Bb3','D4'],Am:['C4','E4']};
const line = [                                    // [row, note, length]
  [[0,'A4',6],[6,'C5',4],[10,'D5',18],[32,'E5',6],[38,'F5',4],[42,'E5',6],[48,'C5',14]],
  [[0,'D5',6],[6,'F5',4],[10,'A5',16],[26,'G5',6],[32,'F5',6],[38,'E5',4],[42,'C5',6],[48,'D5',15]],
];
function pattern(bars, {pick = true, low = false, kick:k = 0, hats = 0, tune, chordal = false, crash:c = false, fill = false}) {
  const rows = Array.from({length:64},() => new Array(10).fill(null));
  const put = (r,ch,n,i,v,f,p) => { rows[r][ch] = {n:typeof n === 'string' ? N(n) : n,i,v,f,p}; };
  bars.forEach((name,b) => {
    const notes = chords[name], at = b*16;
    for (let s = 0; s < 16; s++) {
      const r = at+s, accent = s%4 === 0 ? 50 : s%3 === 0 ? 42 : 31;
      if (pick) { put(r,0,notes[walk[s]],1,accent); if (r >= 3) put(r,1,notes[walk[(s+13)%16]],1,accent>>2,8,205); }
      if (low && s%2 === 0) put(r,2,notes[0],2,s%4 ? 38 : 50);
      if (hats && (s%4 === 2 || hats > 1 && s%2 === 0 || hats > 2)) put(r,5,49,7,s%4 === 2 ? 30 : 14);
      if (k && ([0,6,10].includes(s) || k > 1 && s === 14 && b%2)) put(r,3,49,5,s ? 54 : 64);
      if (k && (s === 4 || s === 12)) put(r,4,49,6,52);
    }
    if (chordal) pads[name].forEach((n,j) => put(at,7+j,n,4,34));
  });
  if (fill) for (let r = 56; r < 64; r++) put(r,4,49,6,18+(r-56)*6);
  if (c) put(0,9,49,8,34);
  for (const [r,n,len] of tune ?? []) { put(r,6,n,3,40); if (r+len < 64) rows[r+len][6] ??= {n:97}; }
  if (!tune) rows[0][6] = {n:97};
  if (!chordal) { rows[0][7] = {n:97}; rows[0][8] = {n:97}; }
  if (!low) rows[0][2] = {n:97};
  return rows;
}
const A = ['Dm','Bb','F','C'], B = ['Gm','Bb','Dm','C'], D = ['Bb','C','Dm','Am'];
const patterns = [
  pattern(A,{}), pattern(A,{hats:1,chordal:true,fill:true}), pattern(A,{low:true,kick:1,hats:2,crash:true}),
  pattern(B,{low:true,kick:2,hats:2,chordal:true}), pattern(A,{low:true,kick:2,hats:3,chordal:true,tune:line[0],crash:true}),
  pattern(A,{low:true,kick:2,hats:3,chordal:true,tune:line[1]}), pattern(D,{chordal:true,hats:1}), pattern(D,{chordal:true,low:true,hats:2,kick:1,fill:true}),
];
const file = new URL('./mile-markers.xm',import.meta.url);
writeFileSync(file,writeXm({title:'Mile Markers',channels:10,speed:6,tempo:132,orders:[0,1,2,3,4,5,6,7,4,5],restart:2,patterns,instruments}));
console.log('Wrote mile-markers.xm');

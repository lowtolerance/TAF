import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, freq, locate, renderSong, rowSeconds, songSeconds } from '../../examples/taillight/engine.js';
import { demo, pack, unpack } from '../../examples/taillight/song.js';

const sr = 44100;
function sound(inst, n, fx, arg) {
  const engine = new Engine({bpm:120,insts:[{kind:'pluck',decay:.6,bright:.5,pick:.3,drive:0,level:.8,pan:.5,echo:0,room:0,...inst}]},sr);
  const L = new Float32Array(sr), R = new Float32Array(sr);
  engine.note(0,0,n,.8,fx,arg);
  engine.process(L,R);
  return L;
}
function cents(L, n) {
  const period = sr/freq(n), many = Math.max(1,Math.round(2000/period));
  let best = -Infinity, at = 0;
  for (let lag = period*many*.985; lag < period*many*1.015; lag += .02) {
    let sum = 0;
    for (let i = 8000; i < 20000; i++) { const j = i+lag, k = j|0; sum += L[i]*(L[k]+(L[k+1]-L[k])*(j-k)); }
    if (sum > best) { best = sum; at = lag; }
  }
  return 1200*Math.log2(period*many/at);
}

test('strings stay within two cents across the neck', () => {
  for (const n of [28,40,52,64,76,86]) for (const inst of [{},{bright:.15},{drive:.7}])
    assert.ok(Math.abs(cents(sound(inst,n),n)) < 2,n+' '+JSON.stringify(inst));
});
test('a B2 bend settles one semitone higher', () => {
  const L = sound({decay:.9},57,'B',2);
  assert.ok(Math.abs(cents(L.subarray(12000),58)) < 12 || Math.abs(cents(L,58)) < 25);
});
test('palm mutes die sooner than open strings', () => {
  const tail = L => L.subarray(15000,20000).reduce((s,x) => s+x*x,0);
  assert.ok(tail(sound({},45,'M',12)) < tail(sound({},45))/50);
});
test('the demo renders loud, clean and finite', async () => {
  const song = demo(), bytes = await renderSong(song,{from:{order:3,row:0,loop:'song'},seconds:8});
  const pcm = new Int16Array(bytes.buffer,44);
  let peak = 0, sum = 0;
  for (const x of pcm) { peak = Math.max(peak,Math.abs(x)); sum += x*x; }
  assert.ok(peak < 32400 && Math.sqrt(sum/pcm.length) > 3000,String([peak,Math.sqrt(sum/pcm.length)]));
});
test('locate agrees with the sequencer', () => {
  const song = demo(), engine = new Engine(song,sr), from = {order:1,row:60,loop:'song'};
  engine.play(from);
  const n = Math.round(sr*rowSeconds(song)*6.5);
  engine.process(new Float32Array(n),new Float32Array(n));
  const p = locate(song,from,n/sr);
  assert.deepEqual([p.order,p.row],[2,2]);
  assert.deepEqual([engine.at.order,engine.at.row-1],[2,2]);
  assert.equal(locate(song,{order:0,row:0,loop:'song'},songSeconds(song)+.01).order,0);
  assert.equal(locate(song,{order:3,row:0,loop:'pattern'},100).order,3);
});
test('songs survive a round trip and damaged files are repaired', () => {
  const data = JSON.parse(JSON.stringify(pack(demo())));
  assert.deepEqual(pack(unpack(data)),pack(demo()));
  assert.throws(() => unpack({}));
  const bad = unpack({format:'taillight/1',title:7,bpm:1e9,order:[{p:99,sky:-1,name:{}}],insts:[{kind:'exec',decay:'x'}],
    patterns:[{rows:9999,tracks:[[[0,62,1,99,'HH',400],[-4,1],'x',[70,1]]]}]});
  assert.equal(bad.bpm,120); assert.equal(bad.order[0].p,0);
  assert.deepEqual(bad.patterns[0].tracks[0][0],{n:62,i:1,v:null,f:'',a:0});
});

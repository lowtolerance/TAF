import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineBank, encodeWav, Mixer, parsePlay, render } from '../src/index.js';
import { decodeWav } from '../src/sample.js';

const rate = 48000, peak = x => x.reduce((m,v) => Math.max(m,Math.abs(v)),0);
const pitch = (x,from,to) => { let n = -1, first = 0, last = 0; for (let i = from+1; i < to; i++) if (x[i-1] < 0 && x[i] >= 0) { if (++n === 0) first = i; last = i; } return rate*n/(last-first); };
const tone = (hz,seconds = 1,own = 44100) => { const x = Float32Array.from({length:own*seconds},(_,i) => Math.sin(2*Math.PI*hz*i/own)*.5); return encodeWav(x,x,own); };

test('PLAY strings keep BASIC timing, octaves, dots and accidentals', () => {
  const {notes,seconds} = parsePlay('T120 O4 L4 C D8 E. P2 >C# <B- N37');
  assert.deepEqual(notes.map(n => n.note),[60,62,64,73,70,60]);
  assert.deepEqual(notes.map(n => n.at),[0,.5,.75,2.5,3,3.5]);
  assert.equal(seconds,4);
  for (const bad of ['H','O9','L0','T10','','P4','C0',5]) assert.throws(() => parsePlay(bad));
});

test('banks refuse bad sounds and name the field', () => {
  for (const [sound,why] of [[{},/synth, sample, module or fm/],[{synth:{wave:'organ'}},/unknown wave/],[{synth:{freq:1}},/freq must be/],[{synth:{pitch:1}},/unknown field pitch/],
    [{synth:{},gain:9},/gain must be/],[{synth:{},channel:'voice'},/unknown channel/],[{synth:{},loop:'yes'},/loop/],[{sample:'x.wav'},/bytes/],[{sample:new Uint8Array(50)},/WAV/],[{module:new Uint8Array(50)},/Not a MOD/]])
    assert.throws(() => defineBank({hit:sound}),why);
  assert.throws(() => defineBank({'../x':{synth:{}}}),/Sound ID/);
  assert.throws(() => defineBank({}),/1 to 1024/);
  const skipped = [], some = defineBank({good:{synth:{}},bad:{sample:new Uint8Array(9)}},{onskip:id => skipped.push(id)});
  assert.deepEqual([some.ids,skipped],[['good'],['bad']]);
});

test('WAV data survives 16, 24 and 8-bit forms and plays at its own pitch', () => {
  const bank = defineBank({a:{sample:tone(440)},fast:{sample:tone(440,1,22050)}});
  for (const id of bank.ids) assert.ok(Math.abs(pitch(render(bank,id).left,4800,40000)-440) < .5,id);
  assert.ok(Math.abs(pitch(render(bank,[{at:0,play:'a',speed:2}]).left,2400,20000)-880) < 1);
  const wav = new Uint8Array(50), v = new DataView(wav.buffer);
  wav.set(encodeWav(new Float32Array(1),new Float32Array(1),8000).subarray(0,44));
  v.setUint16(22,1,true); v.setUint16(34,24,true); v.setUint32(40,6,true); wav.set([0,0,64,0,0,192],44);
  assert.deepEqual([...decodeWav(wav).data[0]],[.5,-.5]);
});

test('every wave stays finite, level and free of DC at the extremes', () => {
  for (const wave of ['sine','triangle','square','saw','noise','fm']) for (const freq of [20,440,11000]) {
    const bank = defineBank({x:{synth:{wave,freq,hold:.2,decay:.1,duty:.2,drive:1,index:20,lowpass:20000,highpass:10,crush:4,vibrato:12}}});
    const {left} = render(bank,'x');
    assert.ok(left.every(Number.isFinite),wave+freq);
    assert.ok(peak(left) > .05 && peak(left) <= 1,wave+' '+freq+' '+peak(left));
    assert.ok(peak(left.subarray(-4800)) < 1e-4,'silent at the end');
  }
});

test('a pile of loud voices is limited, not clipped', () => {
  const bank = defineBank({loud:{synth:{wave:'saw',freq:110,hold:1,decay:.1},gain:4}});
  const {left} = render(bank,Array.from({length:16},(_,i) => ({at:i*.03,play:'loud'})));
  assert.ok(peak(left) <= .9705,'peak '+peak(left));
  assert.ok(peak(left) > .9);
});

test('level, pan, pause and stop never step the waveform', () => {
  const bank = defineBank({hum:{synth:{wave:'sine',freq:100,hold:4,decay:.1}}}), mixer = new Mixer(bank.assets,rate);
  const l = new Float32Array(rate), r = new Float32Array(rate);
  mixer.start(1,'hum',{pan:1});
  const acts = [() => mixer.setLevel(1,.1),() => mixer.setLevel(1,1),() => mixer.pause(1),() => mixer.resume(1),() => mixer.stop(1)];
  acts.forEach((act,i) => { mixer.render(l.subarray(i*8000,(i+1)*8000),r.subarray(i*8000,(i+1)*8000)); act(); });
  mixer.render(l.subarray(40000),r.subarray(40000));
  let step = 0;
  for (let i = 1; i < rate; i++) step = Math.max(step,Math.abs(r[i]-r[i-1]));
  assert.ok(step < .02,'largest step '+step);
  assert.ok(peak(l) < 1e-6,'panned hard right');
  assert.equal(peak(r.subarray(27000,31900)) < 1e-6,true,'paused is silent');
  assert.equal(mixer.voices.size,0);
});

test('loops continue, one-shots end, and ducking lowers only music', () => {
  const bank = defineBank({bed:{sample:tone(200,.5),loop:true,channel:'music',fadeOut:.2},hit:{synth:{wave:'sine',freq:3000,hold:1,decay:.1},duck:.25,gain:.001}});
  const {left} = render(bank,[{at:0,play:'bed'},{at:2,play:'hit'}],{seconds:5});
  const before = peak(left.subarray(rate,rate*2)), during = peak(left.subarray(rate*2.3,rate*2.9)), after = peak(left.subarray(rate*4.6,rate*5));
  assert.ok(Math.abs(during/before-.25) < .02,String(during/before));
  assert.ok(after/before > .97);
});

test('joining late lands on the same sample position', () => {
  const bank = defineBank({bed:{sample:tone(200,.7),loop:true}});
  const whole = render(bank,'bed',{seconds:4}).left, mixer = new Mixer(bank.assets,rate), l = new Float32Array(rate), r = new Float32Array(rate);
  mixer.start(1,'bed',{at:2});
  mixer.render(l,r);
  for (let i = 9600; i < rate; i += 97) assert.ok(Math.abs(l[i]-whole[rate*2+i]) < 1e-3);
});

test('bank descriptors keep only audio fields and cap expanded synth metadata',()=>{
  const raw = {bits:8,rate:22050,private:'local file'};
  const bank = defineBank({click:{sample:new Uint8Array([128,130]),raw}});
  raw.rate = 10;
  assert.deepEqual(bank.describe()[0].raw,{bits:8,rate:22050});
  const blocks = Array.from({length:8},()=>({play:'N48'.repeat(1200)}));
  assert.throws(()=>defineBank({a:{synth:{layers:blocks}},b:{synth:{layers:blocks}},
    c:{synth:{layers:blocks}},d:{synth:{layers:blocks}}}),/metadata/);
});

test('nonfinite float samples cannot contaminate a shared mix',()=>{
  const bytes = encodeWav(new Float32Array(4),new Float32Array(4),rate);
  const view = new DataView(bytes.buffer);
  view.setUint16(20,3,true);
  view.setUint16(34,32,true);
  view.setFloat32(44,Infinity,true);
  assert.throws(()=>defineBank({bad:{sample:bytes}}),/floating-point/);
});

test('delayed PCM, offline events and a paused countdown agree to one frame',()=>{
  const bank = defineBank({hit:{sample:Uint8Array.of(255,128,128,128),raw:{rate,bits:8}}});
  const mixer = new Mixer(bank.assets,rate);
  const block = frames=>{
    const left = new Float32Array(frames);
    mixer.render(left,new Float32Array(frames));
    return left;
  };
  const schedule = {delayMs:7.5};
  mixer.start(1,'hit',schedule);
  block(100);
  mixer.pause(1);
  assert.equal(peak(block(512)),0);
  mixer.resume(1);
  assert.equal(block(600).findIndex(x=>x!==0),260+mixer.limiter.size);
  mixer.start(2,'hit',schedule);
  block(360);
  mixer.stop(2);
  assert.equal(peak(block(256)),0,'a stop on the onset boundary does not fade in a new sound');
  const event = {at:.01,play:'hit',...schedule};
  assert.equal(render(bank,[event]).left.findIndex(x=>x!==0),840+mixer.limiter.size);
  assert.throws(()=>render(bank,[{...event,delayMs:1001}]),/delayMs/);
});

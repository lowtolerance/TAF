import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRemoteAudio, createSession, defineBank, Mixer } from '../src/index.js';

const bank = defineBank({hum:{synth:{wave:'sine',freq:400,hold:5}}}), peak = x => x.reduce((m,v) => Math.max(m,Math.abs(v)),0);
const tone = (hz,rate,n,from) => Int16Array.from({length:n*2},(_,i) => Math.sin(2*Math.PI*hz*(from+(i>>1))/rate)*12000);
const rough = x => { let m = 0; for (let i = 2; i < x.length; i++) m = Math.max(m,Math.abs(x[i]-2*x[i-1]+x[i-2])); return m; };

test('a stream plays unbroken when its clock and piece sizes are not ours', () => {
  for (const [own,drift] of [[32768,1],[44100,1.004],[48000,.996],[22050,1]]) {
    const mixer = new Mixer(new Map(),48000), l = new Float32Array(48000*4), r = new Float32Array(l.length);
    mixer.open(1);
    let sent = 0;
    for (let at = 0, frame = 0; at < l.length; at += 128) {
      while (frame/60 <= at/48000) { const n = Math.round(own*drift/60); mixer.push(1,tone(300,own,n,sent),own); sent += n; frame++; }
      mixer.render(l.subarray(at,at+128),r.subarray(at,at+128),Math.min(128,l.length-at));
    }
    const x = l.subarray(48000);
    assert.ok(peak(x) > .34 && peak(x) < .38,own+' level '+peak(x));
    assert.ok(rough(x) < .004,own+' no gaps or clicks: '+rough(x));
  }
});

test('a stalled stream falls silent, then catches up instead of lagging', () => {
  const mixer = new Mixer(new Map(),48000), l = new Float32Array(4800), r = new Float32Array(4800);
  mixer.open(1);
  mixer.push(1,tone(300,48000,4800,0),48000);
  mixer.render(l,r); mixer.render(l,r); mixer.render(l,r);
  assert.equal(peak(l),0);
  for (let i = 0; i < 10; i++) mixer.push(1,tone(300,48000,4800,i*4800),48000);
  assert.ok(mixer.voices.get(1).source.count < 48000*.2);
  mixer.render(l,r);
  assert.ok(peak(l) > .3);
});

test('streams obey consent, mute and level, and never cross the wire', async () => {
  const log = [], add = op => (...a) => log.push([op,...a].slice(0,3)), take = () => log.splice(0).map(x => x[0]);
  const s = createSession({sink:{open:add('open'),push:add('push'),stop:add('stop'),level:add('level')}}), stream = s.service.stream();
  stream.push(new Int16Array(4),48000);
  assert.deepEqual(take(),[]);
  s.grant(true); stream.push(new Int16Array(4),48000);
  assert.deepEqual(take(),['open','push']);
  s.service.setLevel('music',.5); s.service.mute(); stream.push(new Int16Array(4),48000); s.service.mute(false);
  assert.deepEqual(take(),['level','stop','open']);
  stream.stop(); stream.push(new Int16Array(4),48000);
  assert.deepEqual(take(),['stop']);
  const sent = [], host = createRemoteAudio({bank,send:b => sent.push(b)});
  host.configure({enabled:true,nonce:1});
  assert.equal(host.service.stream().active,false);
  host.dispose();
});

test('a sound can move while it plays', async () => {
  const mixer = new Mixer(bank.assets,48000), l = new Float32Array(9600), r = new Float32Array(9600);
  mixer.start(1,'hum',{pan:-1}); mixer.render(l,r);
  assert.ok(peak(l) > .4 && peak(r) < 1e-6);
  mixer.adjust(1,{pan:1,gain:.5}); mixer.render(l,r);
  assert.ok(rough(l) < .01);
  assert.ok(peak(l.subarray(400)) < 1e-6 && Math.abs(peak(r.subarray(400))-.25) < .02);
  const sent = [], host = createRemoteAudio({bank,send:b => sent.push(b)});
  host.configure({enabled:true,nonce:1});
  const cue = host.service.play('hum',{pan:0});
  await null; host.drain(); sent.length = 0;
  for (let i = 0; i < 20; i++) cue.adjust({pan:i/20,gain:7});
  await null;
  assert.deepEqual(sent[0].messages,[{op:'adjust',voice:1,gain:4,pan:.95}]);
  host.dispose();
});

test('stream input and mutable host policies cannot bypass bounds', () => {
  const sizes = [], allow = ['effects'];
  const host = createSession({allow,sink:{open(){},stop(){},level(){},push:(id,samples)=>sizes.push(samples.length)}});
  allow.push('music');
  host.grant(true);
  assert.equal(host.service.stream().active,false);
  assert.equal(host.service.setLevel('constructor',1),false);
  const stream = host.service.stream({channel:'effects'});
  stream.push(new Int16Array(3),48000);
  stream.push(new Float32Array(4),48000);
  stream.push(new Int16Array(4),Infinity);
  stream.push(new Int16Array(120000),48000);
  assert.deepEqual(sizes,[48000]);
  host.service.dispose();
  assert.equal(stream.active,false);
});

test('a failed stream adapter becomes silent', () => {
  const host = createSession({sink:{open(){},stop(){},push(){ throw Error('disconnected'); }}});
  host.grant(true);
  const stream = host.service.stream();
  stream.push(new Int16Array(4),48000);
  assert.equal(stream.active,false);
  assert.equal(host.service.supported,false);
  host.service.dispose();
});

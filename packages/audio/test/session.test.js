import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRemoteAudio, createSession, defineBank } from '../src/index.js';

const bank = defineBank({
  theme:{synth:{play:'CDEF'},loop:true,channel:'music'}, rain:{synth:{wave:'noise',hold:2},loop:true,channel:'ambience'},
  hit:{synth:{hold:.02,decay:.02}}, long:{synth:{hold:5}}, vital:{synth:{hold:5},priority:5},
});
const wait = ms => new Promise(done => setTimeout(done,ms));
function setup(options = {}) {
  const log = [], add = op => (...args) => log.push([op,...args]);
  let time = 0;
  const session = createSession({bank,now:() => time,sink:{start:add('start'),stop:add('stop'),pause:add('pause'),resume:add('resume'),level:add('level')},...options});
  return {...session,grant:session.grant,log,tick(s) { time += s; },take:() => log.splice(0)};
}

test('nothing sounds before a grant, and music joins at the right moment', () => {
  const {service,grant,take,tick} = setup();
  const theme = service.play('theme');
  assert.equal(service.play('hit').active,false);
  assert.equal(theme.active,false);
  tick(3);
  assert.deepEqual(take(),[]);
  grant(true);
  assert.deepEqual(take(),[['start',1,'theme',{channel:'music',level:1,at:3}]]);
  assert.equal(theme.active,true);
  grant(false);
  assert.deepEqual(take(),[['stop',1]]);
  theme.stop();
  grant(true);
  assert.deepEqual(take(),[],'stopped music stays stopped');
  service.dispose();
});

test('mute drops effects and brings music back in place', () => {
  const {service,grant,take,tick} = setup();
  grant(true);
  const theme = service.play('theme'), long = service.play('long');
  take(); tick(2);
  service.mute();
  assert.deepEqual(take(),[['stop',1],['stop',2]]);
  service.play('hit');
  tick(2);
  service.mute(false);
  assert.deepEqual(take(),[['start',3,'theme',{channel:'music',level:1,at:4}]]);
  assert.equal(long.active,false);
  service.setLevel('music',0);
  service.setLevel('music',.5);
  assert.equal(take().at(-1)[3].level,.5);
  assert.equal(theme.active,true);
  service.dispose();
});

test('pause holds the clock through a mute', () => {
  const {service,grant,take,tick} = setup();
  grant(true);
  const theme = service.play('theme');
  tick(1); theme.pause(); tick(5);
  assert.equal(theme.elapsed,1);
  service.mute(); service.mute(false);
  assert.equal(take().filter(m => m[0] === 'start').length,1);
  theme.resume();
  assert.deepEqual(take().at(-1),['start',2,'theme',{channel:'music',level:1,at:1}]);
  service.dispose();
});

test('a full mixer gives up its oldest effect, never music or anything more important', () => {
  const {service,grant} = setup({limit:3});
  grant(true);
  const theme = service.play('theme'), vital = service.play('vital'), first = service.play('long'), second = service.play('long');
  assert.deepEqual([theme,vital,first,second].map(c => c.active),[true,true,false,true]);
  service.play('vital');
  assert.equal(second.active,false);
  assert.equal(service.play('hit').active,false);
  service.dispose();
});

test('effects end by themselves and options are kept in range', async () => {
  const {service,grant,take} = setup();
  grant(true);
  const hit = service.play('hit',{pan:9,speed:2,gain:-1});
  assert.deepEqual(take(),[['start',1,'hit',{channel:'effects',level:1,gain:0,pan:1,speed:2}]]);
  await wait(80);
  assert.equal(hit.active,false);
  assert.deepEqual(take(),[]);
  assert.equal(service.play('missing').active,false);
  assert.equal(service.play({toString:() => 'hit'}).active,false);
  service.dispose();
  assert.equal(service.play('hit').active,false);
});

test('the wire carries IDs and numbers, one batch at a time', async () => {
  const sent = [];
  const host = createRemoteAudio({bank,send:batch => sent.push(batch)}), {service} = host;
  service.play('theme');
  await null;
  assert.equal(sent.length,0);
  host.configure({enabled:true,nonce:1});
  await null;
  const [ready,start] = sent.shift().messages;
  assert.equal(ready.op,'ready');
  assert.deepEqual(ready.sounds.map(s => s.id),bank.ids);
  assert.equal(start.asset,'theme');
  assert.ok(JSON.stringify(ready).length < 6000);
  const gone = service.play('long');
  service.play('long');
  gone.stop();
  for (let i = 1; i < 50; i++) service.setLevel('effects',i/50);
  await null;
  assert.equal(sent.length,0,'waits for the transport');
  host.drain();
  await null;
  assert.deepEqual(sent.shift().messages.map(m => [m.op,m.asset,m.level]),[['start','long',.98]]);
  host.configure({enabled:true,nonce:1});
  host.drain();
  await null;
  assert.equal(sent.length,0,'an old grant changes nothing');
  host.configure({enabled:false,nonce:2});
  assert.equal(service.supported,false);
  host.configure({enabled:true,nonce:3});
  await null;
  assert.deepEqual(sent.shift().messages.map(m => m.op),['ready','start'],'the theme returns, the effect does not');
  host.drain();
  service.dispose();
  await null;
  assert.equal(sent.shift().messages.at(-1).op,'stop');
  host.dispose();
});

test('a changed grant invalidates queued announcements and starts on a slow wire', async () => {
  const sent = [], host = createRemoteAudio({bank,send:batch => sent.push(batch)});
  host.service.play('theme');
  host.configure({enabled:'true',nonce:1});
  assert.equal(host.service.supported,false);
  host.configure({enabled:true,nonce:1});
  host.configure({enabled:false,nonce:2});
  await null;
  assert.equal(sent.length,0);
  host.configure({enabled:true,nonce:3});
  await null;
  assert.equal(sent.shift().nonce,3);
  host.configure({enabled:true,nonce:4});
  host.configure({enabled:false,nonce:5});
  host.configure({enabled:true,nonce:4});
  host.drain();
  await null;
  assert.equal(sent.length,0);
  host.dispose();
});

test('expired remote one-shots retire and never start behind a blocked batch', async () => {
  const sent = [], host = createRemoteAudio({bank,send:batch => sent.push(batch)});
  host.configure({enabled:true,nonce:1});
  host.service.play('hit');
  await null;
  assert.equal(sent.shift().messages[1].op,'start');
  host.service.play('hit');
  await wait(120);
  host.drain();
  await null;
  assert.deepEqual(sent.shift().messages,[{op:'stop',voice:1}]);
  host.dispose();
});

test('an effect paused across revocation stays dropped and a muted loop clears any tail', async () => {
  const sent = [], host = createRemoteAudio({bank,send:batch => sent.push(batch)});
  const {service} = host;
  host.configure({enabled:true,nonce:1});
  const effect = service.play('long');
  effect.pause();
  service.play('theme');
  await null;
  host.drain();
  service.mute();
  await null;
  assert.deepEqual(sent.at(-1).messages,[{op:'clear'}]);
  host.drain();
  service.mute(false);
  effect.resume();
  await null;
  assert.equal(effect.active,false);
  assert.deepEqual(sent.at(-1).messages.map(m=>m.asset),['theme']);
  host.drain();
  service.setLevel('music',0);
  await null;
  assert.equal(sent.at(-1).messages[0].immediate,true);
  host.dispose();
});

test('expired tracks cannot exhaust the voice limit before consent', () => {
  const {service,grant,tick,take} = setup({limit:1});
  service.play('hit',{channel:'music'});
  tick(1);
  const theme = service.play('theme');
  grant('true');
  assert.equal(service.supported,false);
  grant(true);
  assert.equal(theme.active,true);
  assert.deepEqual(take().map(m=>m[2]),['theme']);
  service.dispose();
});

test('a failed transport retires the session without interrupting the app', async () => {
  const host = createRemoteAudio({bank,send(){ throw Error('gone'); }});
  const cue = host.service.play('theme');
  host.configure({enabled:true,nonce:1});
  await null;
  assert.equal(host.service.supported,false);
  assert.equal(cue.active,false);
  host.configure({enabled:true,nonce:2});
  assert.equal(host.service.supported,false);
});

test('a lost cue backend revokes live streams and rejects delayed errors from old grants', async () => {
  const failed = [];
  const host = createSession({bank,sink:{
    start() { return new Promise((resolve,reject)=>failed.push(reject)); },
    stop(){}, open(){}, push(){},
  }});
  host.grant(true);
  const stream = host.service.stream(), cue = host.service.play('theme');
  host.grant(false);
  host.grant(true);
  failed.shift()(Error('old device lost'));
  await null;
  assert.equal(cue.active,true);
  assert.equal(stream.active,true);
  failed.shift()(Error('current device lost'));
  await null;
  assert.equal(host.service.supported,false);
  assert.equal(cue.active,false);
  assert.equal(stream.active,false);
  host.service.dispose();
});

test('the delay reserves one voice and freezes during pause before first playback',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {service,grant,tick,take} = setup({limit:1});
  grant(true);
  const cue = service.play('hit',{delayMs:90});
  assert.deepEqual(take(),[['start',1,'hit',{channel:'effects',level:1,delayMs:90}]]);
  assert.equal(cue.elapsed,0);
  assert.equal(cue.active,true);
  for (const delayMs of [-1,1001,NaN,'7']) assert.equal(service.play('hit',{delayMs}).active,false);
  assert.equal(service.play('long',{transient:true}).active,false);
  tick(.03);
  cue.pause();
  tick(2);
  t.mock.timers.tick(2000);
  assert.equal(cue.elapsed,0);
  cue.resume();
  tick(.07);
  t.mock.timers.tick(70);
  assert.ok(Math.abs(cue.elapsed-.01)<1e-9);
  assert.equal(cue.active,true);
  t.mock.timers.tick(100);
  assert.equal(cue.active,false);
  service.dispose();
});

test('a remote cue spends only the remaining delay after drain and discarded hits stay gone',async()=>{
  let time = 0;
  const sent = [], host = createRemoteAudio({bank,now:()=>time,send:b=>sent.push(...b.messages)});
  host.configure({enabled:true,nonce:1});
  await null;
  const audio = host.service;
  audio.play('hit',{delayMs:27,transient:true});
  audio.play('hit',{delayMs:7,maxLateMs:3,transient:true});
  audio.play('hit',{delayMs:100,transient:true}).stop();
  time = .02;
  host.drain();
  await null;
  const starts = sent.filter(m=>m.op==='start');
  assert.equal(starts.length,1);
  assert.equal(starts[0].delayMs,7);
  assert.equal(starts[0].at,undefined);
  host.dispose();
});

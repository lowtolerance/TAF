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

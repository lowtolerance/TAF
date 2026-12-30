import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { previewAudio } from '../../src/dev/preview-audio.js';
import { cleanInput, startServer } from '../../src/dev/server.js';
import { bindSound, cues, voiceLimit } from '../../src/dev/web/percussion.js';

const grant = {type:'audio',enabled:true,nonce:1};
const revoke = {type:'audio',enabled:false,nonce:2};

test('the only browser audio input is an explicit grant or revocation with a valid epoch', () => {
  assert.deepEqual(cleanInput({...grant,asset:'untrusted',level:1}),grant);
  assert.deepEqual(cleanInput(revoke),revoke);
  for (const nonce of [0,-1,1.1,NaN,'1',Number.MAX_SAFE_INTEGER+1])
    assert.equal(cleanInput({...grant,nonce}),null);
  assert.equal(cleanInput({...grant,enabled:'true'}),null);
  assert.equal(cleanInput({type:'audio',op:'start',asset:'kick'}),null);
});

test('the worker bounds outstanding batches and voices, and drops expired hits', async t => {
  const batches = [];
  const host = previewAudio(batch => batches.push(batch));
  t.after(host.dispose);
  const audio = host.service;
  assert.equal(audio.supported,false);
  assert.equal(audio.play('kick').active,false);
  host.configure(grant);
  await Promise.resolve();
  assert.equal(audio.supports('effects'),true);
  assert.equal(audio.supports('music'),false);
  assert.equal(audio.play('unknown').active,false);
  const kick = audio.play('kick');
  for (let i=1; i<voiceLimit; i++) assert.equal(audio.play('hat').active,true);
  assert.equal(audio.play('clap').active,false);
  for (let i=1; i<=100; i++) audio.setLevel('effects',i/200);
  await Promise.resolve();
  assert.deepEqual(batches.shift().messages,[{op:'ready'}]);
  assert.equal(batches.length,0);
  host.drain();
  await Promise.resolve();
  const starts = batches.shift().messages;
  assert.equal(starts.length,voiceLimit);
  assert.ok(starts.every(message => message.op === 'start' && message.level === 0.5));
  kick.stop();
  audio.setLevel('effects',0.8);
  host.drain();
  await Promise.resolve();
  const [stop,...levels] = batches.shift().messages;
  assert.deepEqual(stop,{op:'stop',voice:starts[0].voice});
  assert.equal(levels.length,voiceLimit-1);
  assert.ok(levels.every(message => message.op === 'level' && message.level === 0.8));
  const hit = audio.play('hat');
  await new Promise(resolve => setTimeout(resolve,cues.hat+15));
  assert.equal(hit.active,false);
  host.drain();
  await Promise.resolve();
  assert.deepEqual(batches,[]);
  const tail = audio.play('kick');
  host.configure(revoke);
  host.configure(grant);
  assert.equal(tail.active,false);
  assert.equal(audio.supported,false);
  host.dispose();
  host.configure({...grant,nonce:3});
  assert.equal(audio.supported,false);
});

test('app mute and level survive renewed consent, and app disposal is permanent', async t => {
  const batches = [];
  const host = previewAudio(batch => batches.push(batch));
  t.after(host.dispose);
  const audio = host.service;
  audio.mute();
  host.configure(grant);
  assert.equal(audio.play('clap').active,false);
  audio.setLevel('effects',0.3);
  host.configure(revoke);
  host.configure({...grant,nonce:3});
  assert.equal(audio.muted,true);
  audio.mute(false);
  const voice = audio.play('kick');
  await Promise.resolve();
  assert.equal(batches.shift().messages.at(-1).level,0.3);
  audio.dispose();
  assert.equal(voice.active,false);
  host.drain();
  await Promise.resolve();
  assert.deepEqual(batches.shift().messages,[{op:'revoked'}]);
  host.configure({...grant,nonce:4});
  assert.equal(audio.supported,false);
});

function browser(t,options={}) {
  const button = {setAttribute(k,v) { this[k] = v; }};
  const inputs = [], contexts = [], started = [];
  class Context {
    state = 'running';
    sampleRate = 48000;
    currentTime = 3;
    constructor() { contexts.push(this); }
    resume() { return options.resume?.(); }
    createBuffer(_,length) {
      const samples = new Float32Array(length);
      return {getChannelData:() => samples};
    }
    createGain() { return {gain:{},connect(){},disconnect(){}}; }
    createBufferSource() {
      return {
        connect(gain) { this.gain = gain; },
        start(when) { options.start?.(); this.when = when; started.push(this); },
        stop() { this.stopped = true; },
        disconnect() { this.disconnected = true; },
      };
    }
    close() { this.state = 'closed'; }
  }
  const sound = bindSound(button,data => inputs.push(data),()=>{},options.unsupported ? null : Context);
  t.after(() => sound.reset());
  sound.reset(true);
  const click = (isTrusted=true) => button.onclick({isTrusted});
  return {button,inputs,contexts,started,sound,click};
}

const ready = {op:'ready',nonce:1};
const start = {op:'start',nonce:1,voice:1,asset:'kick',level:1};
test('sound requires a trusted gesture, plays only bounded local samples and revokes immediately', async t => {
  const {button,inputs,contexts,started,sound,click} = browser(t);
  await click(false);
  assert.equal(contexts.length,0);
  await click();
  assert.deepEqual(inputs,[grant]);
  sound.receive(start);
  assert.equal(started.length,0);
  sound.receive(ready);
  assert.equal(button['aria-pressed'],'true');
  for (const asset of ['__proto__','constructor','https://invalid','../app.js',1])
    sound.receive({...start,asset});
  sound.receive({...start,level:Infinity});
  assert.equal(started.length,0);
  const assets = Object.keys(cues);
  for (let i=0; i<=voiceLimit; i++) sound.receive({...start,voice:i+1,asset:assets[i%assets.length]});
  assert.equal(started.length,voiceLimit);
  for (const source of started) {
    const samples = source.buffer.getChannelData(0);
    assert.ok(samples.some(value => Math.abs(value)>0.1));
    assert.ok(samples.every(value => Math.abs(value)<=1));
  }
  const volume = started[0].gain.gain;
  const full = volume.value;
  sound.receive({...start,op:'level',level:0.5});
  assert.equal(volume.value,full/2);
  started[0].onended();
  assert.ok(started[0].disconnected);
  sound.receive({...start,op:'stop',voice:2});
  assert.ok(started[1].stopped);
  await click();
  assert.equal(contexts[0].state,'closed');
  assert.equal(button['aria-pressed'],'false');
  assert.ok(started.every(source => source.disconnected));
  assert.deepEqual(inputs,[grant,revoke]);
  await click();
  sound.receive({...ready,nonce:3});
  sound.receive(start);
  assert.equal(started.length,voiceLimit);
  sound.receive({op:'revoked',nonce:3});
  assert.equal(contexts[1].state,'closed');
  assert.equal(button.disabled,true);
});

test('loss of the backend and pending gestures on a replaced session leave the preview silent', async t => {
  const unsupported = browser(t,{unsupported:true});
  assert.equal(unsupported.button.disabled,true);
  let finish;
  const pending = browser(t,{resume:() => new Promise(resolve => { finish = resolve; })});
  const click = pending.click();
  pending.sound.reset(true);
  finish();
  await click;
  assert.equal(pending.contexts[0].state,'closed');
  assert.deepEqual(pending.inputs,[]);
  const denied = browser(t,{resume:() => Promise.reject(new Error('denied'))});
  await denied.click();
  assert.equal(denied.contexts[0].state,'closed');
  assert.deepEqual(denied.inputs,[]);
  const broken = browser(t,{start() { throw Error('device lost'); }});
  await broken.click();
  broken.sound.receive(ready);
  broken.sound.receive(start);
  assert.deepEqual(broken.inputs,[grant,revoke]);
  assert.equal(broken.contexts[0].state,'closed');
  assert.equal(broken.button['aria-pressed'],'false');
});

test('HTTP preview grants are per worker, scoped to a generation and separate from terminal cells', async t => {
  const project = mkdtempSync(join(tmpdir(),'taf-audio-'));
  const entry = join(project,'app.mjs');
  writeFileSync(entry,`
    export default async function app(ui) {
      const audio = ui.services.audio;
      let count = 0;
      while (await ui.key()) {
        if (!audio.play('kick').active) {
          ui.screen.put(0,0,'silent '+ ++count);
          ui.flush();
        }
      }
    }
  `);
  const app = {name:'Audio',entry,exportName:'default',path:'app.mjs',icon:'code'};
  const server = await startServer({apps:[app],project,port:0,watch:false});
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(),10000);
  t.after(async () => {
    clearTimeout(timeout);
    controller.abort();
    await server.close();
    rmSync(project,{recursive:true,force:true});
  });
  async function connect() {
    const response = await fetch(server.url+'/events?app=0&cols=40&rows=15',{signal:controller.signal});
    const lines = createInterface({input:Readable.fromWeb(response.body)})[Symbol.asyncIterator]();
    async function next() {
      for (;;) {
        const {value,done} = await lines.next();
        assert.equal(done,false);
        if (value.startsWith('data: ')) return JSON.parse(value.slice(6));
      }
    }
    const {id,generation} = await next();
    async function send(data,status=204) {
      const result = await fetch(server.url+'/input',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,generation,...data}),signal:controller.signal});
      assert.equal(result.status,status);
    }
    return {next,send};
  }
  const a = await connect(), b = await connect();
  const key = {type:'keys',keys:[{name:'enter'}]};
  await a.send({...grant,generation:0},409);
  await a.send(grant);
  assert.deepEqual(await a.next(),{type:'audio',...ready});
  await a.send(key);
  assert.deepEqual(await a.next(),{type:'audio',...start});
  await b.send(key);
  assert.match((await b.next()).ch.join(''),/^silent 1/);
  await a.send(revoke);
  await a.send(key);
  assert.match((await a.next()).ch.join(''),/^silent 1/);
});

test('preview spends queued time once and schedules all four buffers on the tab clock',async t=>{
  let now = 10;
  t.mock.method(performance,'now',()=>now);
  const {sound,click,started} = browser(t);
  const batches = [];
  const host = previewAudio(batch=>batches.push(batch));
  t.after(host.dispose);
  await click();
  host.configure(grant);
  await Promise.resolve();
  const deliver = ()=>{ const batch = batches.shift(); for (const m of batch.messages) sound.receive({...m,nonce:batch.nonce}); };
  deliver();
  for (const delayMs of [-1,NaN,1001,'7']) sound.receive({...start,delayMs});
  assert.equal(started.length,0);
  const expired = host.service.play('hat',{delayMs:1,maxLateMs:2});
  const handles = Object.keys(cues).map(id=>host.service.play(id,{delayMs:12,maxLateMs:5}));
  now += 5;
  host.drain();
  await Promise.resolve();
  deliver();
  assert.equal(expired.active,false);
  assert.deepEqual(started.map(s=>s.when),[3.007,3.007,3.007,3.007]);
  handles[0].stop();
  host.drain();
  await Promise.resolve();
  deliver();
  assert.ok(started[0].stopped);
  sound.mute();
  assert.ok(started.every(s=>s.stopped));
});

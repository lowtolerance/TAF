import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { bindSound } from '../src/web/bind.js';
import { createPageAudio } from '../src/web/page.js';
import { createPlayer } from '../src/web/player.js';
import { createEngine } from '../src/web/engine.js';
import { defineBank } from '../src/bank.js';

class Context {
  state = 'running';
  audioWorklet = {addModule:async () => {}};
  async resume() {}
  close() { this.state = 'closed'; }
}
class Node {
  messages = [];
  port = {postMessage:m => this.messages.push(m)};
  connect() {}
  disconnect() {}
}
function environment(t) {
  const replace = {AudioContext:Context,AudioWorkletNode:Node,document:new EventTarget()};
  for (const [key,value] of Object.entries(replace)) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(() => { if (old) Object.defineProperty(globalThis,key,old); else delete globalThis[key]; });
  }
}
const ready = {op:'ready',sounds:[{id:'track',kind:'module',channel:'music',bytes:8,seconds:10,loop:true}]};
const start = {op:'start',asset:'track',voice:1,channel:'music',level:1,at:2};
const click = {isTrusted:true};

test('the Sound button needs consent and a current handshake, including after device loss', async t => {
  environment(t);
  const button = {setAttribute(name,value) { this[name] = value; }}, sent = [], received = [];
  let lose;
  const sound = bindSound(button,m=>sent.push(m),()=>{}, {open:async ({onlost}) => {
    lose = onlost;
    return {receive:m=>received.push(m),close(){}};
  }});
  t.after(()=>sound.reset());
  sound.reset(true);
  await button.onclick({isTrusted:false});
  assert.deepEqual(sent,[]);
  await button.onclick(click);
  assert.deepEqual(sent,[{type:'audio',enabled:true,nonce:1}]);
  sound.receive({...start,nonce:1});
  sound.receive({...ready,nonce:0});
  assert.equal(received.length,0);
  sound.receive({...ready,nonce:1});
  sound.receive({...ready,nonce:1});
  sound.receive({op:'open',nonce:1});
  sound.receive({...start,nonce:1});
  assert.deepEqual(received.map(m=>m.op),['ready','start']);
  assert.equal(button['aria-pressed'],'true');
  const first = lose;
  lose();
  assert.deepEqual(sent.at(-1),{type:'audio',enabled:false,nonce:2});
  await button.onclick(click);
  first();
  assert.ok(sound.player);
  sound.receive({op:'revoked',nonce:3});
  assert.equal(sound.player,undefined);
  assert.equal(button.disabled,true);
});

test('closing during startup does not grant a stale device', async t => {
  environment(t);
  let finish, closed = false;
  const button = {setAttribute(){}}, sent = [];
  const sound = bindSound(button,m=>sent.push(m),()=>{}, {open:()=>new Promise(resolve=>{ finish = resolve; })});
  const opening = button.onclick(click);
  sound.reset(true);
  finish({close(){ closed = true; }});
  await opening;
  assert.equal(closed,true);
  assert.equal(sent.length,0);
});

test('autoplay failure and worklet errors release the context', async () => {
  for (const resume of [() => { throw Error('blocked'); },async () => { throw Error('blocked'); }]) {
    let context;
    class Blocked extends Context { constructor(){ super(); context = this; } }
    Blocked.prototype.resume = resume;
    await assert.rejects(createPlayer({Context:Blocked,Node}),/blocked/);
    assert.equal(context.state,'closed');
  }
  let lost = 0;
  const player = await createPlayer({Context,Node,onlost(){ lost++; }});
  player.node.port.onmessage({data:{op:'error'}});
  player.node.onprocessorerror();
  assert.equal(lost,1);
  assert.equal(player.context.state,'closed');
});

test('music in flight coalesces controls, respects pause and never resumes after stop', async () => {
  let finish;
  const player = await createPlayer({Context,Node,load:()=>new Promise(resolve=>{ finish = resolve; })});
  const send = player.receive;
  send(ready);
  send(start);
  send({...start,voice:2});
  send({op:'stop',voice:2});
  send({op:'pause',voice:1});
  for (let n = 1; n <= 1000; n++) send({op:'level',voice:1,level:n/2000});
  finish(new Uint8Array(8));
  await turn();
  assert.deepEqual(player.node.messages.map(m=>m.op),['asset']);
  send({op:'resume',voice:1});
  assert.deepEqual(player.node.messages.map(m=>m.op),['asset','start']);
  assert.equal(player.node.messages[1].level,.5);
  assert.ok(player.node.messages[1].at >= 2);
  send({op:'clear'});
  assert.equal(player.voices,0);
  player.close();
});

test('a failed asset cannot revive on a later request and closing invalidates outstanding loads', async () => {
  let finish, calls = 0;
  const player = await createPlayer({Context,Node,load() {
    if (!calls++) throw Error('missing');
    return new Promise(resolve=>{ finish = resolve; });
  }});
  player.receive(ready);
  player.receive(start);
  await turn();
  assert.equal(player.voices,0);
  player.receive({...start,voice:2});
  player.close();
  finish(new Uint8Array(8));
  await turn();
  assert.equal(player.voices,0);
  assert.equal(player.node.messages.some(m=>m.op==='start'),false);
});

test('clear cuts long fade and delay tails, while explicit stop keeps its fade', () => {
  const bank = defineBank({tone:{synth:{wave:'sine',freq:500},loop:true,fadeOut:25,echo:1}});
  const engine = createEngine(48000), left = new Float32Array(48000), right = new Float32Array(48000);
  engine.receive({op:'asset',asset:bank.get('tone')});
  engine.receive({op:'start',voice:1,asset:'tone'});
  engine.mixer.render(left,right);
  engine.receive({op:'stop',voice:1});
  engine.mixer.render(left,right);
  assert.ok(left.some(x=>x!==0));
  engine.receive({op:'clear'});
  engine.mixer.render(left,right);
  assert.ok(left.every(x=>x===0));
});

test('in-page audio releases the device on hide and needs a new gesture', async t => {
  environment(t);
  const bank = defineBank({tone:{synth:{wave:'sine',freq:500},loop:true}});
  const page = createPageAudio({bank});
  t.after(()=>page.close());
  const cue = page.service.play('tone');
  assert.ok(await page.start());
  assert.equal(cue.active,true);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(cue.active,false);
  assert.equal(page.running,false);
  assert.equal(await page.start(),false);
  document.hidden = false;
  assert.equal(page.running,false);
  assert.ok(await page.start());
  assert.equal(cue.active,true);
  page.service.dispose();
  assert.equal(page.running,false);
  assert.equal(await page.start(),false);
});

test('a slow download primes the next tick and never replays an old hit',async()=>{
  let resolve;
  const player=await createPlayer({Context,Node,load:()=>new Promise(done=>{resolve=done;})});
  player.receive(ready);
  player.receive({...start,transient:true});
  assert.equal(player.voices,0);
  resolve(new Uint8Array(8));
  await turn();
  assert.deepEqual(player.node.messages.map(m=>m.op),['asset']);
  player.receive({...start,voice:2,transient:true});
  assert.deepEqual(player.node.messages.map(m=>m.op),['asset','start']);
  player.close();
});

test('in-page tick delay reflects the browser audio context',async t=>{
  environment(t);
  Context.prototype.baseLatency=.01;
  Context.prototype.outputLatency=.02;
  t.after(()=>{delete Context.prototype.baseLatency;delete Context.prototype.outputLatency;});
  const page=createPageAudio();
  assert.equal(await page.start(),true);
  assert.equal(page.service.latencyMs,30);
  page.close();
});

test('a 7 ms delay targets the context clock and lands inside a worklet block',async t=>{
  class TimedContext extends Context { currentTime = 1; sampleRate = 48000; }
  const bank = defineBank({hit:{sample:Uint8Array.of(255,128,128,128),raw:{rate:48000,bits:8}}});
  const player = await createPlayer({Context:TimedContext,Node,load:id=>bank.get(id).data});
  t.after(()=>player.close());
  player.receive({op:'ready',sounds:bank.describe()});
  await turn();
  const hit = {op:'start',asset:'hit',voice:1,channel:'effects',level:1,delayMs:7,maxLateMs:2};
  for (const delayMs of [NaN,-1,1001,null,'7']) player.receive({...hit,delayMs});
  assert.equal(player.voices,0);
  player.receive({...hit,startFrame:1});
  const [asset,request] = player.node.messages;
  assert.equal(request.startFrame,48336,'the receiver assigns the target frame');
  const engine = createEngine(48000);
  engine.receive(asset);
  // One quantum elapsed on the port. Only 208 frames of the wait remain.
  engine.receive(request,48128);
  const left = new Float32Array(512);
  engine.mixer.render(left,new Float32Array(512));
  assert.equal(left.findIndex(x=>x!==0),208+engine.mixer.limiter.size);
  engine.receive({...request,voice:2},48480);
  assert.equal(engine.mixer.voices.has(2),false,'a late worklet delivery misses the budget');
});

test('downloads and pause consume only unpaused audio time before onset',async t=>{
  let finish;
  class TimedContext extends Context { currentTime = 1; sampleRate = 48000; }
  const player = await createPlayer({Context:TimedContext,Node,load:()=>new Promise(r=>{finish=r;})});
  t.after(()=>player.close());
  player.receive(ready);
  player.receive({...start,delayMs:100});
  player.context.currentTime = 1.03;
  player.receive({op:'pause',voice:1});
  finish(new Uint8Array(8));
  await turn();
  player.context.currentTime = 2.03;
  player.receive({op:'resume',voice:1});
  const message = player.node.messages.at(-1);
  assert.equal(message.startFrame,100800);
  assert.equal(message.at,2);
});

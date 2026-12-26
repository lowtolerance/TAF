// Real view clocks and session drains, in-memory links. Exercise the shipped
// reference app without contacting a BBS or enabling a playback device.
import assert from 'node:assert/strict';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {setImmediate as turn,setTimeout as wait} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession, Disconnected} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import harbor from '../examples/harbor/app.js';

const quick = process.argv.includes('--quick');
const allStill = process.argv.includes('--still');
const round = x=>Math.round(x*100)/100;
function stats(values) {
  const sorted = values.slice().sort((a,b)=>a-b);
  const p = n=>round(sorted[Math.ceil(n*values.length)-1]);
  return {n:values.length,p50:p(.5),p95:p(.95),p99:p(.99),max:p(1)};
}
const frames = [], input = [], stalled = [];
let bytes = 0, cells = 0, peakRSS = 0, cues = 0;
function caller(i) {
  const profile = ['ansi','modern','ansi','web'][i%4];
  const grid = profile === 'web', plain = i%8===0, slow = i%5===1;
  const wire = new MemoryTransport({caps:makeCaps(profile),cells:grid,capacity:slow ? 1 : 64});
  const session = new TerminalSession(wire,{plain,diagnostics:true});
  const mode = allStill || i%8===3 ? 'reduced' : 'full';
  const still = plain || mode==='reduced';
  const text = ()=>session.screen.ch.join('');
  let samples = 0, count = 0;
  function record() {
    const {inputSamples,lastInputToFlushMs} = session.diagnostics;
    if (inputSamples > samples) {
      (slow ? stalled : input).push(lastInputToFlushMs);
      samples = inputSamples;
    }
  }
  const audio = {play(asset) {
    assert.equal(asset,'kick');
    cues++;
    return {active:false}; // Deliberately unavailable adapter.
  }};
  const done = runApp(session,ui=>harbor(ui,{mode,onFrame({durationMs}) {
    count++;
    frames.push(durationMs);
    record();
  }}),{audio});
  done.catch(()=>{}); // Checked at teardown.
  function drain() {
    for (const frame of wire.take()) {
      if (grid) cells+=frame.cols*frame.rows;
      else {
        bytes+=frame.length;
        if (plain) assert.ok(!frame.includes(27),'plain caller received an escape');
      }
    }
    record();
  }
  function send(ch) { wire.send(grid ? {name:'char',ch} : wire.caps.encode(ch)); }
  assert.match(text(),/NIGHT HARBOR/);
  return {session,wire,done,still,slow,text,send,drain,get frames(){return count;}};
}

const delay = monitorEventLoopDelay({resolution:10});
const rss = () => Math.round(process.memoryUsage().rss/1048576);
const started = performance.now(), cpu = process.cpuUsage(), initialRSS = rss();
const callers = Array.from({length:200},(_,i)=>caller(i));
delay.enable();
const drain = setInterval(()=>{
  for (const c of callers) if (!c.slow) c.drain();
  peakRSS = Math.max(peakRSS,rss());
},80);

async function settle() {
  for (let i=0;i<512;i++) {
    await turn();
    if (callers.every(c=>c.session.reading && c.session.queue.length===0)) return;
  }
  assert.fail('Session stalled or disconnected');
}

let sent = 0;
async function batch(key,check) {
  // Offer simultaneous input in ten bursts of twenty. The same command
  // must become visible even when the last frame has not drained.
  for (let i=0;i<callers.length;i+=20) {
    for (const c of callers.slice(i,i+20)) {
      if (Array.isArray(key)) c.wire.resize(...key);
      else c.send(key);
      sent++;
    }
    await turn();
  }
  await settle();
  for (const c of callers) {
    assert.match(c.text(),typeof check==='function' ? check(c) : check);
    c.drain();
  }
}
try {
  await settle();
  for (const c of callers) if (!c.slow) c.drain();
  // A one-slot receiver withholds acknowledgement across a whole command.
  // Release it periodically during the longer live-clock portion.
  const live = quick ? 1 : 22;
  for (let n=0;n<live;n++) {
    await wait(quick ? 100 : 320);
    if (n+1<live) for (const c of callers) if (c.slow) c.drain();
  }
  for (const c of callers) if (c.still) assert.equal(c.frames,1);
  await batch('d',/D Night/);
  await batch('d',/D Dawn/);
  await batch('p',c=>c.still ? /Still view/ : /P Play/);
  await batch('p',c=>c.still ? /Still view/ : /P Pause/);
  await batch([40,14],/NIGHT HARBOR/);
  await batch([80,25],/NIGHT HARBOR/);
  await batch('r',c=>c.still ? /Still view/ : /Sailing/);
  if (!quick) await wait(400);
  clearInterval(drain);
  for (const c of callers) c.drain();
  await Promise.all(callers.map(async (c,i)=>{
    if (i%8<4) {
      c.wire.close();
      await assert.rejects(c.done,Disconnected);
    } else {
      c.send('q');
      await c.done;
      c.session.close();
    }
    assert.equal(c.session.reading,false);
    assert.equal(c.session.diagnostics.overflows,0);
    assert.equal(c.session.queue.length,0);
    assert.deepEqual(c.wire.eventNames(),[]);
    if (c.slow) assert.ok(c.session.diagnostics.blockedWrites>0);
  }));
  delay.disable();
  const usage = process.cpuUsage(cpu);
  const metrics = callers.map(c=>c.session.diagnostics);
  const total = key=>metrics.reduce((n,s)=>n+s[key],0);
  console.log(JSON.stringify({node:process.version,platform:process.platform,quick,
    sessions:callers.length,profiles:{cp437:100,modern:50,cell:50},plain:25,
    still:callers.filter(c=>c.still).length,slow:40,disconnects:100,exits:100,commands:sent,
    elapsedMs:round(performance.now()-started),cpuMs:round((usage.user+usage.system)/1000),
    rssMiB:{initial:initialRSS,peakSample:peakRSS,end:rss()},bytes,cells,cues,
    queueHighWater:Math.max(...metrics.map(s=>s.queueHighWater)),overflows:total('overflows'),
    blockedWrites:total('blockedWrites'),deferredFlushes:total('deferredFlushes'),
    frameMs:stats(frames),inputToFlushMs:stats(input),slowInputToFlushMs:stats(stalled),
    eventLoopP99Ms:round(delay.percentile(99)/1e6)},null,2));
} finally {
  clearInterval(drain);
  delay.disable();
  for (const c of callers) c.session.close();
  await Promise.allSettled(callers.map(c=>c.done));
}

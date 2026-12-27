import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {openPreviewSession} from '@lowtolerance/taf/dev';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {presentation} from '../../src/session/presentation.js';
import {createTestClock} from '@lowtolerance/taf/testing';
import {viewLoop} from '../../src/game/view-loop.js';
import {playbackClock} from '../../src/dev/playback-clock.js';

test('slow motion scales existing deadlines and never polls a paused or idle view',()=>{
  const host = createTestClock(), clock = playbackClock(host);
  const events = [];
  const event = name=>()=>events.push([name,clock.now()]);
  clock.setTimeout(event('late'),125);
  clock.setTimeout(event('early'),100);
  const cancel = clock.setTimeout(event('cancelled'),20);
  clock.clearTimeout(cancel);
  assert.equal(host.pending,1);
  host.advance(10);
  clock.speed(0.1);
  host.advance(100);
  assert.equal(clock.now(),20);
  clock.speed(0.25);
  host.advance(160);
  clock.speed(0);
  host.advance(10000);
  assert.equal(clock.now(),60);
  assert.equal(host.pending,0);
  clock.advance(35);
  assert.deepEqual(events,[]);
  clock.advance();
  assert.deepEqual(events,[['early',100]]);
  clock.speed(0.5);
  host.advance(50);
  assert.deepEqual(events,[['early',100],['late',125]]);
  assert.equal(host.pending,0);
  clock.speed(1);
  clock.setTimeout(event('after close'),1);
  clock.close();
  assert.equal(host.pending,0);
});

test('a manual step is bounded and newly scheduled work waits for the next turn',()=>{
  const clock = playbackClock(createTestClock());
  let calls = 0;
  function repeat() {
    calls++;
    clock.setTimeout(repeat,0);
  }
  clock.advance();
  assert.equal(clock.now(),16);
  clock.setTimeout(repeat,1100);
  clock.advance();
  assert.equal(clock.now(),1016);
  assert.equal(calls,0);
  clock.advance();
  assert.equal(clock.now(),1116);
  assert.equal(calls,1);
  clock.advance(1);
  assert.equal(calls,2);
  clock.close();
});

test('pausing a timed read does not pause or consume a blocked transport timeout',async()=>{
  const host = createTestClock(), clock = playbackClock(host);
  const wire = new MemoryTransport({cells:true,capacity:1});
  const session = new TerminalSession(wire,{clock:host});
  presentation.get(session).viewClock = clock;
  clock.speed(0);
  const read = session.key(100);
  session.flush();
  host.advance(4999);
  assert.ok(session.reading);
  clock.advance(100);
  assert.equal(await read,null);
  assert.equal(session.closed,false);
  host.advance(1);
  assert.equal(session.closed,true);
  assert.equal(host.pending,0);
  clock.close();
});

test('live playback drives the same view, timed reads, key input and resume',async t=>{
  const directory = mkdtempSync(join(tmpdir(),'taf playback '));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:5}));
  const entry = join(directory,'view.mjs');
  writeFileSync(entry,`
    import {runView,createElement} from ${JSON.stringify(import.meta.resolve('@lowtolerance/taf'))};
    export default function view(ui) {
      let keys=0;
      return runView(ui,ctx=>createElement('text',{},keys+' '+Math.round(ctx.animationMs)),{
        pointer:true,tickMs:40,
        onKey({key}) { if (key.name==='escape') keys++; }
      });
    }
  `);
  const events = new EventEmitter();
  let keys, time, frames = 0;
  async function until(test) {
    const signal = AbortSignal.timeout(10000);
    while (!test()) await once(events,'frame',{signal});
  }
  const options = {directory,entry,onFrame({frame}) {
    [keys,time] = frame.ch.join('').trim().split(' ').map(Number);
    frames++;
    events.emit('frame');
  }};
  await assert.rejects(openPreviewSession({...options,clock:'yes'}),{code:'TAF_OPTIONS'});
  const regular = await openPreviewSession(options);
  assert.equal(regular.speed(0),false);
  assert.equal(regular.advance(1),false);
  await regular.close();
  const live = await openPreviewSession({...options,clock:true});
  t.after(()=>live.close());
  for (const value of [-1,2,'0',null,NaN,Infinity]) assert.equal(live.speed(value),false);
  for (const value of [0.5,-1,0,1001,'5',NaN]) assert.equal(live.advance(value),false);
  assert.equal(live.speed(0),true);
  assert.equal(live.key({name:'escape'}),true);
  await until(()=>keys===1);
  const paused = frames, start = time;
  await delay(90);
  assert.equal(frames,paused);
  assert.equal(live.advance(9),true);
  assert.equal(live.advance(),true);
  await until(()=>frames>paused);
  assert.equal(time,start+40);
  assert.equal(live.advance(100),true);
  await until(()=>frames>paused+1);
  assert.equal(time,start+140);
  assert.equal(live.speed(1),true);
  await until(()=>frames>paused+2);
  assert.equal(keys,1);
  assert.ok(time>=start+180);
  await live.close();
  assert.equal(live.speed(1),false);
  assert.equal(live.advance(),false);
});

test('next advances a timeline without a periodic input timeout',async t=>{
  const events = new EventEmitter();
  const signal = AbortSignal.timeout(10000);
  const live = await openPreviewSession({
    directory:fileURLToPath(new URL('../../examples/light-table/',import.meta.url)),
    entry:'app.js',cols:40,rows:14,clock:true,inspect:true,
    onFrame({inspector,frame}) {
      if (/Night +\/ +Summit/.test(frame.ch.join('')))
        events.emit('night',inspector.motion.timelines[0].positionMs);
    },
  });
  t.after(()=>live.close());
  const next = ()=>once(events,'night',{signal}).then(([ms])=>ms);
  live.speed(0);
  live.key({name:'char',ch:'n'});
  const initial = await next();
  for (let i=1;i<=3;i++) {
    assert.equal(live.advance(),true);
    assert.equal(Math.round((await next()-initial+12000)%12000),125*i);
  }
});

test('paused Pulse Lab shows the last step when its Studio host drains',async t=>{
  const frames=new EventEmitter(), signal=AbortSignal.timeout(10000);
  const hold=Promise.withResolvers();
  let start;
  const live=await openPreviewSession({
    directory:fileURLToPath(new URL('../../examples/pulse-lab/',import.meta.url)),
    entry:'src/app.js',cols:160,rows:50,clock:true,debug:true,
    async onFrame({frame,debug}) {
      const text=frame.ch.join('');
      if (/Idle/.test(text) && /Target 8,3/.test(text)) frames.emit('ready');
      const age=/Ping (\d+)ms/.exec(text);
      if (!age) return;
      if (start===undefined) {
        start=debug.frame.simulation.tick;
        frames.emit('held',Number(age[1]));
        await hold.promise;
      } else frames.emit('latest',debug.frame.simulation.tick,Number(age[1]));
    },
  });
  t.after(()=>{hold.resolve();return live.close();});
  // Match Studio's explicit pause, with no warm-up step to drain late ticks.
  const ready=once(frames,'ready',{signal});
  assert.equal(live.speed(0),true);
  assert.equal(live.key({name:'char',ch:'b'}),true);
  await ready;
  const held=once(frames,'held',{signal});
  assert.equal(live.key({name:'char',ch:' '}),true);
  assert.deepEqual(await held,[0]);
  const latest=once(frames,'latest',{signal});
  // All three commands reach the worker before the acknowledgement of Ping 0ms.
  for (let i=0;i<3;i++) assert.equal(live.advance(100),true);
  hold.resolve();
  assert.deepEqual(await latest,[start+6,300]);
  const resumed=once(frames,'latest',{signal});
  assert.equal(live.speed(1),true);
  const [tick,age]=await resumed;
  assert.ok(tick>start+6 && age>300);
});

test('a delayed alarm cannot add an overdue tick to input entered after Studio pauses',()=>{
  for (const lag of [0,49.9,50,57,104]) {
    const wall=createTestClock();
    let delayMs=0;
    // Simulate a pause message arriving before the already due wall alarm.
    const timers=playbackClock({...wall,now:()=>wall.now()+delayMs});
    const actions=[];
    const loop=viewLoop({tickRate:20,maxFPS:20,update(dt,tick,items) {
      if (items.length) actions.push([tick,...items]);
    }},{timers,now:timers.now,paint(){},fail(error){throw error;}});
    loop.start();
    wall.advance(50);
    delayMs=lag;
    timers.speed(0);
    const start=loop.controls.tick;
    assert.equal(wall.pending,0);
    assert.ok(loop.controls.enqueue('ping'));
    wall.advance(1000);
    timers.advance(100);
    assert.equal(loop.controls.tick-start,2,'paused ping, late by '+lag+' ms');
    assert.equal(start,1+Math.floor(lag/50));
    assert.deepEqual(actions,[[start+1,'ping']]);
    assert.equal(loop.controls.dropped,0);
    loop.close();
    timers.close();
    assert.equal(wall.pending,0);
  }
});

test('Studio keeps one catch-up budget for a direct step and does no work on shutdown',()=>{
  const wall=createTestClock();
  let lag=0;
  const timers=playbackClock({...wall,now:()=>wall.now()+lag});
  const loop=viewLoop({tickRate:20,maxSteps:2,update(){}},
    {timers,now:timers.now,paint(){},fail(error){throw error;}});
  loop.start();
  lag=150;
  timers.advance(100);
  assert.equal(loop.controls.tick,2);
  assert.equal(loop.controls.dropped,3);
  timers.speed(1);
  lag+=150;
  timers.close();
  assert.equal(loop.controls.tick,2);
  assert.equal(wall.pending,0);
  loop.close();
});

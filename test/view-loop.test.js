import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,runView} from '@lowtolerance/taf';
import {captureApp,assertCleanCapture,createTestClock} from '@lowtolerance/taf/testing';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';
import {presentation} from '../src/session/presentation.js';
const draw=ctx=>h('text',{},String(ctx.simulation.tick));

for (const profile of ['ansi','modern','web']) test('ordered bounded actions and pause on '+profile,async()=>{
  const log=[];
  let controls;
  const report=await captureApp(ui=>runView(ui,draw,{
    simulation:{tickRate:20,maxFPS:10,maxActions:2,maxSteps:3,
      update(dt,tick,actions,ctx) {
        controls=ctx.simulation;
        log.push([dt,tick,...actions]);
      }},
    onKey({key},ctx) {
      const loop=ctx.simulation;
      if (key.ch==='p') loop.pause();
      else if (key.ch==='r') loop.resume();
      else loop.enqueue(key.name);
    },
  }),{profile,mouse:false,steps:[{key:'left'},{key:'up'},{key:'right'},{advance:50},
    {key:'p'},{advance:500},{key:'r'},{advance:250}]});
  assert.deepEqual(log,[[50,1,'left','up'],[50,2],[50,3],[50,4]]);
  assert.equal(controls.rejected,1);
  assert.equal(controls.dropped,2);
  assert.equal(controls.enqueue('late'),false);
  assertCleanCapture(report);
});

test('blocked output skips paints while ticks continue, then releases the reader',async()=>{
  const clock=createTestClock(), wire=new MemoryTransport({cells:true,capacity:1});
  const session=new TerminalSession(wire,{clock});
  presentation.get(session).viewClock=clock;
  let draws=0, ticks=0;
  const task=runApp(session,ui=>runView(ui,ctx=>{draws++;return draw(ctx);},{
    simulation:{tickRate:20,maxFPS:20,update(dt,n,actions,ctx){ticks=n;if(n===5)ctx.exit(5);}},
  }));
  await turn();
  clock.advance(150);
  await turn();
  assert.equal(draws,1);
  assert.equal(ticks,3);
  wire.take();
  clock.advance(50);
  await turn();
  assert.equal(draws,2);
  clock.advance(50);
  assert.equal(await task,5);
  session.close();
  assert.equal(clock.pending,0);
  assert.equal(session.reading,false);
});

test('a child suspends its parent without a catch-up burst',async()=>{
  const log=[];
  const report=await captureApp(ui=>runView(ui,draw,{
    simulation:{tickRate:20,update(dt,n){log.push(n);}},
    onKey:()=>ui.push(child=>runView(child,()=>h('text',{},'Child'),{onKey:(_,ctx)=>ctx.exit()})),
  }),{profile:'ansi',steps:[{advance:50},{key:'enter'},{advance:1000},{key:'escape'},{advance:50}]});
  assert.deepEqual(log,[1,2]);
  assertCleanCapture(report);
});

test('invalid budgets and timer faults reject the owning view',async()=>{
  for (const bad of [{tickRate:241},{maxFPS:121},{maxSteps:33},{maxActions:257}])
    await assert.rejects(captureApp(ui=>runView(ui,draw,{simulation:{...bad,update(){}}})),RangeError);
  for (const update of [()=>{throw Error('tick failed');},async()=>{}])
    await assert.rejects(captureApp(ui=>runView(ui,draw,{simulation:{update}}),
      {steps:[{advance:50}]}),/tick failed|synchronous/);
});

test('Studio diagnostics expose bounded counters without the action payload',async()=>{
  const report=await captureApp(ui=>runView(ui,draw,{
    simulation:{tickRate:20,maxFPS:20,update(){}},
    onKey(_,ctx){ctx.simulation.enqueue('private-action');},
  }),{profile:'ansi',debug:true,steps:[{key:'a'},{advance:100}]});
  assert.deepEqual(report.debug.frame.simulation,{tick:2,dropped:0,pending:0,rejected:0,paused:false});
  assert.ok(!JSON.stringify(report.debug).includes('private-action'));
  assertCleanCapture(report);
});

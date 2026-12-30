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
  await turn();
  assert.equal(draws,2,'drain must present the latest tick without another wake');
  assert.equal(wire.take()[0].ch[0],'3');
  clock.advance(50);
  await turn();
  assert.equal(draws,3);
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
  }),{profile:'ansi',debug:true,steps:[{key:'a'},{advance:100},{advance:100}]});
  assert.deepEqual(report.debug.frame.simulation,{tick:4,dropped:0,pending:0,rejected:0,paused:false});
  assert.ok(!JSON.stringify(report.debug).includes('private-action'));
  assertCleanCapture(report);
});

test('fractional deadlines deliver the same ticks across wake schedules',async()=>{
  for (const hz of [30,60,120]) {
    const expected=Array.from({length:hz},(_,i)=>i+1);
    for (const interval of [1,100]) {
      const log=[],clock=createTestClock(),wire=new MemoryTransport({cells:true});
      const session=new TerminalSession(wire,{clock});
      presentation.get(session).viewClock=clock;
      const task=runApp(session,ui=>runView(ui,draw,{
        simulation:{tickRate:hz,maxFPS:30,maxSteps:12,update(dt,n,actions,ctx) {
          log.push(n);
          if (n===hz) ctx.exit();
        }},
      }));
      for (let ms=interval;ms<=1000;ms+=interval) {
        clock.advance(interval);
        if (ms%100===0) assert.equal(log.length,ms*hz/1000);
      }
      await task;
      session.close();
      assert.deepEqual(log,expected);
      assert.equal(clock.pending,0);
    }
  }
});

test('host suspension and application pause are independent',async()=>{
  const ticks=[];
  const r=await captureApp(ui=>runView(ui,draw,{
    simulation:{tickRate:20,update(dt,tick){ticks.push(tick);}},
    onKey({key},ctx) {
      if (key.ch==='r') return ctx.simulation.resume();
      return ui.push(child=>runView(child,()=>h('text',{},'Child'),{
        onKey({key},inner) {
          if (key.ch==='r') ctx.simulation.resume();
          if (key.ch==='p') ctx.simulation.pause();
          if (key.name==='escape') inner.exit();
          assert.equal(ctx.simulation.paused,true);
          assert.equal(ctx.simulation.enqueue('late'),false);
        },
      }));
    },
  }),{profile:'web',steps:[{advance:50},{key:'enter'},{key:'r'},{advance:350},
    {key:'p'},{key:'escape'},{advance:500},{key:'r'},{advance:50}]});
  assert.deepEqual(ticks,[1,2]);
  assertCleanCapture(r);
});

test('a raw child frame clears the parent simulation report',async()=>{
  const r=await captureApp(ui=>runView(ui,draw,{
    simulation:{tickRate:20,update(){}},
    onKey:()=>ui.push(child=>{
      child.screen.clear();
      child.screen.put(0,0,'Z');
      child.flush();
      return child.key();
    }),
  }),{profile:'web',debug:true,steps:[{advance:100},{key:'enter'}]});
  assert.match(r.text,/^Z/);
  assert.equal(r.debug.frame.simulation,undefined);
  assertCleanCapture(r);
});

test('ANSI and large cell views honor host paint budgets without slowing simulation',async()=>{
  for (const [profile,cols,rows,frames] of [['ansi',80,25,5],['web',240,80,2]]) {
    let tick=0, draws=0;
    const r=await captureApp(ui=>runView(ui,ctx=>{draws++;return draw(ctx);},{
      simulation:{tickRate:50,maxFPS:50,update(dt,n){tick=n;}},
    }),{profile,cols,rows,steps:Array.from({length:50},()=>({advance:20}))});
    assert.equal(draws,1+frames);
    assert.equal(tick,50);
    assertCleanCapture(r);
  }
});

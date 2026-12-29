import test from 'node:test';
import assert from 'node:assert/strict';
import {FramePace} from '@lowtolerance/taf/term/frame-pace';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen} from '@lowtolerance/taf/term/screen';
import {capabilitiesFor,clientDiagnostics} from '@lowtolerance/taf/term/client';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {createTestClock} from '@lowtolerance/taf/testing';
import {runApp} from '@lowtolerance/taf/runtime';
import {createElement as h,runView} from '@lowtolerance/taf';
import {presentation} from '../src/session/presentation.js';

function caller(t, options = {}) {
  const wire = new MemoryTransport();
  let queued = 0;
  wire.queuedBytes = () => queued;
  const write = wire.write.bind(wire);
  wire.write = bytes => {
    queued += bytes.length;
    return write(bytes);
  };
  const session = new TerminalSession(wire,{diagnostics:true,...options});
  t.after(()=>session.close());
  let draw = 0;
  return {
    session,wire,
    send(delivered) {
      queued = Math.max(0, queued-delivered);
      session.screen.put(0,0,(++draw % 2 ? 'A':'B').repeat(80));
      session.flush();
      return Buffer.concat(wire.take());
    },
    get estimate() { return clientDiagnostics(session).counters.estimatedBytesPerSecond; },
    get fps() { return capabilitiesFor(session).maxFPS; },
  };
}

test('sustained service rate, independent ceilings, immediate input and evidence-based recovery',async t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const slow=caller(t), healthy=caller(t), manual=caller(t,{linkBytesPerSecond:300}), legacy=caller(t,{adaptiveTransport:false});
  for(let i=0;i<10;i++,now+=40) {
    for (const c of [slow,manual,legacy]) c.send(40);
    healthy.send(Infinity);
  }
  assert.equal(slow.estimate,900);
  assert.ok(slow.fps >= 7 && slow.fps <= 9);
  assert.ok(manual.fps < slow.fps);
  assert.equal(legacy.fps,60);
  assert.equal(healthy.fps,60);
  slow.wire.send('x');
  assert.equal((await slow.session.key()).ch,'x');
  slow.session.control(Buffer.from('control'));
  assert.equal(Buffer.concat(slow.wire.take()).toString(),'control');
  now+=60000;
  assert.ok(slow.send(Infinity).length);
  assert.equal(slow.estimate,900);
  for(let i=0;i<24;i++) {
    now+=100;
    slow.send(Infinity);
    manual.send(Infinity);
  }
  assert.equal(slow.estimate,0);
  assert.equal(slow.fps,60);
  assert.ok(manual.fps <= 3);
  assert.equal(healthy.estimate,0);
  slow.wire.queuedBytes=()=>{throw Error('telemetry unavailable');};
  assert.ok(slow.send(0).length);
  assert.equal(slow.session.closed,false);
  assert.throws(()=>caller(t,{adaptiveTransport:1}),TypeError);
});

test('a blocked queue accounts only for bytes drained and drops unavailable telemetry',t=>{
  let now=0, queued=0;
  t.mock.method(performance,'now',()=>now);
  const wire=new MemoryTransport({capacity:1});
  wire.queuedBytes=()=>queued;
  const session=new TerminalSession(wire,{diagnostics:true});
  t.after(()=>session.close());
  const write=wire.write.bind(wire);
  wire.write=bytes=>{queued+=bytes.length;return write(bytes);};
  session.control(Buffer.alloc(2400));
  now+=200;
  queued=400;
  wire.take();
  assert.equal(clientDiagnostics(session).counters.estimatedBytesPerSecond,9000);
  wire.queuedBytes=()=>undefined;
  session.flush();
  assert.equal(clientDiagnostics(session).counters.estimatedBytesPerSecond,0);
});

test('congestion changes scheduled paints while the simulation keeps its own time',async t=>{
  const clock=createTestClock();
  let now=0,tick=0,paints=0;
  t.mock.method(performance,'now',()=>now);
  const c=caller(t,{clock});
  for(let i=0;i<6;i++,now+=40) c.send(10);
  presentation.get(c.session).viewClock=clock;
  const task=runApp(c.session,ui=>runView(ui,()=>{
    paints++;
    return h('text',{},String(tick));
  },{simulation:{tickRate:60,maxFPS:30,update(dt,n,actions,ctx){tick=n;if(n===60)ctx.exit();}}}));
  for (let i=0;i<100;i++) { now+=10; clock.advance(10); }
  await task;
  assert.equal(tick,60);
  assert.ok(paints>=1 && paints<10);
  assert.equal(clock.pending,0);
});

test('200 independent gates, eight 30 fps streams, sustained pressure and recovery',()=>{
  let now=0;
  const callers=Array.from({length:200},()=> {
    const link={bytes:0,queuedBytes:0};
    return {link,pace:new FramePace(link,()=>now)};
  });
  const run=(start,end,slow)=>{
    for(let frame=start;frame<end;frame++) {
      now=frame*1000/30;
      for (let i=0;i<callers.length;i++) {
        const {link,pace}=callers[i];
        link.queuedBytes=Math.max(0,link.queuedBytes-(slow && i===0?500:5000));
        if (i>=8 || !pace.ready()) continue;
        link.bytes+=1000;
        link.queuedBytes+=1000;
        pace.sent();
      }
    }
  };
  run(0,120,true);
  const p=callers[0].pace;
  assert.ok(p.painted>30 && p.painted<75);
  assert.ok(p.estimatedBytesPerSecond>=13499 && p.estimatedBytesPerSecond<=13500);
  assert.ok(p.leadMs>70 && p.leadMs<=100);
  run(120,240,false);
  const recovered=p.painted;
  run(240,300,false);
  assert.equal(p.painted-recovered,60);
  for (const {link,pace} of callers.slice(1,8)) {
    assert.equal(pace.painted,300);
    assert.equal(link.bytes,300000);
  }
  assert.ok(callers.slice(8).every(c=>c.link.bytes===0));
});

test('independent regions sample latest state once on late frames and resize',()=>{
  let now=0;
  const p=new FramePace({},()=>now);
  const sky=p.region(2),hud=p.region(30);
  const render=()=>now;
  assert.equal(sky(render,1),0);
  assert.equal(hud(render),0);
  now=34;
  assert.equal(sky(render,1),0);
  assert.equal(hud(render),34);
  assert.equal(sky(render,2),34);
  now=10000;
  assert.equal(sky(render,2),now);
  now++;
  assert.equal(sky(render,2),10000);
  assert.throws(()=>p.region(0),RangeError);
});

for (const profile of ['ansi','modern']) test('moving text bridges only cheaper identical ASCII spans on '+profile,()=>{
  const caps=makeCaps(profile), s=new Screen(40,10);
  s.put(0,0,'A..A');
  s.render(caps);
  s.put(0,0,'B..B');
  assert.match(s.render(caps),/B\.\.B/);
  s.set(1,0,'.',3);
  s.render(caps);
  s.set(0,0,'C');
  s.set(3,0,'C');
  assert.ok(s.render(caps).includes('\x1b[2C'));
  assert.equal(s.render(caps),'');
});

test('delayed completion callbacks cannot trap a recovered stream at one fps', t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const c=caller(t), link={bytes:0,queuedBytes:0};
  const p=new FramePace(link,()=>now);
  for (;now<160;now+=40) {
    assert.equal(p.ready(),true);
    link.bytes+=1000;
    link.queuedBytes+=1000;
    p.sent();
    c.send(0);
  }
  assert.equal(c.fps,1);
  assert.equal(c.estimate,0);
  assert.equal(p.ready(),false);
  assert.equal(p.estimatedBytesPerSecond,0);
  link.queuedBytes=0;
  assert.ok(p.ready());
  c.send(Infinity);
  assert.equal(c.fps,60);
});

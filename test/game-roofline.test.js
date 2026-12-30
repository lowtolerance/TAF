import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {assertAccessible,assertCleanCapture,captureApp,createTestClock} from '@lowtolerance/taf/testing';
import {presentation} from '../src/session/presentation.js';
import roofline from '../examples/roofline/app.js';
import {createCourse} from '../examples/roofline/course.js';

test('Roofline keeps simulation and animation in step across a mid-route JSON restore',()=>{
  const course=createCourse(), restored=createCourse();
  let launches=0, impacts=0, bursts=0, saved=false;
  for (let i=0;i<400 && !course.result();i++) {
    course.step({demo:true});
    const frame=course.frame();
    if (frame.cue?.tick===i) {
      if (frame.cue.name==='launch') launches++;
      if (frame.cue.name==='impact') impacts++;
      if (frame.cue.name==='burst') bursts++;
    }
    if (!saved && frame.s.motion==='dash' && frame.weight<1) {
      restored.world.restore(JSON.parse(JSON.stringify(course.world.snapshot())));
      saved=true;
    } else if (saved) restored.step({demo:true});
    if (saved) {
      assert.deepEqual(restored.world.snapshot(),course.world.snapshot(),'tick '+(i+1));
      assert.deepEqual(restored.frame(),frame);
    }
  }
  assert.ok(saved,'saved mid-fade during a dash');
  assert.deepEqual([launches,impacts,bursts],[4,4,2],'one marker per move');
  assert.equal(course.result(),'delivered');
  assert.equal(restored.result(),'delivered');
});

test('Roofline needs timed jumps to clear the first gap',()=>{
  const course=createCourse();
  const phases=new Set();
  for (let i=0;i<400 && !course.result();i++) {
    course.step({right:true});
    phases.add(course.frame().s.motion);
  }
  assert.deepEqual([...phases],['walk','run','fall']);
  assert.equal(course.result(),'missed');
});

for (const [label,caps] of [
  ['ANSI 16',makeCaps('ansi')],
  ['ANSI 256',makeCaps('modern',{color:256})],
  ['RGB',makeCaps('modern')],
  ['PIXEL',makeCaps('web')],
]) test('Roofline 40x14 runs, jumps, delivers and resets through '+label,async t=>{
  const cells=label==='PIXEL', clock=createTestClock();
  const wire=new MemoryTransport({cols:40,rows:14,caps,cells});
  if (cells) wire.pixels={width:8,height:16};
  const session=new TerminalSession(wire,{clock});
  presentation.get(session).viewClock=clock;
  t.after(()=>session.close());
  const running=runApp(session,roofline);
  running.catch(()=>{});
  const text=()=>session.screen.ch.join('');
  async function send(ch) {
    wire.send(cells ? {name:'char',ch} : caps.encode(ch));
    await turn();
  }
  await turn();
  assert.match(text(),/ROOFLINE/);
  assert.ok(text().includes('@') && text().includes('#'));
  if (cells) {
    assert.match(text(),/ANSI 16/);
    assert.ok(wire.take().every(frame=>!frame.images?.length));
    for (const tier of ['ANSI 256','RGB','PIXEL']) {
      await send('t');
      assert.ok(text().includes(tier),text());
    }
    const image=wire.take().at(-1).images[0];
    assert.equal(image.width,320);
    assert.equal(image.height,160);
    assert.equal(image.pixels.length,320*160);
    assert.ok(new Set(image.pixels).size>8);
  } else {
    assert.ok(text().includes(label),text());
    const ansi=wire.take().map(buf=>Buffer.from(buf).toString('latin1')).join('');
    if (label==='ANSI 16') assert.doesNotMatch(ansi,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
    if (label==='ANSI 256') {
      assert.ok([...ansi.matchAll(/(?:38|48);5;(\d+)/g)].some(m=>Number(m[1])>=16));
      assert.doesNotMatch(ansi,/(?:38|48);2;\d+;/);
    }
    if (label==='RGB') assert.match(ansi,/(?:38|48);2;\d+;\d+;\d+/);
  }
  // A tap shorter than one simulation interval must still launch the courier.
  await send('z');
  for (let i=0;i<2;i++) {
    clock.advance(100);
    await turn();
    wire.take();
  }
  assert.match(text(),/JUMP/);
  await send('v');
  const motions=new Set();
  for (let n=0;n<100 && !text().includes('DELIVERED');n++) {
    clock.advance(100);
    await turn();
    wire.take();
    for (const motion of ['RUN','JUMP','FALL']) if (text().includes(motion)) motions.add(motion);
  }
  assert.match(text(),/DELIVERED/);
  assert.ok(text().includes(label));
  assert.deepEqual(motions,new Set(['RUN','JUMP','FALL']));
  await send('r');
  assert.doesNotMatch(text(),/DELIVERED/);
  assert.match(text(),/IDLE/);
  await send('q');
  await running;
  session.close();
  assert.equal(session.reading,false);
  assert.equal(clock.pending,0);
});

test('Roofline exposes a plain courier description independently of the bitmap',async()=>{
  const result=await captureApp(roofline,{profile:'ansi',cols:40,rows:14,plain:true,
    steps:[{key:'v'},{advance:100}]});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/Courier /);
});

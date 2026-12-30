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
import {cells as drawCourse} from '../examples/roofline/art.js';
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

test('Roofline paints a CP437 skyline, landing ledges and a visible finish light at each size',()=>{
  const course=createCourse(),start=course.frame(),caps=makeCaps('ansi');
  for (let n=0;n<400 && !course.result();n++) course.step({demo:true});
  assert.equal(course.result(),'delivered');
  for (const [w,h] of [[40,10],[40,20],[80,21],[101,31],[120,38]]) {
    const picture=drawCourse(start,'ansi16',false,w,h);
    assert.deepEqual([picture.cols,picture.rows],[w,h]);
    const glyphs=picture.ch.join('');
    assert.equal(caps.decode(caps.encode(glyphs)),glyphs);
    assert.ok([...picture.coverage].every(Boolean));
    assert.ok([...picture.fg].every(ink=>ink>=0 && ink<16));
    assert.ok([...picture.bg].every(ink=>ink>=0 && ink<8));
    for (const ch of '▀▄█░▒▓') assert.ok(glyphs.includes(ch),ch+' at '+w+'x'+h);
    // The warm deck projects from world coordinates, leaving the gap open.
    const deck=(Math.round(h*1.6)>>1)*w;
    assert.equal(picture.fg[deck+Math.round(w*.32)],11);
    assert.notEqual(picture.fg[deck+Math.round(w*.45)],11);
    const finish=drawCourse(course.frame(),'ansi16',false,w,h);
    assert.ok(finish.fg.includes(10),'beacon stays visible above courier at '+w+'x'+h);
  }
});

test('Roofline limits idle animation to the scarf and honours reduced motion',()=>{
  const course=createCourse(),frame=course.frame();
  const draw=(frame,reduced)=>drawCourse(frame,'ansi16',reduced,80,21).snapshot();
  for (let i=0;i<12;i++) course.step();
  const later=course.frame(),before=draw(frame,false),after=draw(later,false);
  const changed=before.ch.filter((ch,i)=>ch!==after.ch[i] || before.fg[i]!==after.fg[i] || before.bg[i]!==after.bg[i]);
  assert.ok(changed.length>0 && changed.length<=12);
  assert.deepEqual(draw(frame,true),draw(later,true));
});

test('Roofline expands with the terminal and charts the five roofs in the wide HUD',async()=>{
  const result=await captureApp(roofline,{profile:'ansi',cols:80,rows:25});
  assertCleanCapture(result);
  assertAccessible(result);
  const header=result.frame.ch.slice(0,80).join('');
  assert.match(header,/ROOFLINE.*ANSI 16.*IDLE/);
  assert.equal(header.match(/[▄█▐]+/g)?.length,5);
  const field=result.frame.ch.slice(80,-240);
  assert.equal(field.length,80*21);
  assert.ok(field.every(ch=>ch!==' '),'playfield fills the available area');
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
  const field=text().slice(40,40*11);
  assert.doesNotMatch(field,/[@#]/);
  assert.match(field,/[▀▄]/);
  assert.match(field,/[░▒▓]/);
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
    if (label==='ANSI 16') {
      assert.doesNotMatch(ansi,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
      for (const byte of caps.encode('▀▄█░▒▓')) assert.ok(ansi.includes(String.fromCharCode(byte)));
    }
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

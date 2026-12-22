import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createAnimationClock, createElement as h, runView} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';

test('cosmetic time excludes overlapping quiet periods and remains caller-local', () => {
  let now = 0;
  const clock = createAnimationClock({now:()=>now});
  const other = createAnimationClock({now:()=>now});
  now = 100;
  clock.input();
  now = 400;
  clock.input();
  now = 800;
  assert.equal(clock.remaining(),100);
  assert.equal(clock.time(),100);
  assert.equal(other.time(),800);
  now = 950;
  assert.equal(clock.time(),150);
  assert.equal(clock.remaining(),0);
  assert.throws(()=>createAnimationClock({quietMs:-1}),RangeError);
});

test('scroll, external refresh, resize and input share one reader and preserve idle ticks', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const transport = new MemoryTransport({cells:true,capacity:64});
  const session = new TerminalSession(transport);
  t.after(()=>session.close());
  let now=0, ctx, reads=0, renders=0;
  const advance = ms => { now+=ms; t.mock.timers.tick(ms); };
  const row = () => transport.take().at(-1).ch.slice(0,6).join('');
  const done = runApp(session, ui=>runView({
    get screen(){return ui.screen;}, flush:ui.flush,
    key(...args){reads++;return ui.key(...args);},
  }, current=>{
    ctx=current;
    renders++;
    return h('list',{id:'list',w:6,h:2,items:['abcdef','123456']});
  },{tickMs:1200,quietMs:500,now:()=>now,onKey:({key})=>ctx.exit(key.ch)}));
  assert.equal(row(),'> abcd');
  advance(1000); await turn();
  assert.equal(row(),'> bcde');
  assert.equal(renders,1);
  ctx.invalidate(); await turn();
  assert.equal(reads,1);
  advance(200); await turn();
  assert.equal(reads,2);
  assert.equal(renders,3);
  advance(1000);
  ctx.invalidate();
  transport.send({name:'down'});
  transport.resize(100,30);
  await turn();
  const frame=transport.take().at(-1);
  assert.equal(frame.cols,100);
  assert.equal(frame.ch.slice(100,106).join(''),'> 1234');
  assert.equal(reads,4);
  const phase=ctx.animationMs;
  advance(300); ctx.invalidate(); await turn();
  assert.equal(ctx.animationMs,phase);
  advance(250); await turn();
  assert.equal(ctx.animationMs,phase+50);
  transport.send({name:'char',ch:'q'});
  assert.equal(await done,'q');
  assert.equal(session.reading,false);
  transport.take();
  advance(5000); await turn();
  assert.equal(transport.take().length,0);
});

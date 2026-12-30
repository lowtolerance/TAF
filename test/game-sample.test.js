import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import starFerry, {voyage} from '../examples/star-ferry/app.js';

const inlet = 'wddwdddddssdssddddwwd';
const sound = 'ssdddddwwwdddwddsddsd';

test('Star Ferry moves the same boat and its cargo across charts',()=>{
  const trip = voyage(), {game,boat} = trip;
  trip.move('right');
  assert.deepEqual(trip.position(boat),{x:1,y:4},'reef stops the ferry');
  for (const key of inlet) trip.move(({w:'up',d:'right',s:'down'})[key]);
  assert.equal(game.scene,'sound');
  assert.equal(game.world.get(boat,'cargo'),2);
  assert.equal(trip.remaining().length,2);
  assert.equal(voyage().game.scene,'inlet','independent session');
});

for (const [tier,caps] of [
  ['ansi16',makeCaps('ansi')],
  ['indexed256',makeCaps('modern',{color:256})],
  ['truecolor',makeCaps('modern')],
  ['graphics',makeCaps('web')],
]) test('Star Ferry complete voyage through '+tier,async t=>{
  const cells = tier==='graphics';
  const wire = new MemoryTransport({cols:40,rows:14,caps,cells});
  if (cells) wire.pixels = {width:8,height:16};
  const session = new TerminalSession(wire);
  t.after(()=>session.close());
  const running = runApp(session,starFerry);
  running.catch(()=>{});
  const text = ()=>session.screen.ch.join('');
  async function send(keys) {
    for (const ch of keys) {
      wire.send(cells ? {name:'char',ch} : caps.encode(ch));
      await turn();
      if (ch!=='t') wire.take();
    }
  }
  await turn();
  assert.match(text(),/Inlet +0\/4/);
  const out = wire.take();
  if (cells) {
    assert.match(text(),/ANSI 16/);
    assert.ok(!out.at(-1).images?.length);
    await send('ttt');
    const [image] = wire.take().at(-1).images;
    assert.equal(image.pixels.length,120*72);
    assert.ok(new Set(image.pixels).size>12);
  } else {
    assert.match(text(),/█/);
    assert.match(text(),/Collect both gold stars/);
    const bytes = out.map(b=>Buffer.from(b).toString('latin1')).join('');
    if (tier==='ansi16') assert.doesNotMatch(bytes,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
    if (tier==='indexed256') assert.match(bytes,/(?:38|48);5;220/);
    if (tier==='truecolor') assert.match(bytes,/(?:38|48);2;255;198;67/);
  }
  await send(inlet);
  assert.match(text(),/Sound +2\/4/);
  await send(sound);
  assert.match(text(),/Sound +4\/4/);
  assert.match(text(),/All four stars delivered/);
  await send('r');
  assert.match(text(),/Inlet +0\/4/);
  await send('q');
  await running;
});

test('Star Ferry supplies coordinates, targets and safe directions for plain readers',async()=>{
  const result = await captureApp(starFerry,{profile:'ansi',cols:40,rows:14,plain:true,
    steps:[{key:'up'}]});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/Ferry at 1,3/);
  assert.match(result.text,/Stars at 3,2 and 9,6/);
  assert.match(result.text,/Open right, up, down/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {assertAccessible,assertCleanCapture,captureApp,createTestClock} from '@lowtolerance/taf/testing';
import {replayGame} from '@lowtolerance/taf/game/multiplayer';
import {presentation} from '../src/session/presentation.js';
import {StreamVoice} from '../packages/audio/src/stream.js';
import app from '../examples/echo-vault/app.js';
import {vault,expedition,rate} from '../examples/echo-vault/vault.js';

test('Echo Vault seeds rebuild independent rooms and replays with the same sounds and exits',()=>{
  for (const seed of [1,2,17,34,47,55,82,999]) {
    const game=expedition(seed), other=vault(seed);
    const original=game.state.entities[0];
    assert.deepEqual(game.level.map,other.map);
    assert.deepEqual(game.level.sonar(original),other.sonar(original));
    assert.ok(other.sonar(original).some(v=>v!==0));
    for (let i=0;i<100 && game.state.meta.safe!==4;i++) game.turn();
    assert.equal(game.state.meta.safe,4);
    const recording=JSON.parse(JSON.stringify(game.recording()));
    game.close();
    assert.deepEqual(replayGame(recording,other.rules),game.state);
    assert.throws(()=>replayGame(recording,vault(seed+1).rules));
  }
});

for (const [label,caps] of [
  ['ANSI 16',makeCaps('ansi')],['ANSI 256',makeCaps('modern',{color:256})],
  ['RGB',makeCaps('modern')],['PIXEL',makeCaps('web')],
]) test('Echo Vault 40x14 sonar, escape and reset on '+label,async t=>{
  const cells=label==='PIXEL', clock=createTestClock();
  const wire=new MemoryTransport({cols:40,rows:14,caps,cells});
  if (cells) wire.pixels={width:8,height:16};
  const session=new TerminalSession(wire,{clock});
  presentation.get(session).viewClock=clock;
  t.after(()=>session.close());
  const running=runApp(session,app);
  running.catch(()=>{});
  const text=()=>session.screen.ch.join('');
  async function send(ch) {
    wire.send(cells ? {name:'char',ch} : caps.encode(ch));
    await turn();
  }
  await turn();
  assert.match(text(),/ECHO VAULT/);
  assert.match(text(),/Find \* +Beacon W 15m/);
  for (const glyph of ['@','E','2','3','4','#']) assert.ok(text().includes(glyph));
  if (cells) {
    assert.match(text(),/ANSI 16/);
    assert.ok(wire.take().every(frame=>!frame.images?.length));
    for (const tier of ['ANSI 256','RGB','PIXEL']) {
      await send('t');
      assert.ok(text().includes(tier));
    }
    const img=wire.take().at(-1).images[0];
    assert.equal(img.pixels.length,304*160);
    assert.ok(new Set(img.pixels).size>20);
  } else {
    const bytes=Buffer.concat(wire.take()).toString('latin1');
    if (label==='ANSI 16') assert.doesNotMatch(bytes,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
    if (label==='ANSI 256') assert.match(bytes,/38;5;\d+/);
    if (label==='RGB') assert.match(bytes,/38;2;68;134;164/);
  }
  await send('x');
  if (!cells) assert.ok(text().includes('+'));
  assert.match(text(),/#17 +T0/);
  await send('a');
  assert.match(text(),/#17 +T1/);
  await send('r');
  await send('v');
  let gotBeacon=false;
  for (let i=0;i<28;i++) {
    clock.advance(200);
    await turn();
    wire.take();
    if (text().includes('Go to E')) gotBeacon=true;
  }
  assert.ok(gotBeacon);
  assert.match(text(),/VAULT CLEAR +4\/4 SAFE/);
  assert.match(text(),/#17 +T25/);
  assert.ok(text().includes(label));
  await send('n');
  assert.match(text(),/#18 +T0/);
  await send('q');
  await running;
  assert.equal(clock.pending,0);
});

test('reader receives the bearing and next move without audio, color or bitmap support',async()=>{
  const result=await captureApp(app,{profile:'ansi',cols:40,rows:14,plain:true,
    reducedMotion:true,steps:[{key:'x'}]});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/Beacon W 15m/);
  assert.match(result.text,/Next move/);
});

test('the optional stream carries the same sonar the HUD locates and stops on exit',async t=>{
  const samples=[];
  let stopped=0;
  const audio={stream:({channel})=>{
    assert.equal(channel,'effects');
    return {active:true,push:(buffer,hz)=>samples.push({buffer,hz}),stop:()=>stopped++};
  }};
  const wire=new MemoryTransport({cols:40,rows:14,caps:makeCaps('ansi')});
  const session=new TerminalSession(wire);
  t.after(()=>session.close());
  const running=runApp(session,app,{audio});
  running.catch(()=>{});
  await turn();
  wire.send(Buffer.from('x'));
  await turn();
  wire.send(Buffer.from('q'));
  await running;
  assert.equal(stopped,1);
  assert.equal(samples.length,1);
  const {buffer,hz}=samples[0];
  assert.equal(hz,rate);
  // The beacon is 15 m west. Playback should preserve its ~44 ms flight
  // time and the attack. A block over 200 ms gets trimmed to its quiet tail.
  const voice=new StreamVoice(rate);
  voice.push(buffer,hz);
  const left=new Float32Array(rate*.08),right=new Float32Array(left.length);
  voice.render(left,right,left.length);
  const peak=channel=>Math.max(...channel.map(Math.abs));
  assert.equal(peak(left.subarray(0,rate*.03)),0);
  assert.ok(peak(left)>.005,'sonar attack was lost in the playback buffer');
  assert.ok(peak(left)>2*peak(right),'west beacon should sound louder on the left');
});

test('the first tap can unlock the device after sonar is requested without repeating stale pings',async t=>{
  const clock=createTestClock();
  let allowed=false,pings=0;
  const audio={stream:()=>({get active(){return allowed;},push(){pings++;},stop(){}})};
  const wire=new MemoryTransport({cols:40,rows:14,caps:makeCaps('ansi')});
  const session=new TerminalSession(wire,{clock});
  presentation.get(session).viewClock=clock;
  t.after(()=>session.close());
  const running=runApp(session,app,{audio});
  running.catch(()=>{});
  await turn();
  const key=async ch=>{wire.send(Buffer.from(ch)); await turn();};
  await key('x');
  assert.equal(pings,0);
  allowed=true;
  clock.advance(200);
  await turn();
  assert.equal(pings,1);
  await key('x');
  allowed=false;
  await key('x');
  await key('r');
  allowed=true;
  clock.advance(600);
  await turn();
  assert.equal(pings,1);
  await key('q');
  await running;
});

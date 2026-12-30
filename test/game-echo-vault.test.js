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
import {cells} from '../examples/echo-vault/art.js';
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

test('Echo Vault scales CP437 art and routes around walls at every map size',()=>{
  const game=expedition(),{level,state}=game,caps=makeCaps('ansi');
  try {
    for (const [cols,rows] of [[38,10],[38,20],[76,20],[78,21],[114,30]]) {
      const options={cols,rows},base=cells(level,state,1,false,'ansi16',options);
      const board=cells(level,state,1,true,'ansi16',options);
      const art=board.ch.join('');
      assert.equal(caps.decode(caps.encode(art)),art);
      assert.doesNotMatch(art,/[\x21-\x7E]/);
      assert.ok(board.fg.every(fg=>fg>=0 && fg<=15));
      assert.ok(board.bg.every(bg=>bg>=0 && bg<=7));
      assert.ok(new Set(board.fg).size>=10);
      assert.ok(board.coverage.every(n=>n===255));
      assert.ok(art.includes('─') && art.includes('■'));
      const left=x=>Math.floor(x*cols/level.map.width);
      const top=y=>Math.floor(y*rows/level.map.height);
      function tile({x,y},frame) {
        const items=[];
        for (let j=top(y);j<top(y+1);j++) for (let i=left(x);i<left(x+1);i++) {
          const pos=j*cols+i;
          items.push([frame.ch[pos],frame.fg[pos],frame.bg[pos]]);
        }
        return items;
      }
      assert.ok(tile(state.entities[0],board).some(([ch,fg])=>ch==='▀' && fg===15));
      assert.ok(tile(level.beacons[0],board).some(([,fg])=>fg===11));
      assert.ok(tile(level.map.exit,board).some(([,fg])=>fg===10));
      for (let y=0;y<level.map.height;y++) for (let x=0;x<level.map.width;x++)
        if (level.map.rows[y][x]==='#') assert.deepEqual(tile({x,y},board),tile({x,y},base));
    }
  } finally { game.close(); }
});

test('Echo Vault sonar and bubbles animate on game turns and respect reduced motion',()=>{
  const game=expedition();
  try {
    const render=(tick,reducedMotion)=>cells(game.level,{...game.state,tick},1,true,'ansi16',
      {cols:78,rows:21,reducedMotion}).snapshot();
    assert.notDeepEqual(render(0,false),render(2,false));
    assert.deepEqual(render(0,true),render(2,true));
    assert.deepEqual(render(0,true),render(0,false));
    const fallback=cells(game.level,game.state,1,false);
    assert.equal(fallback.cols,38);
    assert.equal(fallback.rows,10);
  } finally { game.close(); }
});

for (const [label,caps] of [
  ['ANSI 16',makeCaps('ansi')],['ANSI 256',makeCaps('modern',{color:256})],
  ['RGB',makeCaps('modern')],['PIXEL',makeCaps('web')],
]) test('Echo Vault 40x14 sonar, escape and reset on '+label,async t=>{
  const web=label==='PIXEL', clock=createTestClock();
  const wire=new MemoryTransport({cols:40,rows:14,caps,cells:web});
  if (web) wire.pixels={width:8,height:16};
  const session=new TerminalSession(wire,{clock});
  presentation.get(session).viewClock=clock;
  t.after(()=>session.close());
  const running=runApp(session,app);
  running.catch(()=>{});
  const text=()=>session.screen.ch.join('');
  async function send(ch) {
    wire.send(web ? {name:'char',ch} : caps.encode(ch));
    await turn();
  }
  await turn();
  assert.match(text(),/ECHO VAULT/);
  assert.match(text(),/Recover +Beacon W 15m/);
  for (const glyph of ['╔╗','▄█','▓','▀','▐','▌']) assert.ok(text().includes(glyph));
  if (web) {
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
    const packet=Buffer.concat(wire.take()),bytes=packet.toString('latin1');
    if (label==='ANSI 16') {
      assert.doesNotMatch(bytes,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
      assert.match(caps.decode(packet),/[▌▐][▀▄]/);
    }
    if (label==='ANSI 256') assert.match(bytes,/38;5;\d+/);
    if (label==='RGB') assert.match(bytes,/38;2;98;233;235/);
  }
  clock.advance(1000);
  await turn();
  assert.equal(wire.take().length,0,'an idle vault should send no redraws');
  await send('x');
  if (!web) assert.match(text(),/─■─/);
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
    if (/Reach +Exit/.test(text())) gotBeacon=true;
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

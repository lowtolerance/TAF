import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import nightWatch from '../examples/night-watch/app.js';
import {createWatch,wall,width,height} from '../examples/night-watch/simulation.js';
import {cells as board,pixels} from '../examples/night-watch/art.js';

const escape='wwddwddxdwwwwdddddssssdddsssddd';
const actions={w:'up',a:'left',s:'down',d:'right',x:'whistle',' ':'wait'};
const play=(watch,keys)=>{ for (const k of keys) watch.move(actions[k]); };

test('a whistle pulls a guard off patrol, lost sight freezes the target and a restored run agrees',()=>{
  const watch=createWatch(), {game,guards,player}=watch, [one]=guards;
  const memory=()=>game.world.get(one,'memory');
  play(watch,escape.slice(0,8));
  assert.equal(memory().sense,'sound');
  assert.deepEqual(watch.destination(one),{x:5,y:5,tick:7});
  play(watch,'dw');
  assert.equal(memory().sense,'sight');
  const save=JSON.parse(JSON.stringify(game.snapshot()));
  play(watch,'w');
  assert.deepEqual(watch.destination(one),{x:6,y:4,tick:9});
  assert.deepEqual(watch.pos(player),{x:6,y:3});
  const restored=createWatch();
  restored.game.restore(save);
  play(restored,'w');
  for (const key of escape.slice(11)) {
    play(watch,key);
    play(restored,key);
    assert.deepEqual(restored.game.snapshot(),game.snapshot());
    assert.notDeepEqual(watch.pos(guards[0]),watch.pos(guards[1]));
    for (const id of guards) {
      for (const p of watch.path(id)) assert.ok(!wall(p.x,p.y));
    }
  }
  assert.equal(watch.result(),'escaped');
  assert.equal(memory().target,null);
  assert.equal(game.world.tick,31);
});

test('a guard can catch a stationary runner and the round then stops',()=>{
  const watch=createWatch();
  play(watch,escape.slice(0,10)+' ');
  assert.equal(watch.result(),'caught');
  const save=watch.game.snapshot();
  play(watch,'wda');
  assert.deepEqual(watch.game.snapshot(),save);
});

for (const [tier,caps] of [
  ['ansi16',makeCaps('ansi')],
  ['indexed256',makeCaps('modern',{color:256})],
  ['truecolor',makeCaps('modern')],
  ['graphics',makeCaps('web')],
]) test('Night Watch 40x14 complete stealth run and intel through '+tier,async t=>{
  const cells=tier==='graphics';
  const wire=new MemoryTransport({cols:40,rows:14,caps,cells});
  if (cells) wire.pixels={width:8,height:16};
  const session=new TerminalSession(wire);
  t.after(()=>session.close());
  const running=runApp(session,nightWatch);
  running.catch(()=>{});
  const text=()=>session.screen.ch.join('');
  await turn();
  assert.match(text(),/NIGHT WATCH +(ANSI 16|ANSI 256|RGB) +GET K +T0/);
  if (cells) {
    assert.match(text(),/ANSI 16/);
    for (const name of ['ANSI 256','RGB','PIXEL']) {
      wire.send({name:'char',ch:'t'});
      await turn();
      assert.ok(text().includes(name));
      assert.match(text(),/GET K +T0/);
    }
  }
  const out=wire.take();
  if (cells) {
    const image=out.at(-1).images[0];
    assert.equal(image.pixels.length,pixels.width*pixels.height);
    assert.ok(new Set(image.pixels).size>25);
  } else {
    for (const glyph of ['█','▀','▄','▌','▐','▓','▒','■','«','»','K','E']) assert.ok(text().includes(glyph));
    assert.doesNotMatch(text(),/[@#:]/);
    const bytes=out.map(buf=>Buffer.from(buf).toString('latin1')).join('');
    if (tier==='ansi16') {
      assert.doesNotMatch(bytes,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
      for (const byte of [0xb1,0xb2,0xdb,0xdc,0xdd,0xde,0xdf]) assert.ok(bytes.includes(String.fromCharCode(byte)));
    }
    if (tier==='indexed256') assert.match(bytes,/38;5;\d+/);
    // The ANSI writer may flip a half block and swap the ink and paper.
    if (tier==='truecolor') assert.match(bytes,/[34]8;2;93;255;220/);
  }
  async function send(keys) {
    for (const ch of keys) {
      wire.send(cells ? {name:'char',ch} : caps.encode(ch));
      await turn();
      wire.take();
    }
  }
  await send('i');
  assert.match(text(),/G1 PATROL +post/);
  assert.match(text(),/GET K +T0/);
  await send(escape.slice(0,8));
  assert.match(text(),/G1 LISTEN +sound 5,5/);
  await send('dw');
  assert.match(text(),/G1 CHASE +sight 6,4/);
  await send('w');
  assert.match(text(),/G1 SEARCH +sight 6,4/);
  await send(escape.slice(11));
  assert.match(text(),/KEY HELD +T31/);
  assert.match(text(),/ESCAPED/);
  await send('r');
  assert.match(text(),/GET K +T0/);
  await send(escape.slice(0,10)+' ');
  assert.match(text(),/CAUGHT/);
  await send('q');
  await running;
});

test('the plain reader reports relative danger, positions, directions and objectives',async()=>{
  const result=await captureApp(nightWatch,{profile:'ansi',cols:40,rows:14,plain:true,steps:[{key:'up'}]});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/You at 1,7/);
  assert.match(result.text,/Key 8,1/);
  assert.match(result.text,/Guard 1 patrol at 7,4 facing right/);
  assert.match(result.text,/Outside current sight/);
  assert.match(result.text,/WASD move +I intel/);
  assert.doesNotMatch(result.text,/[░▒▓█■]/u);
});

test('the same ANSI 16 board fits file previews, tall phones and full terminals',async()=>{
  const watch=createWatch(), caps=makeCaps('ansi');
  const pocket=board(watch,0);
  assert.deepEqual([pocket.cols,pocket.rows],[38,10]);
  for (const [cols,rows] of [[38,14],[40,14],[40,22],[40,24],[65,20],[80,22],[80,25]]) {
    const frame=board(watch,0,'ansi16',{cols,rows:rows-4});
    assert.deepEqual([frame.cols,frame.rows],[Math.min(cols,76),Math.min(rows-4,20)]);
    assert.ok(frame.fg.every(n=>n>=0 && n<16));
    assert.ok(frame.bg.every(n=>n>=0 && n<8));
    assert.equal(caps.decode(caps.encode(frame.ch.join(''))),frame.ch.join(''));
    const result=await captureApp(nightWatch,{profile:'ansi',cols:40,rows:14,steps:[{resize:[cols,rows]}]});
    assertCleanCapture(result);
    assertAccessible(result);
    for (let y=0;y<frame.rows;y++) {
      const start=(1+y)*cols+((cols-frame.cols)>>1);
      assert.deepEqual(result.frame.ch.slice(start,start+frame.cols),frame.ch.slice(y*frame.cols,(y+1)*frame.cols));
    }
    assert.match(result.text,/GET K +T0/);
  }
});

test('the inspector preserves the guard sight mask and reduced motion freezes the rail',()=>{
  const watch=createWatch();
  const size={cols:76,rows:20,reducedMotion:true};
  const draw=()=>board(watch,1,'ansi16',size);
  const before=draw();
  play(watch,' '.repeat(17));
  const frame=draw();
  assert.ok(frame.ch.includes('+'));
  assert.deepEqual(frame.ch.slice(0,frame.cols),before.ch.slice(0,before.cols));
  const moving=board(watch,1,'ansi16',{...size,reducedMotion:false});
  assert.notDeepEqual(moving.ch.slice(0,frame.cols),frame.ch.slice(0,frame.cols));
  // Guard one has turned into the key corridor. K remains visible in the beam.
  assert.equal(frame.get(8*4+1,2).ch,'K');
  assert.equal(frame.get(8*4+2,2).bg,1);
  for (let y=1;y<height-1;y++) for (let x=1;x<width-1;x++) {
    if (wall(x,y)) continue;
    const row=frame.cols*y*2+x*4;
    const red=frame.fg.slice(row,row+4).includes(1) || frame.bg.slice(row,row+4).includes(1);
    assert.equal(red,watch.visible({x,y}),`sight at ${x},${y}`);
  }
});

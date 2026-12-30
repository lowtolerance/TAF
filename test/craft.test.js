import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { TerminalSession } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { bitmapSurface } from '@lowtolerance/taf/term/bitmap';
import {createRoom} from '../examples/craft/room.js';
import craft from '../examples/craft/app.js';

function start(t,caps,{graphics=true,capacity=16,plain=false,cells=false,room,id}={}) {
  const wire=new MemoryTransport({caps,cols:80,rows:25,capacity,cells});
  let label='', failure;
  const session=new TerminalSession(wire,{plain,keyPhases:cells,
    bitmap:graphics ? bitmapSurface(caps,'auto') : undefined,
    onSemantics:items=>{label=items.map(item=>item.label).join(' ');}});
  const done=runApp(session,ui=>craft(ui,{graphics,room,id})).catch(error=>{failure=error;});
  t.after(async()=>{session.close(); await done;});
  async function until(check) {
    const end=performance.now()+5000;
    while(!check(label)) {
      if(failure) throw failure;
      if(performance.now()>end) assert.fail('No matching frame: '+label);
      await delay(5);
    }
  }
  const send=s=>wire.send(cells ? s : Buffer.from(s));
  async function quit() {
    send(cells ? {name:'char',ch:'q'} : 'q');
    await done;
    if(failure) throw failure;
    assert.equal(session.reading,false);
  }
  return {wire,session,send,quit,until,label:()=>label,
    screen:()=>session.screen.ch.join(''), bytes:()=>Buffer.concat(wire.take()).toString('latin1')};
}

for(const [tier,caps,signature] of [
  ['ansi16',makeCaps('ansi'),/TAF-CRAFT/],
  ['indexed256',makeCaps('modern',{color:256}),/38;5;/],
  ['truecolor',makeCaps('modern'),/38;2;/],
  ['graphics',makeCaps('modern',{kittyGraphics:true}),/\x1b_Ga=T,.*?s=320,v=180,/],
  ['sixel',makeCaps('modern',{sixel:true,cellWidth:8,cellHeight:16}),/\x1bP0;0;0q/],
]) test(tier+' plays through a TAF byte session and returns to ANSI cells',async t=>{
  const game=start(t,caps);
  await game.until(label=>label.includes('Crystal at'));
  const bytes=game.bytes();
  assert.match(bytes,signature);
  if(tier==='ansi16') {
    assert.doesNotMatch(bytes,/\x1b_G|[34]8;[25];/);
    assert.ok(game.session.screen.bg.every(k=>k>=0 && k<8));
  }
  if(tier==='indexed256') assert.doesNotMatch(bytes,/[34]8;2;/);
  game.send('f');
  await game.until(s=>s.includes('Stone at') && s.includes('Mined Crystal'));
  game.send('4e');
  await game.until(s=>s.includes('Wood at') && s.includes('Placed Wood'));
  assert.match(game.bytes(),tier==='ansi16' ? /WOOD/ : signature);
  game.send('t');
  await game.until(()=>game.screen().slice(0,80).endsWith(' 16 '));
  if(tier==='graphics') assert.match(game.bytes(),/\x1b_Ga=d/);
  assert.ok(game.screen().includes('WOOD'));
  game.wire.resize(40,14);
  await game.until(()=>game.screen().length===560 && game.screen().includes('H HELP'));
  game.send('h');
  await game.until(()=>game.screen().includes('CONTROLS'));
  game.send('fh');
  await game.until(()=>game.screen().includes('TAF-CRAFT'));
  assert.match(game.label(),/Wood at/);
  game.send('w');
  await game.until(s=>s.includes('0.5, 12.0, 0.9'));
  game.send('\x1b[C');
  await game.until(s=>s.includes('Heading 5.'));
  await game.quit();
});

test('plain text and no bitmap host retain independently usable controls',async t=>{
  const caps=makeCaps('modern',{kittyGraphics:true});
  const a=start(t,caps,{plain:true}), b=start(t,caps,{graphics:false});
  await a.until(s=>s.includes('Crystal'));
  await b.until(s=>s.includes('Crystal'));
  const plain=a.bytes();
  assert.match(plain,/H help/);
  assert.doesNotMatch(plain,/\x1b/);
  assert.match(b.bytes(),/TAF-CRAFT/);
  a.send('f');
  await a.until(s=>s.includes('Mined Crystal'));
  assert.match(b.label(),/Crystal at/);
  await Promise.all([a.quit(),b.quit()]);
});

test('blocked writer recovers the latest edit without losing input',async t=>{
  const game=start(t,makeCaps('ansi'),{capacity:1});
  await game.until(s=>s.includes('Crystal'));
  game.send('f2e');
  await game.until(s=>s.includes('Placed Earth'));
  assert.match(game.bytes(),/TAF-CRAFT/);
  let delta='';
  await game.until(()=>{delta+=game.bytes();return delta.includes('EARTH');});
  assert.equal(game.session.closed,false);
  await game.quit();
});

test('held movement stops on release and jump lands',async t=>{
  const game=start(t,makeCaps('web'),{cells:true,graphics:false,capacity:100});
  await game.until(s=>s.includes('Crystal'));
  const revision=game.wire.take()[0].actionRevision;
  assert.ok(revision);
  const phase=(ch,phase)=>game.send({name:'char',ch,phase,actionRevision:revision});
  phase('w','press');
  await game.until(s=>!s.includes('0.5, 12.0, 0.5'));
  phase('w','release');
  await delay(80);
  const rest=game.label();
  await delay(140);
  assert.equal(game.label(),rest);
  game.send({name:'char',ch:' '});
  await game.until(s=>s.includes('0.5, 13.'));
  await game.until(s=>s===rest);
  await game.quit();
});

test('four tiers share terrain live, with personal inventories and independent menus',async t=>{
  const room=createRoom();
  const games=[
    makeCaps('ansi'),makeCaps('modern',{color:256}),makeCaps('modern'),
    makeCaps('modern',{kittyGraphics:true}),
  ].map((caps,i)=>start(t,caps,{room,id:'miner'+i,capacity:120}));
  const [ansi,indexed,rgb,pixel]=games;
  const all=part=>Promise.all(games.map(game=>game.until(s=>s.includes(part))));
  await all('4 online');
  assert.doesNotMatch(ansi.bytes(),/\x1b_G|[34]8;[25];/);
  assert.match(indexed.bytes(),/38;5;/);
  assert.match(rgb.bytes(),/38;2;/);
  assert.match(pixel.bytes(),/\x1b_Ga=T/);
  for(const game of games) {
    game.send('f');
    await all('Stone at');
    game.send('i');
    await game.until(s=>s.includes('Crystal 1') && s.includes('Inventory'));
    if(game!==pixel) {
      game.send('i7e');
      await all('Crystal at');
    }
  }
  pixel.send('1');
  await pixel.until(s=>s.includes('Made 4 Sand') && s.includes('Sand 4') && s.includes('Crystal 0'));
  pixel.send('1');
  await pixel.until(s=>s.includes('Need materials'));
  pixel.send('i6e');
  await all('Sand at');
  ansi.send('i');
  await ansi.until(s=>s.includes('Sand 0') && s.includes('Crystal 0'));
  ansi.send('i');
  rgb.send('ww');
  await ansi.until(()=>ansi.screen().includes('MINER2'));
  await rgb.quit();
  await ansi.until(s=>s.includes('3 online') && !ansi.screen().includes('MINER2'));
  await Promise.all([ansi.quit(),indexed.quit(),pixel.quit()]);
  assert.equal(room.online,0);
});

test('a disconnected caller releases the profile and another caller can remove its floor',async t=>{
  const room=createRoom();
  const a=start(t,makeCaps('ansi'),{room,id:'first'});
  await a.until(s=>s.includes('Crystal at'));
  const other=room.join('other');
  Object.assign(other.player,{x:.5,y:12,z:-.5,pitch:-1.05});
  assert.equal(other.edit('mine').block,4);
  await a.until(s=>s.includes('0.5, 11.0, 0.5'));
  a.session.close();
  await a.until(()=>room.online===1);
  const back=room.join('first');
  assert.equal(back.player.y,11);
  back.leave();
  other.leave();
});

for(const [tier,caps] of [
  ['ansi16',makeCaps('ansi')], ['indexed256',makeCaps('modern',{color:256})],
  ['truecolor',makeCaps('modern')], ['graphics',makeCaps('modern',{kittyGraphics:true})],
]) test(tier+' plays V7 through dusk, combat, eating and respawn after a cave hunt',async t=>{
  const room=createRoom({automatic:false,startSeconds:359});
  const actor=room.join('scout');
  actor.player.yaw=Math.atan2(-2,3);
  actor.leave();
  const game=start(t,caps,{room,id:'scout',capacity:100});
  await game.until(s=>s.includes('Mote 1 HP') && s.includes('Dusk'));
  game.send('x');
  await game.until(s=>s.includes('Rations 3'));
  for(let i=0;i<5;i++) room.advance();
  await game.until(s=>s.includes('Night'));
  game.send('i5');
  await game.until(s=>s.includes('Need 2 Leaf'));
  game.send('i');
  await game.quit();

  const cave=room.join('scout');
  Object.assign(cave.player,{y:5,z:-21.5});
  cave.leave();
  const next=start(t,caps,{room,id:'scout',capacity:100});
  await next.until(s=>s.includes('Night'));
  // The first night sighting was on the shelf. Allow a new survey in the cave.
  for(let i=0;i<20;i++) room.advance();
  await next.until(s=>s.includes('Briar bite') && !s.includes('Health 0'));
  next.send('r');
  await next.until(s=>s.includes('Ate ration') && s.includes('Rations 2'));
  for(let i=0;i<100;i++) room.advance();
  await next.until(s=>s.includes('Enter to respawn'));
  next.send('\r');
  await next.until(s=>s.includes('Back at Sunspire') && s.includes('Health 10') && s.includes('Rations 2'));
  await next.quit();
  assert.equal(room.online,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { bitmapSurface } from '@lowtolerance/taf/term/bitmap';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { createCraftBoard } from '../examples/craft/board.js';

function enter(t,board,account,caps=makeCaps('ansi'),bitmap=true) {
  const wire=new MemoryTransport({caps,cols:80,rows:25,capacity:100});
  let label='', failure;
  const session=new TerminalSession(wire,{
    bitmap:bitmap ? bitmapSurface(caps,'auto') : undefined,
    onSemantics:items=>{label=items.map(item=>item.label).join(' ');},
  });
  const done=runApp(session,ui=>board.play(ui,account));
  done.catch(error=>{failure=error;});
  t.after(async()=>{session.close(); await done.catch(()=>{});});
  async function see(text) {
    const end=performance.now()+5000;
    while(!label.includes(text)) {
      if(failure) throw failure;
      if(performance.now()>end) assert.fail('Expected '+text+' in '+label);
      await delay(5);
    }
  }
  const send=keys=>wire.send(Buffer.from(keys));
  async function quit() {
    send('q');
    await done;
    assert.equal(session.reading,false);
  }
  return {see,send,quit,session,done,bytes:()=>Buffer.concat(wire.take()).toString('latin1')};
}

test('board shares edits across four tiers and restores an account after disconnect',async t=>{
  const board=createCraftBoard({automatic:false,capacity:4,startSeconds:359});
  const ansi=enter(t,board,{id:'one',name:'Scout'});
  const indexed=enter(t,board,{id:'two'},makeCaps('modern',{color:256}));
  const rgb=enter(t,board,{id:'three'},makeCaps('modern'));
  const pixel=enter(t,board,{id:'four',graphics:true},makeCaps('modern',{kittyGraphics:true}));
  const all=text=>Promise.all([ansi,indexed,rgb,pixel].map(game=>game.see(text)));
  await all('4 online');
  assert.equal(board.online,4);
  assert.equal(board.close(),false);
  await assert.rejects(board.play(null,{id:'one'}),{code:'CRAFT_DUPLICATE'});
  await assert.rejects(board.play(null,{id:'extra'}),{code:'CRAFT_FULL'});
  const bytes=ansi.bytes();
  assert.match(bytes,/TAF-CRAFT/);
  assert.doesNotMatch(bytes,/\x1b_G|[34]8;[25];/);
  assert.match(indexed.bytes(),/38;5;/);
  assert.match(rgb.bytes(),/38;2;/);
  assert.match(pixel.bytes(),/\x1b_Ga=T/);
  await all('Dusk');
  for(let i=0;i<5;i++) board.room.advance();
  await all('Night');
  ansi.send('f');
  await all('Stone at');
  pixel.send('4e');
  await all('Wood at');
  ansi.session.close();
  await assert.rejects(ansi.done,Disconnected);
  await rgb.see('3 online');
  const back=enter(t,board,{id:'one',name:'Renamed'});
  await back.see('Wood at');
  back.send('i');
  await back.see('Crystal 1');
  indexed.send('i');
  await indexed.see('Crystal 0');
  await Promise.all([back.quit(),indexed.quit(),rgb.quit(),pixel.quit()]);
  assert.equal(board.online,0);
  assert.equal(board.close(),true);
});

test('graphics requires both a host opt-in and a granted session surface',async t=>{
  const board=createCraftBoard({automatic:false});
  const caps=makeCaps('modern',{kittyGraphics:true});
  for(const [id,graphics,bitmap] of [['text',undefined,true],['string','true',true],['noSurface',true,false]]) {
    const game=enter(t,board,{id,graphics},caps,bitmap);
    await game.see('Crystal at');
    const bytes=game.bytes();
    assert.match(bytes,/38;2;/);
    assert.doesNotMatch(bytes,/\x1b_G/);
    await game.quit();
  }
  board.close();
});

test('invalid identities fail before admission and closed boards refuse all calls',async()=>{
  for(const capacity of [0,-1,1.5,Infinity,'2'])
    assert.throws(()=>createCraftBoard({capacity}),RangeError);
  let closes=0;
  const store={load:()=>({profiles:[],edits:[]}),close(){closes++;}};
  const board=createCraftBoard({store});
  for(const id of [undefined,42,'','a b','../x','x\n','x\x1b','a'.repeat(65)])
    await assert.rejects(board.play(null,{id}),{code:'CRAFT_ID'});
  await assert.rejects(board.play(null),{code:'CRAFT_ID'});
  assert.equal(board.online,0);
  assert.equal(board.close(),true);
  assert.equal(board.close(),true);
  assert.equal(closes,1);
  await assert.rejects(board.play(null,{id:'valid'}),{code:'CRAFT_CLOSED'});
});

test('a failed save propagates, releases the slot and permits an idle shutdown',async t=>{
  let broken=true,closes=0;
  const store={load:()=>({profiles:[],edits:[]}),close(){closes++;},
    commit(){if(broken) throw Error('storage offline');}};
  const board=createCraftBoard({store,automatic:false,capacity:1});
  const first=enter(t,board,{id:'one'});
  await first.see('Crystal at');
  assert.equal(board.close(),false);
  assert.equal(closes,0);
  await assert.rejects(first.quit(),/storage offline/);
  assert.equal(board.online,0);
  broken=false;
  const back=enter(t,board,{id:'one'});
  await back.see('Crystal at');
  await back.quit();
  assert.equal(board.close(),true);
  assert.equal(closes,1);
});

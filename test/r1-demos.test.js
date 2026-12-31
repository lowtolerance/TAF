import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {presentationTiers} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {bitmapSurface} from '@lowtolerance/taf/term/bitmap';
import {createTestClock} from '@lowtolerance/taf/testing';
import {presentation} from '../src/session/presentation.js';
import {createLab} from '../examples/physics-lab/lab.js';
import {playLab} from '../examples/physics-lab/app.js';

test('presentation choices keep the text palette independent from pixels',()=>{
  const caps=makeCaps('modern',{color:256});
  assert.deepEqual(presentationTiers(),['ansi16']);
  assert.deepEqual(presentationTiers(caps),['ansi16','indexed256']);
  for (const mode of ['kitty','sixel','web']) {
    const choices=presentationTiers(caps,mode);
    assert.ok(Object.isFrozen(choices));
    assert.deepEqual(choices,['ansi16','indexed256','graphics']);
    assert.deepEqual(presentationTiers({...caps,graphicsDisabled:true},mode),['ansi16','indexed256']);
    for (const restricted of [{encoding:'cp437'},{color:16},{plain:true}])
      assert.deepEqual(presentationTiers({...caps,...restricted},mode),['ansi16']);
  }
  assert.deepEqual(presentationTiers({...caps,cells:true},'kitty'),['ansi16','indexed256']);
  assert.deepEqual(presentationTiers(makeCaps('web'),'web'),['ansi16','indexed256','truecolor','graphics']);
});

async function withDisplay(wire,app,check) {
  const clock=createTestClock();
  const session=new TerminalSession(wire,{clock,bitmap:wire.cells?undefined:caps=>bitmapSurface(caps,'auto')});
  presentation.get(session).viewClock=clock;
  const running=runApp(session,app);
  running.catch(()=>{});
  async function draw(ch) {
    if(ch) wire.send(wire.cells?{name:'char',ch}:wire.caps.encode(ch));
    await turn();
    const data=wire.take();
    return wire.cells?data.at(-1):Buffer.concat(data).toString('latin1');
  }
  try {
    await check(draw,()=>session.screen.ch.join(''));
    await draw('q');
    await running;
  } finally {
    session.close();
    await running.catch(()=>{});
  }
}

for (const name of ['roofline','ashwing','echo-vault','night-watch','star-ferry','tidepost','game-studio'])
  test(name+' cycles indexed pixels and restores native cells on withdrawal',async()=>{
    const {default:app}=await import('../examples/'+name+'/app.js');
    const wire=new MemoryTransport({caps:makeCaps('web',{color:256}),cells:true});
    const pixels={width:8,height:16};
    wire.pixels=pixels;
    await withDisplay(wire,app,async(draw,text)=>{
      await draw();
      assert.match(text(),/ANSI 16/);
      await draw('t');
      assert.match(text(),/ANSI 256/);
      const frame=await draw('t');
      assert.match(text(),/PIXEL/);
      assert.ok(frame.images[0].pixels.length);
      if (name==='game-studio') {
        await draw('v');
        assert.doesNotMatch(text(),/4 VIEWS|ANSI 16/);
      }
      delete wire.pixels;
      wire.resize(81,25);
      const fallback=await draw();
      assert.match(text(),/ANSI 256/);
      assert.doesNotMatch(text().slice(0,wire.cols),/PIXEL|RGB/);
      assert.ok(fallback && !fallback.images?.length);
      wire.pixels=pixels;
      wire.resize(80,25);
      assert.ok((await draw()).images[0].pixels.length);
      assert.match(text(),/PIXEL/);
      await draw('t');
      assert.match(text(),/ANSI 16/);
    });
  });

test('paused Lab restores its native HUD on withdrawal and preserves single stepping',async()=>{
  const room=await createLab(),bay=room.bay;
  const wire=new MemoryTransport({caps:makeCaps('modern',{kittyGraphics:true,cellWidth:8,cellHeight:16})});
  try {
    await withDisplay(wire,ui=>playLab(ui,room,{graphics:'kitty'}),async(draw,text)=>{
      await draw();
      await draw('p');
      assert.match(text(),/PHYSICS LAB.+HOLD.+ANSI 16/);
      await draw('t');
      await draw('t');
      assert.match(await draw('t'),/\x1b_Ga=T/);
      const tick=bay.world.tick;
      wire.caps={...wire.caps,kittyGraphics:false};
      const restored=await draw('n');
      assert.match(restored,/\x1b_Ga=d/);
      assert.doesNotMatch(restored,/\x1b_Ga=T/);
      assert.match(text(),/PHYSICS LAB.+HOLD.+ANSI 16/);
      assert.match(text(),/Arrows aim.+B ball.+V replay/);
      assert.equal(bay.world.tick,tick+1);
      wire.caps={...wire.caps,kittyGraphics:true};
      assert.match(await draw('n'),/\x1b_Ga=T/);
      assert.equal(bay.world.tick,tick+2);
      assert.equal(room.paused,true);
    });
  } finally { room.free(); }
});

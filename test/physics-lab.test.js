import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {bitmapSurface} from '@lowtolerance/taf/term/bitmap';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';
import {createLab} from '../examples/physics-lab/lab.js';
import lab,{playLab,createDisplay} from '../examples/physics-lab/app.js';

async function capture(profile,keys=[],options={}) {
  const result=await captureApp(lab,{profile,timeoutMs:15000,cols:80,rows:25,inspect:true,...options,
    steps:keys.map(key=>typeof key==='string'?{key}:key)});
  assertCleanCapture(result);
  assertAccessible(result);
  return result;
}

test('Lab starts in ANSI 16, caps upgrades and offers compact, plain and reduced-motion views',async()=>{
  const ansi=await capture('ansi',['t','b','left','p','d','w','n',{resize:[40,14]}],{reducedMotion:true});
  assert.match(ansi.text,/3D HOLD +ANSI 16/);
  assert.match(ansi.text,/X1 Z1/);
  assert.ok(ansi.frame.fg.every(x=>x<16) && ansi.frame.bg.every(x=>x<8));
  assert.match((await capture('web')).text,/ANSI 16/);
  const indexed=await capture('modern',['t','g','c']);
  assert.match(indexed.text,/256 COLOR/);
  assert.match(indexed.text,/GRAVITY -2 +PARTS 17/);
  assert.ok(indexed.frame.fg.some(x=>x>=16) && indexed.frame.fg.every(x=>x<256));
  const rgb=await capture('web',['t','t','d','right','b',{advance:100}]);
  assert.match(rgb.text,/TRUECOLOR/);
  assert.ok(rgb.frame.fg.some(x=>x>=0x1000000));
  assert.match((await capture('modern',['t','t','t'])).text,/ANSI 16/);
  assert.match((await capture('ansi',['h'],{cols:40,rows:14})).text,/Kick the rope/);
  const plain=await capture('ansi',['d','g'],{plain:true});
  assert.match(plain.text,/3D live/);
  assert.doesNotMatch(plain.text,/[▀▄█\x1b]/);
  assert.match((await capture('web',[{resize:[30,12]}])).text,/Resize/);
});

test('A shared bay advances once per tick, transfers its clock and cleans up both worlds',async()=>{
  const room=await createLab();
  const a=room.join(), b=room.join();
  assert.throws(()=>room.free(),/in use/);
  const first=room.bay;
  assert.equal(first.world.joints.length,3);
  b.input('c');
  b.input('c');
  assert.match(b.notice,/blocked/);
  assert.equal(first.pieces.size,17);
  for(let i=0;i<120;i++){a.update();b.update();}
  assert.equal(first.world.tick,120);
  assert.ok(first.hits>0);
  a.input('p'); b.update(); a.update();
  assert.equal(first.world.tick,120);
  b.input('n'); assert.equal(first.world.tick,121);
  b.input('p'); b.input('d');
  const second=room.bay;
  a.leave(); a.input('r'); b.update();
  assert.equal(second.world.tick,1);
  assert.equal(first.world.tick,121);
  b.input('w'); b.input('b');
  assert.deepEqual([...second.pieces.keys()].at(-1).position,[2,10.5,1]);
  b.input('g'); b.input('r');
  assert.equal(second.gravity,-12);
  assert.equal(second.world.joints.length,3);
  assert.equal(second.pieces.size,16);
  b.leave();
  room.free();
  assert.throws(()=>first.world.step());
  assert.throws(()=>second.world.step());
  assert.throws(()=>room.join());
});

for(const dimension of [2,3]) test(dimension+'D trajectories match with different render rates and tiers',async()=>{
  const run=async (tier,interval)=>{
    const room=await createLab(), player=room.join(), draw=createDisplay();
    if(dimension===3) player.input('d');
    try {
      const {bay}=room;
      let first, changed=false;
      for(let i=0;i<96;i++) {
        if(i===10) player.input('b');
        if(i===36) player.input('k');
        if(i===48) player.input(' ');
        if(i===60) player.input('g');
        player.update();
        if(tier && i%interval===0){
          const frame=draw(room,player,tier,80,25);
          const data=frame.pixels??frame.fg;
          first??=data.slice();
          if(data.some((v,i)=>first[i]!==v)) changed=true;
        }
      }
      if(tier) assert.ok(changed,tier+' should move');
      return {hits:bay.hits,bodies:bay.world.bodies.map(body=>[body.position,body.velocity,body.rotation])};
    } finally {player.leave();room.free();}
  };
  const expected=await run();
  for(const [tier,interval] of [['ansi16',12],['indexed256',6],['truecolor',4],['graphics',8]])
    assert.deepEqual(await run(tier,interval),expected,tier);
});

async function connect(room,caps,mode='text') {
  const wire=new MemoryTransport({caps,capacity:32});
  const bitmap=bitmapSurface(caps,mode);
  const session=new TerminalSession(wire,{bitmap});
  const running=runApp(session,ui=>playLab(ui,room,{graphics:bitmap.mode}));
  running.catch(()=>{});
  const send=async key=>{
    if(key) wire.send(key);
    for(let i=0;i<6;i++) await turn();
    return Buffer.concat(wire.take()).toString('latin1');
  };
  return {send,session,wire,running};
}

for(const mode of ['kitty','sixel']) test('Lab '+mode+' packets, grant limits, help, resize and concurrent callers',async()=>{
  const room=await createLab();
  const caps=makeCaps('modern',{kittyGraphics:true,sixel:true,cellWidth:8,cellHeight:16});
  const a=await connect(room,caps,mode);
  const b=await connect(room,makeCaps('ansi'),mode);
  const marker=mode==='kitty'?'\x1b_Ga=T':'\x1bP';
  try {
    const start=await a.send();
    assert.match(start,/ANSI 16/);
    assert.doesNotMatch(start,/\x1b_G|\x1bP/);
    assert.equal(room.players,2);
    await a.send('p');
    await b.send('t');
    assert.match(b.session.screen.ch.join(''),/ANSI 16/);
    assert.match(await a.send('t'),/38;5;/);
    assert.match(await a.send('t'),/38;2;/);
    const pixels=await a.send('t');
    assert.ok(pixels.includes(marker));
    console.log(mode,pixels.length,'initial bitmap bytes');
    const count=room.bay.pieces.size;
    await b.send('b');
    assert.equal(room.bay.pieces.size,count+1);
    assert.ok((await a.send('d')).includes(marker));
    assert.ok((await a.send('m')).includes(marker));
    assert.equal(room.bay.course,true);
    await b.send('f');
    assert.ok((await a.send('n')).includes(marker));
    assert.equal(room.bay.shots.size,1);
    // Exercise the inspector and a private replay over each granted protocol.
    assert.ok((await a.send('a')).includes(marker));
    assert.ok(room.bay.ride);
    await a.send('\x1b[C');
    await a.send('n');
    assert.ok((await a.send('i')).includes(marker));
    assert.ok((await a.send('v')).includes(marker));
    const prior=room.bay.world.tick;
    await a.send('n');
    assert.equal(room.bay.world.tick,prior);
    assert.ok((await a.send('v')).includes(marker));
    // Check a real sensor/constraint scene through both bitmap encoders.
    assert.ok((await a.send('y')).includes(marker));
    assert.ok(room.bay.yard);
    await b.send(' ');
    assert.ok((await a.send('n')).includes(marker));
    assert.equal(room.bay.machine.cuts,1);
    assert.ok((await a.send('u')).includes(marker));
    assert.equal(room.bay.undertow,true);
    await b.send('g');
    assert.ok((await a.send('n')).includes(marker));
    assert.equal(room.bay.tide.flow,-4);
    assert.ok((await a.send('x')).includes(marker));
    assert.ok(room.bay.skyline);
    await b.send(' ');
    assert.ok((await a.send('n')).includes(marker));
    assert.equal(room.bay.hits,0);
    assert.equal(room.bay.pilots.size,2);
    const help=await a.send('h');
    assert.match(help,/CONTROLS/);
    assert.ok(!help.includes(marker));
    if(mode==='kitty') assert.match(help,/\x1b_Ga=d/);
    assert.ok((await a.send('h')).includes(marker));
    a.wire.resize(40,14);
    assert.ok((await a.send()).includes(marker));
    assert.match(await a.send('t'),/ANSI 16/);
    await a.send('q'); await a.running;
    assert.equal(room.players,1);
    await b.send('q'); await b.running;
  } finally {
    a.session.close(); b.session.close();
    await Promise.allSettled([a.running,b.running]);
    room.free();
  }
});


test('Undertow keyboard, saved and reloaded current, plain view and compact help',async()=>{
  const options={cols:40,rows:14,reducedMotion:true};
  const preview=await capture('ansi',['p','u','d','g','n','k','g','n','l','n'],options);
  assert.match(preview.text,/UNDERTOW +3D HOLD +ANSI 16/);
  assert.match(preview.text,/DOCK 0 +DAM 0\/6 +60S +WEST/);
  const help=await capture('ansi',['u','h'],options);
  assert.match(help.text,/green dock[\s\S]+Late correction[\s\S]+Q quit/);
  const plain=await capture('ansi',['p','u','g','n'],{plain:true});
  assert.match(plain.text,/Undertow 2D paused/);
  assert.match(plain.text,/Current -4/);
  assert.doesNotMatch(plain.text,/[▀▄█\x1b]/);
});

test('Skyline starts in VGA at 40x14 and describes the active district in plain mode',async()=>{
  const options={cols:40,rows:14,reducedMotion:true};
  const start=await capture('ansi',['p','x','d','g','up','n'],options);
  assert.match(start.text,/SKYLINE +3D HOLD +ANSI 16/);
  assert.match(start.text,/6002M +RINGS 0 +ZONES 9 FAR/);
  const plain=await capture('ansi',['p','x','g','n'],{...options,plain:true});
  assert.match(plain.text,/Skyline 2D paused/);
  assert.match(plain.text,/6002M/);
  const help=await capture('ansi',['x','h'],options);
  assert.match(help.text,/Fly through the yellow rings/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {inflateSync} from 'node:zlib';
import {adaptiveDisplay,bitmapSurface,graphicsMode} from '@lowtolerance/taf/term/bitmap';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';

const caps = {kittyGraphics:true,sixel:true,cellWidth:8,cellHeight:16};
const frame = {pixels:Uint16Array.of(63488,0,31),pitch:2,width:1,height:2};

function pair(t, options={}, sessionOptions={}) {
  const wire = new MemoryTransport(options);
  const session = new TerminalSession(wire,sessionOptions);
  t.after(()=>session.close());
  return {session,wire,take:()=>Buffer.concat(wire.take()).toString('ascii')};
}

function noise(width,height) {
  const pixels = new Uint16Array(width*height);
  let seed = 42;
  for (let i=0;i<pixels.length;i++) pixels[i] = (seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>16;
  return {width,height,pixels};
}

test('graphics require explicit host assertions and a non-text request',()=>{
  assert.equal(graphicsMode(caps),'text');
  assert.equal(graphicsMode(caps,'auto'),'kitty');
  assert.equal(graphicsMode(caps,'sixel'),'sixel');
  assert.equal(graphicsMode({...caps,kittyGraphics:false},'auto'),'sixel');
  for (const args of [[],[null,'auto'],[{},'auto'],[caps],[caps,'unknown'],[{sixel:true},'auto'],
    [{...caps,cellWidth:0},'sixel'],[{...caps,cellHeight:8.5},'sixel'],[{...caps,cellWidth:8193},'sixel'],
    [{...caps,cellWidth:NaN},'sixel'],[{...caps,kittyGraphics:false},'kitty'],[{kittyGraphics:true},'sixel'],
    [{...caps,encoding:'cp437'},'auto'],[{...caps,color:16},'auto'],[{...caps,cells:true},'auto'],
    [{...caps,plain:true},'auto'],[{kittyGraphics:1},'auto'],[{term:'xterm-kitty',color:'truecolor'},'auto']]) {
    const surface = bitmapSurface(...args);
    assert.equal(surface.mode,'text');
    assert.equal(surface.draw(frame,80,25),'');
    assert.equal(surface.clear(),'');
  }
  assert.match(bitmapSurface(caps,'kitty',8192).draw(frame,80,25),/i=8192,/);
  for (const id of [0,1.5,-1,8193,'1',Infinity]) assert.throws(()=>bitmapSurface(caps,'auto',id),RangeError);
});

test('Kitty supports padded RGB565 rows, centered placement, bounded chunks and owner deletion',()=>{
  const surface = bitmapSurface(caps,'auto');
  assert.equal(surface.draw(frame,1,1),'');
  const data = surface.draw(frame,80,25);
  assert.match(data,/^\x1b7\x1b\[1;29H\x1b_Ga=T,i=731,p=1,C=1,f=24,o=z,s=1,v=2,c=24,r=24,/);
  assert.deepEqual([...inflateSync(Buffer.from(data.split('m=0;')[1].split('\x1b')[0],'base64'))],[255,0,0,0,0,255]);
  const larger = surface.draw(noise(160,144),80,25);
  const chunks = [...larger.matchAll(/\x1b_G[^;]*m=(\d);([a-zA-Z0-9+/=]+)\x1b\\/g)];
  assert.ok(chunks.length>1);
  for (let i=0;i<chunks.length;i++) {
    assert.equal(chunks[i][1],i===chunks.length-1 ? '0' : '1');
    assert.ok(chunks[i][2].length<=4096);
  }
  assert.equal(inflateSync(Buffer.from(chunks.map(c=>c[2]).join(''),'base64')).length,160*144*3);
  assert.equal(surface.clear(),'\x1b_Ga=d,d=I,q=2,i=731;\x1b\\');
  assert.equal(surface.clear(),'');
});

test('Sixel uses fixed colors, repeated columns, partial bands and snapshotted pixel geometry',()=>{
  const settings = {...caps};
  const surface = bitmapSurface(settings,'sixel');
  settings.cellHeight = NaN;
  assert.ok(surface.draw(frame,80,25).includes('$#48;2;100;0;0@$#3;2;0;0;100A'));
  const solid = {width:16,height:14,pixels:new Uint16Array(16*14)};
  assert.match(surface.draw(solid,80,25),/q"1;1;16;14\$#0;2;0;0;0!16~-\$#0!16~-\$#0!16B/);
  assert.match(surface.draw(solid,1,2),/q"1;1;8;7/);
  assert.equal(surface.clear(),'\x1b[2J');
  assert.equal(surface.clear(),'');
});

test('invalid frame bounds and incompressible images fall back without sending partial controls',()=>{
  const large = noise(1024,512);
  for (const mode of ['sixel','kitty']) {
    const surface = bitmapSurface(caps,mode);
    for (const change of [{width:0},{width:8193},{width:1.5},{height:-1},{height:NaN},{pitch:0},
      {pitch:Number.MAX_SAFE_INTEGER},{pitch:1.1},{height:2,pixels:new Uint16Array(2)},
      {pixels:new Uint8Array(8)},{width:1024,height:513,pixels:new Uint16Array(1024*513)}]) {
      assert.equal(surface.draw({...frame,...change},80,25),'');
    }
    assert.equal(surface.draw(null,80,25),'');
    assert.equal(surface.draw(frame,8193,25),'');
    assert.equal(surface.draw(frame,80,1),'');
    assert.equal(surface.draw(large,300,120),'');
    assert.equal(surface.clear(),'');
    assert.ok(surface.draw(frame,80,25));
    assert.equal(surface.draw(frame,0,25),'');
    assert.ok(surface.clear(),'A rejected draw must preserve the previous cleanup');
  }
});

test('plain, classic, cell and transfer sessions never accept bitmap output',async t=>{
  const surface = bitmapSurface(caps,'auto');
  const bytes = Buffer.from(surface.draw(frame,80,25));
  for (const args of [[{cells:true}],[{caps:makeCaps('ansi')}],[{caps:makeCaps('modern',{color:16})}],
    [{},{plain:true}]]) {
    const {session,wire} = pair(t,...args);
    assert.equal(session.bitmapReady,false);
    assert.equal(session.tryBitmap(bytes),false);
    assert.equal(surface.present(session,frame),false);
    assert.deepEqual(wire.take(),[]);
  }
  const {session,wire} = pair(t);
  assert.ok(session.bitmapReady);
  const largest = new Uint8Array(1024*1024+128);
  assert.equal(session.tryBitmap(largest),true);
  assert.equal(wire.take()[0],largest);
  for (const bad of ['text',new Uint8Array(),new Uint8Array(largest.length+1)]) assert.equal(session.tryBitmap(bad),false);
  await session.binary(()=>{
    assert.equal(session.tryBitmap(bytes),false);
    assert.equal(surface.present(session,frame),false);
  });
  assert.deepEqual(wire.take(),[Buffer.from('\x1b[0m\x1b[2J\x1b[H')]);
  await runApp(session,ui=>{
    assert.equal(ui.tryBitmap,undefined);
    assert.equal(surface.present(ui,frame),false);
  });
  assert.deepEqual(wire.take(),[]);
  assert.ok(session.tryBitmap(bytes));
  assert.deepEqual(wire.take(),[bytes]);
  assert.ok(surface.present(session,frame));
  wire.take();
  await runApp(session,ui=>{
    surface.release(ui);
    assert.equal(surface.present(ui,frame),false);
  });
  assert.deepEqual(wire.take(),[]);
  surface.release(session);
  assert.match(wire.take()[0].toString(),/d=I/);
  session.close();
  assert.equal(session.tryBitmap(bytes),false);
});

test('blocked image writes retire once ahead of the newest text, with no queued bitmap',t=>{
  const {session,take} = pair(t,{capacity:1},{diagnostics:true});
  const surface = bitmapSurface(caps,'auto');
  session.screen.put(0,0,'old');
  session.flush();
  assert.match(take(),/old/);
  assert.equal(surface.present(session,frame),true);
  assert.equal(session.bitmapReady,false);
  assert.equal(surface.present(session,{get pixels(){throw Error('must skip encoding');}}),false);
  assert.equal(surface.present(session,frame),false);
  session.flush();
  session.screen.put(0,0,'new');
  session.flush();
  assert.match(take(),/a=T/);
  assert.equal(take(),'\x1b_Ga=d,d=I,q=2,i=731;\x1b\\');
  const text = take();
  assert.match(text,/new/);
  assert.doesNotMatch(text,/old|a=T|d=I/);
  assert.equal(take(),'');
  assert.ok(session.bitmapReady);
  assert.equal(session.diagnostics.deferredFlushes,2);
});

test('unchanged text repaints after overlays and cleanup follows ownership and geometry',t=>{
  const {session,take,wire} = pair(t);
  const kitty = bitmapSurface(caps,'kitty',17);
  const sixel = bitmapSurface(caps,'sixel');
  session.screen.put(0,0,'unchanged');
  session.flush();
  take();
  assert.ok(kitty.present(session,frame));
  assert.ok(kitty.present(session,frame));
  assert.doesNotMatch(take(),/d=I/);
  session.flush();
  assert.match(take(),/d=I,q=2,i=17;.*unchanged/);
  assert.ok(kitty.present(session,frame));
  assert.ok(sixel.present(session,frame));
  assert.match(take(),/d=I,q=2,i=17;.*\x1bP/);
  kitty.release(session);
  assert.equal(take(),'');
  assert.ok(sixel.present(session,{...frame,height:1}));
  assert.match(take(),/^\x1b\[2J.*\x1bP/);
  wire.resize(70,20);
  assert.equal(take(),'\x1b[2J');
  assert.ok(sixel.present(session,frame));
  take();
  assert.equal(sixel.present(session,{...frame,pitch:0}),false);
  sixel.release(session);
  assert.equal(take(),'\x1b[2J');
  assert.ok(kitty.present(session,frame));
  take();
  session.close();
  assert.match(take(),/d=I,q=2,i=17;/);
});

test('retire the active image before raw handoff, never retry a failed transport write',async t=>{
  const {session,take,wire} = pair(t);
  const image = bitmapSurface(caps,'auto');
  assert.ok(image.present(session,frame));
  take();
  const raw = session.openRaw(()=>{});
  raw.write(Buffer.from('handoff'));
  await raw.close();
  assert.match(take(),/d=I.*handoff/);
  let calls = 0;
  wire.write=()=>{ calls++; throw Error('line failure'); };
  assert.equal(image.present(session,frame),false);
  assert.equal(calls,1);
  assert.equal(session.closed,true);
  image.release(session);
  assert.equal(calls,1);
});

test('adaptive display reads live grants, scales Kitty to measured pixels and retires images',t=>{
  const {wire,session,take} = pair(t,{cols:10,rows:5,caps:makeCaps('modern',{...caps,cellWidth:4,cellHeight:8})});
  const display=adaptiveDisplay(session,{request:'auto'});
  const scene=noise(80,64);
  assert.equal(display.present(scene),'kitty');
  assert.match(take(),/s=40,v=32,c=10,r=4/);
  wire.resize(5,3);
  assert.match(take(),/d=I/);
  assert.equal(display.present(scene),'kitty');
  assert.match(take(),/s=20,v=16/);
  wire.caps.kittyGraphics=false;
  assert.equal(display.present(scene),'sixel');
  assert.match(take(),/d=I.*\x1bP/);
  wire.caps.cellWidth=0;
  assert.equal(display.present(scene),'blocks');
  assert.match(take(),/^\x1b\[2J/);
  display.release();
});

test('adaptive defaults and budget keep the shared screen and preserve pitched colors',t=>{
  for (const opts of [{},{request:'auto',maxBitmapBytes:10}]) {
    const {session,wire} = pair(t,{cols:4,rows:2,caps:makeCaps('modern',caps)});
    const display=adaptiveDisplay(session,opts);
    assert.equal(display.present(frame),'blocks');
    const text=Buffer.concat(wire.take()).toString();
    assert.doesNotMatch(text,/\x1b_G|\x1bP/);
    assert.match(text,/▀/);
    assert.equal(session.screen.get(1,0).fg,0x1ff0000);
    assert.equal(session.screen.get(1,1).bg,0x10000ff);
    assert.equal(display.present(frame),'blocks');
    assert.equal(wire.take().length,0);
  }
});

test('classic, cells and plain never upgrade even with hostile assertions',async t=>{
  const classic=pair(t,{caps:makeCaps('ansi',caps)});
  assert.equal(adaptiveDisplay(classic.session,{request:'auto'}).present(frame),'blocks');
  const bytes=Buffer.concat(classic.wire.take());
  assert.ok(bytes.includes(0xdf));
  assert.doesNotMatch(bytes.toString('latin1'),/\x1b_G|\x1bP|[34]8;[25];/);
  const cells=pair(t,{cells:true,caps:makeCaps('web',caps)});
  assert.equal(adaptiveDisplay(cells.session,{request:'auto'}).present(frame),'blocks');
  assert.ok(cells.wire.take()[0].ch.includes('▀'));
  const plain=pair(t,{caps:makeCaps('modern',caps)},{plain:true});
  assert.equal(adaptiveDisplay(plain.session,{request:'auto'}).present(frame,'Blue sky'),'plain');
  assert.match(plain.take(),/^status Blue sky\r\n$/);
  await runApp(classic.session,ui=>assert.throws(()=>adaptiveDisplay(ui),TypeError));
});

test('adaptive output drops blocked frames, rejects invalid frames and respects raw ownership',async t=>{
  const {wire,session,take}=pair(t,{capacity:1,caps:makeCaps('modern',caps)});
  const display=adaptiveDisplay(session,{request:'auto'});
  assert.equal(display.present(frame),'kitty');
  assert.equal(display.present(frame),'skipped');
  assert.match(take(),/_G/);
  assert.equal(display.present({...frame,pitch:0}),'skipped');
  assert.match(take(),/d=I/);
  const other=pair(t,{caps:makeCaps('modern',caps)});
  const raw=other.session.openRaw(()=>{});
  assert.equal(adaptiveDisplay(other.session,{request:'auto'}).present(frame),'skipped');
  await raw.close();
  assert.throws(()=>adaptiveDisplay(session,{maxBitmapBytes:0}),RangeError);
  wire.close();
  assert.equal(display.present(frame),'skipped');
});

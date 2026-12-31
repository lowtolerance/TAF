import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {detectClient,clientDiagnostics,inspectClient} from '@lowtolerance/taf/term/client';
import {indexedDisplay} from '@lowtolerance/taf/term/indexed';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {decodeIndexed} from './fixtures/r3-idx1.js';

const answer='\x1bP>|TAF Relay Native IDX1\x1b\\', deletion='\x1b_Ga=d,d=I,q=2,i=732;\x1b\\';
const read = t => Buffer.concat(t.take()).toString('latin1');
const frame = (width=320,height=200) => ({
  width,height,indices:Buffer.alloc(width*height,1),palette:Buffer.from(Array.from({length:768},(_,i)=>i)),
});
function receive(bytes,previous) {
  assert.ok(bytes.includes('\x1b_Ga=T'));
  return decodeIndexed(bytes.slice(bytes.indexOf('\x1b_Ga=T')),previous);
}
function open(t,overrides={},capacity=16,options={request:'auto'},policy={}) {
  const caps=makeCaps('modern',{indexedGraphics:true,...overrides});
  const wire=new MemoryTransport({caps,capacity});
  const session=new TerminalSession(wire,{...policy,diagnostics:true});
  const display=indexedDisplay(session,options);
  t.after(()=>session.close());
  return {caps,wire,session,display,read:()=>read(wire)};
}

for (const kind of ['ssh','telnet','web']) test(kind+' negotiates only a complete IDX1 reply on the existing reader',async t=>{
  const wire=new MemoryTransport({caps:makeCaps('modern')});
  wire.kind=kind;
  const connected=detectClient(wire,{allow:{indexedGraphics:true}});
  await turn();
  assert.equal(read(wire),'\x1b[>q');
  for (const ch of 'u'+answer+'v') wire.send(Buffer.from(ch));
  assert.equal((await connected).indexedGraphics,true);
  const session=new TerminalSession(wire);
  t.after(()=>session.close());
  assert.equal(wire.listenerCount('data'),1);
  assert.equal((await session.key(200)).ch,'u');
  assert.equal((await session.key(200)).ch,'v');
  assert.equal(indexedDisplay(session,{request:'auto'}).present(frame()),'indexed');
  const {effective,observed}=clientDiagnostics(session);
  assert.ok(observed.indexedGraphics && effective.indexedGraphics);
  assert.equal(effective.activeGraphics,'indexed');
});

test('silence, a near match and a late answer never grant IDX1',async t=>{
  for (const answerNow of [false,true]) {
    const wire=new MemoryTransport();
    const connected=detectClient(wire,{timeoutMs:25,allow:{indexedGraphics:true}});
    await turn();
    if (answerNow) wire.send(answer.replace('IDX1','IDX11'));
    assert.ok(!(await connected).indexedGraphics);
    const session=new TerminalSession(wire);
    t.after(()=>session.close());
    wire.send(answer);
    assert.equal(indexedDisplay(session,{request:'auto'}).present(frame()),'blocks');
    assert.doesNotMatch(read(wire),/f=1001/);
  }
});

test('separate callers keep native RGB, palette-only deltas, text and resets independent',t=>{
  const a=open(t), b=open(t,{indexedGraphics:false}), c=open(t);
  const img=frame();
  assert.equal(a.display.present(img),'indexed');
  let image=receive(a.read());
  assert.deepEqual(image.palette,img.palette);
  assert.equal(image.seq,0);
  assert.equal(b.display.present(img,'Hull','Hull 9'),'blocks');
  assert.doesNotMatch(b.read(),/f=1001/);
  assert.equal(c.display.present(img),'indexed');
  const first=receive(c.read());
  img.palette[5]^=255;
  a.display.present(img);
  image=receive(a.read(),image);
  assert.equal(image.flags,1);
  assert.deepEqual(image.palette,img.palette);
  a.display.reset();
  assert.equal(a.read(),deletion);
  a.display.present(img);
  assert.equal(receive(a.read()).seq,0);
  c.display.present(img);
  assert.equal(receive(c.read(),first).seq,1);
  for (const retire of [()=>a.wire.resize(40,14),()=>a.session.flush(),()=>a.display.release()]) {
    retire();
    assert.ok(a.read().startsWith(deletion));
    a.display.present(img);
    const next=receive(a.read());
    assert.deepEqual([next.seq,next.cols,next.rows],[0,40,14]);
  }
  a.session.close();
  assert.ok(a.read().includes(deletion));
});

test('default, ANSI 16, plain, denied, over-budget and generic Kitty paths',t=>{
  const img=frame();
  for (const c of [open(t,{},16,{}),open(t,{graphicsDisabled:true}),open(t,{color:16}),
    open(t,{encoding:'cp437'}),open(t,{},16,{request:'auto',maxBitmapBytes:88}),
    open(t,{},16,undefined,{linkBytesPerSecond:80})]) {
    assert.equal(c.display.present(img,'Hull 9','Hull 9'),'blocks');
    const text=decodeCP437(Buffer.from(c.read(),'latin1'));
    assert.match(text,/Hull/);
    assert.doesNotMatch(text,/\x1b_G/);
    if (c.caps.color===16 || c.caps.encoding==='cp437') assert.doesNotMatch(text,/[34]8;[25];/);
  }
  const reader=open(t,{},16,undefined,{plain:true});
  assert.equal(reader.display.present(img,'Hull 9'),'plain');
  assert.match(reader.read(),/Hull 9/);
  const kitty=open(t,{indexedGraphics:false,kittyGraphics:true});
  assert.equal(kitty.display.present(img),'kitty');
  assert.match(kitty.read(),/f=24,/);
});

test('only packed native indices can use IDX1, including after VGA and RGB565 mode changes',t=>{
  const c=open(t,{kittyGraphics:true});
  for (const fallback of [frame(640,480),{...frame(),pitch:321,indices:Buffer.alloc(321*200)},
    {width:320,height:200,pixels:new Uint16Array(64000)}]) {
    assert.equal(c.display.present(frame()),'indexed');
    assert.equal(receive(c.read()).seq,0);
    assert.equal(c.display.present(fallback),'kitty');
    const bytes=c.read();
    assert.ok(bytes.startsWith(deletion));
    assert.doesNotMatch(bytes,/f=1001/);
    assert.match(bytes,/f=24,/);
  }
  for (const invalid of [null,{...frame(),pitch:100},{...frame(),palette:new Uint8Array(770)},frame(1024,1024)])
    assert.equal(c.display.present(invalid),'skipped');
});

test('accepted blocked writes advance exactly once, revocation retires before deferred text',t=>{
  // Exercise ordering on a fast, capacity-one writer. Host scheduling and
  // decoder time must not accidentally trigger the slow-link graphics veto.
  let now=0;
  t.mock.method(performance,'now',()=>now++);
  for (const pending of [true,false]) {
    const c=open(t,{},1), img=frame();
    assert.equal(c.display.present(img),'indexed');
    img.indices[42]=77;
    assert.equal(c.display.present(img),'skipped');
    const first=receive(c.read());
    assert.equal(c.display.present(img),'indexed');
    let second;
    if (!pending) second=receive(c.read(),first);
    c.caps.indexedGraphics=false;
    assert.equal(c.display.present(img,'Hull','Hull 8'),'blocks');
    if (pending) second=receive(c.read(),first);
    assert.equal(second.seq,1);
    assert.deepEqual(second.indices,img.indices);
    assert.equal(c.read(),deletion);
    assert.match(c.read(),/Hull/);
    c.caps.indexedGraphics=true;
    assert.equal(c.display.present(img),'indexed');
    assert.equal(receive(c.read()).seq,0);
  }
});

test('saved text choices veto the version query and stale grants',async t=>{
  for (const choices of [{encoding:'cp437'},{color:16}]) {
    const wire=new MemoryTransport({caps:makeCaps('modern',{indexedGraphics:true})});
    const result=await detectClient(wire,{choices,allow:{indexedGraphics:true}});
    assert.ok(!result.indexedGraphics);
    assert.equal(read(wire),'');
    const session=new TerminalSession(wire);
    t.after(()=>session.close());
    assert.equal(indexedDisplay(session,{request:'auto'}).present(frame()),'blocks');
  }
});

test('combined detection keeps Kitty and IDX1 independent and ignores a pasted version string',async t=>{
  for (const grant of [false,true]) {
    const wire=new MemoryTransport({caps:makeCaps('modern',{term:'xterm-256color'})});
    const connected=detectClient(wire,{allow:{indexedGraphics:true,kittyGraphics:true}});
    await turn();
    assert.equal(read(wire),'\x1b[c');
    const da='\x1b[?62;4;22c';
    wire.send(da);
    await turn();
    const ask=read(wire);
    assert.ok(ask.includes('\x1b[>q'));
    const id=/Gi=(\d+),/.exec(ask)[1];
    if(grant) wire.send(answer);
    else wire.send('\x1b[200~'+answer+'\x1b[201~\x1b_Gi='+id+';OK\x1b\\');
    wire.send(da);
    const caps=await connected;
    assert.equal(!!caps.indexedGraphics,grant);
    assert.equal(!!caps.kittyGraphics,!grant);
    assert.equal(inspectClient(wire).status,'complete');
    const session=new TerminalSession(wire);
    t.after(()=>session.close());
    assert.equal(indexedDisplay(session,{request:'auto'}).present(frame()),grant?'indexed':'kitty');
  }
});

test('a revoked native frame can drain into RGB565 cells and a fresh image owner',t=>{
  const c=open(t,{},1);
  c.display.present(frame());
  c.caps.graphicsDisabled=true;
  const rgb={width:2,height:2,pixels:new Uint16Array(4)};
  assert.equal(c.display.present(rgb,'Landing','Landing'),'blocks');
  assert.match(c.read(),/f=1001/);
  assert.equal(c.read(),deletion);
  assert.match(c.read(),/Landing/);
  c.caps.graphicsDisabled=false;
  const replacement=indexedDisplay(c.session,{request:'auto'});
  assert.equal(replacement.present(frame()),'indexed');
  assert.equal(receive(c.read()).seq,0);
  c.display.release();
  assert.equal(c.read(),'');
});

test('a resize inside write retires the just-enqueued reference',t=>{
  const c=open(t);
  const write=c.wire.write.bind(c.wire);
  c.wire.write=bytes=>{
    const result=write(bytes);
    if(bytes.includes('f=1001')) {
      c.wire.write=write;
      c.wire.resize(40,14);
    }
    return result;
  };
  assert.equal(c.display.present(frame()),'skipped');
  assert.ok(c.read().endsWith(deletion));
  assert.equal(c.display.present(frame()),'indexed');
  assert.equal(receive(c.read()).seq,0);
});

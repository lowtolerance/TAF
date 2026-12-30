import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {capabilitiesFor} from '@lowtolerance/taf/term/client';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {linkBudget} from '../../src/session/link.js';

function pair(t,options={},policy={}) {
  const w=new MemoryTransport(options);
  const s=new TerminalSession(w,policy);
  t.after(()=>s.close());
  return {w,s,read:()=>capabilitiesFor(s)};
}

test('slow drains step down quickly, recovery needs sustained writable samples',()=>{
  let time=0;
  const b=linkBudget(undefined,()=>time);
  b.drain(80);
  assert.equal(b.fps(60),10);
  assert.equal(b.bitmapBytes,32768);
  b.drain(100);
  assert.equal(b.fps(60),3);
  assert.equal(b.bitmapBytes,0);
  for(let i=0;i<100;i++) b.frame(500,true);
  assert.equal(b.quality,'slow');
  time+=2000;
  b.frame(500,true);
  assert.equal(b.quality,'strained');
  time+=60000;
  b.frame(500,true);
  assert.equal(b.quality,'strained');
  for(let i=0;i<7;i++) { time+=300; b.drain(1); }
  assert.equal(b.quality,'normal');
  b.drain(300);
  assert.equal(b.quality,'slow');
});

test('pressure stays local, input survives and the latest screen drains',async t=>{
  const {w,s,read}=pair(t,{capacity:1});
  const other=pair(t);
  let time=100;
  t.mock.method(performance,'now',()=>time);
  s.flush();
  assert.equal(read().linkQuality,'blocked');
  assert.equal(read().maxFPS,0);
  w.send('q');
  assert.equal((await s.key()).ch,'q');
  for(const ch of ['X','Y']) { s.screen.set(0,0,ch); s.flush(); }
  time+=400;
  w.take();
  assert.match(Buffer.concat(w.take()).toString(),/Y/);
  assert.equal(read().maxFPS,3);
  assert.equal(other.read().maxFPS,60);
  assert.equal(other.w.take().length,0);
});

test('byte hint budgets complete images and scheduled frames, never text or controls',t=>{
  const {w,s,read}=pair(t,{caps:makeCaps('modern',{kittyGraphics:true})},{linkBytesPerSecond:40});
  const d=adaptiveDisplay(s,{request:'auto'});
  assert.equal(d.present({pixels:Uint16Array.of(31),pitch:1,width:1,height:1}),'blocks');
  const bytes=Buffer.concat(w.take());
  assert.ok(bytes.length>10 && !bytes.includes('_G'));
  assert.equal(read().maxFPS,Math.max(1,Math.floor(40/bytes.length)));
  s.control(Buffer.from('test'));
  assert.equal(Buffer.concat(w.take()).toString(),'test');
  const b=linkBudget(4000);
  b.frame(1000,true);
  assert.equal(b.fps(60),4);
  for(let i=0;i<40;i++) b.frame(10,true);
  assert.equal(b.fps(60),60);
});

test('classic ceilings, reader mode and resized cell budgets remain independent',t=>{
  const ansi=pair(t,{caps:makeCaps('ansi')});
  assert.equal(ansi.read().maxFPS,5);
  assert.equal(ansi.s.bitmapReady,false);
  assert.equal(pair(t,{},{plain:true}).read().maxFPS,0);
  const cells=pair(t,{cells:true});
  assert.equal(cells.read().maxFPS,20);
  cells.w.resize(160,50);
  assert.equal(cells.read().maxFPS,5);
  for(const n of [0,-1,NaN,1.5,Infinity]) assert.throws(()=>pair(t,{},{linkBytesPerSecond:n}),RangeError);
  assert.throws(()=>pair(t,{cells:true},{linkBytesPerSecond:10}),TypeError);
});

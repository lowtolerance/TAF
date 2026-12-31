import test from 'node:test';
import assert from 'node:assert/strict';
import {TerminalSession} from '@lowtolerance/taf/session';
import {FramePace} from '@lowtolerance/taf/term/frame-pace';
import {indexedDisplay} from '@lowtolerance/taf/term/indexed';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {decodeIndexed} from './fixtures/r3-idx1.js';
import {linkBudget} from '../src/session/link.js';

function fixture(t,kind,capacity=16,options={}) {
  const wire=new MemoryTransport({capacity,caps:makeCaps('modern',{indexedGraphics:true})});
  wire.kind=kind;
  const session=new TerminalSession(wire,options);
  t.after(()=>session.close());
  const display=indexedDisplay(session,{request:'auto'});
  const frame={width:320,height:200,palette:Buffer.alloc(768),indices:Buffer.alloc(64000)};
  let seed=1;
  function paint(){
    for(let i=0;i<33000;i++) frame.indices[i]=(seed=Math.imul(seed,1664525)+1013904223)>>>24;
    return display.present(frame);
  }
  return {wire,session,paint,frame};
}

// A FIFO hidden downstream of an always-writable local socket. Each DSR
// traverses all earlier bytes and returns after a fixed reverse delay.
function replay(t,kind,mbps,statusProbes,reverse=5) {
  const {wire,session,paint,frame}=fixture(t,kind);
  let now=0,tail=0,reply,previous,queries=0,first=0;
  const ages=[];
  const pace=FramePace.forSession(session,{clock:()=>now,statusProbes});
  for(let i=0;i<300;i++){
    const time=i*1000/30;
    if(reply<=time){
      now=reply;
      reply=undefined;
      wire.send('\x1b[0n');
    }
    now=time;
    if(!pace.ready()) continue;
    assert.equal(paint(),'indexed');
    pace.sent();
    const data=Buffer.concat(wire.take()).toString('latin1');
    tail=Math.max(now,tail)+data.length/(125*mbps);
    const probe=data.endsWith('\x1b[5n');
    if(probe){
      assert.equal(reply,undefined);
      reply=tail+reverse;
      queries++;
    }
    const payload=data.slice(data.indexOf('\x1b_Ga=T'),probe?-4:undefined);
    previous=decodeIndexed(payload,previous);
    assert.deepEqual(previous.indices,frame.indices);
    if(i<90) first++;
    if(i>=150) ages.push(tail-now);
  }
  ages.sort((a,b)=>a-b);
  return {queries,first,count:ages.length,median:ages[Math.floor(ages.length/2)],max:ages.at(-1)};
}

for(const [kind,speed] of [['ssh',5],['telnet',10]]) test(kind+' hidden '+speed+' Mbps queue',t=>{
  const r=replay(t,kind,speed);
  t.diagnostic(JSON.stringify(r));
  assert.ok(r.queries>5 && r.median<160 && r.max<450 && r.count>=speed*8);
});

test('fast startup, timeout recovery, opt-out and WebSocket silence',t=>{
  const fast=replay(t,'ssh',40);
  assert.ok(fast.first>=60 && fast.count===150);
  const silent=replay(t,'telnet',40,undefined,Infinity);
  assert.equal(silent.queries,1);
  assert.equal(silent.count,150);
  assert.equal(replay(t,'web',40).queries,0);
  assert.equal(replay(t,'ssh',40,false).queries,0);
});

test('strained links admit bounded IDX1 keys but retain hard limits',t=>{
  const l=linkBudget();
  l.drain(90);
  assert.equal(l.bitmapBytes,32768);
  assert.ok(l.indexedBytes>=87000);
  l.drain(300);
  assert.equal(l.indexedBytes,0);
  const capped=fixture(t,'ssh',16,{linkBytesPerSecond:120000});
  assert.equal(capped.paint(),'blocks');
});

test('a blocked indexed writer probes after drain and recovers with a fresh key',t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const {wire,session,paint}=fixture(t,'ssh',1);
  const pace=FramePace.forSession(session,{clock:()=>now});
  assert.ok(pace.ready());
  assert.equal(paint(),'indexed');
  pace.sent();
  now=100;
  wire.take();
  now=250;
  assert.equal(pace.ready(),false);
  assert.equal(Buffer.concat(wire.take()).toString(),'\x1b[5n');
  wire.send('\x1b[0n');
  assert.equal(paint(),'indexed');
  now+=320;
  wire.take();
  assert.equal(paint(),'blocks');
  wire.take();
  wire.take();
  for(let i=0;i<10;i++){
    now+=310;
    // All-black fallback can remain unchanged and produce no clean writes.
    if(paint()==='indexed'){
      const data=Buffer.concat(wire.take()).toString('latin1');
      assert.equal(decodeIndexed(data.slice(data.indexOf('\x1b_Ga=T'))).seq,0);
      return;
    }
    wire.take();
  }
  assert.fail('did not resume pixels');
});

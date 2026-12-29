import test from 'node:test';
import assert from 'node:assert/strict';
import {terminalPacing} from './terminal-pacing.js';

const ack={name:'unknown',seq:'\x1b[0n'};
test('no reply keeps the compact fallback with one outstanding request',()=>{
  let probes=0,bytes=0;
  const p=terminalPacing(()=>probes++);
  for(let t=0;t<120000;t+=33){
    if(!p.allow(t,false))continue;
    p.frame(t,5000);
    bytes+=5000;
  }
  assert.equal(probes,1);
  assert(p.compact);
  assert(bytes<=120*48000+5000 && bytes>120*35000);
});
test('fast replies raise only the responding viewer, delayed replies back off',()=>{
  const fast=terminalPacing(()=>{}), other=terminalPacing(()=>{});
  for(let i=0;i<10;i++){
    const t=500*i;
    fast.frame(t,2000);
    assert.equal(fast.reply({name:'char',ch:'w'},t+2),false);
    fast.reply(ack,t+30);
  }
  assert(!fast.compact);
  assert(other.compact);
  const prior=fast.budget;
  fast.frame(5000,7000);
  assert(!fast.allow(5350,false));
  fast.reply(ack,5440);
  assert(fast.budget<prior && fast.compact);
  assert(fast.allow(5500,false));
});
test('a missing reply after successful probes recovers without queueing requests',()=>{
  let probes=0;
  const p=terminalPacing(()=>probes++);
  p.frame(0,3000);p.reply(ack,40);
  p.frame(500,3000);
  assert(!p.allow(900,false));
  assert(p.allow(2050,false));
  p.frame(2050,3000);
  assert.equal(probes,2);
  assert(p.compact && p.budget<=48000);
});
test('writer pressure backs off once per stall and no idle credit accumulates',()=>{
  const p=terminalPacing(()=>{});
  assert(!p.allow(0,true));
  const after=p.budget;
  assert(!p.allow(100,true));
  assert.equal(p.budget,after);
  assert(p.allow(50000,false));
  p.frame(50000,6000);
  assert(!p.allow(50040,false));
  assert(p.allow(50400,false));
});

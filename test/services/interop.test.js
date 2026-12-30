import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createHub} from '@lowtolerance/taf/interop';

test('one presence read rechecks only the reader, expiry invalidates every observer',async()=>{
  let time=0, checks=0;
  const hub=createHub({now:()=>time,leaseMs:5,canSee:()=>{checks++;return true;}});
  const clients=Array.from({length:64},(_,i)=>hub.open({user:'u'+i,app:'test',grants:['watch']}));
  const source=hub.open({user:'subject',app:'test',grants:['presence']});
  source.enter();
  let signals=0;
  clients[1].watch(()=>signals++);
  checks=0;
  assert.equal(clients[0].snapshot().length,1);
  assert.equal(checks,1);
  time=5;
  assert.equal(clients[0].snapshot().length,0);
  await turn();
  assert.equal(signals,1);
});

test('slow async consumers have a bounded backlog independent of healthy peers',async()=>{
  const hub=createHub({canSee:()=>true});
  const topic='app.text.v1', user='one', app='app';
  const sender=hub.open({user,app,publish:[topic]});
  const reader=()=>hub.open({user,app,subscribe:[topic]});
  const gate=Promise.withResolvers();
  let slow=0, fast=0;
  reader().subscribe(topic,()=>{slow++; return gate.promise;});
  reader().subscribe(topic,()=>{fast++;});
  for(let batch=0;batch<3;batch++){
    for(let i=0;i<64;i++) sender.publish(topic,'update');
    await turn();
  }
  assert.deepEqual([slow,fast,hub.stats().queued,hub.stats().dropped],[64,192,64,128]);
  gate.resolve();
  await turn();
  assert.equal(hub.stats().queued,0);
});

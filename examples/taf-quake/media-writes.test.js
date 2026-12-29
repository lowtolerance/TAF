import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {serve} from './web.js';
import {streamParser,maxOutput} from './media-writes.js';

test('output preserves every boundary across split and joined fetch chunks',()=>{
  const received=[],parse=streamParser(value=>received.push(value));
  const data=Buffer.from([2,0,0,0,1,3,2,0,0,128,123,125]);
  for(const byte of data)parse(Uint8Array.of(byte));
  parse(data);
  assert.deepEqual(received,[Uint8Array.of(1,3).buffer,'{}',Uint8Array.of(1,3).buffer,'{}']);
});
test('output rejects oversized or empty messages before allocating',()=>{
  for(const n of [0,maxOutput+1,0x80000000]){
    const b=Buffer.alloc(4);
    b.writeUInt32LE(n);
    assert.throws(()=>streamParser(()=>{})(b),RangeError);
  }
});
test('output requires the right origin and one live single-use ticket',{timeout:6000},async t=>{
  const host=await serve({async run(session,caller){
    caller.lobby();
    await once(session.signal,'abort');
  },async close(){}},{stream:true});
  const socket=new WebSocket(host.url.replace('http','ws')+'/ws','tafquake-'+'1'.repeat(32),{origin:host.url});
  t.after(async()=>{socket.terminate();await host.close();});
  await once(socket,'open');
  socket.send(JSON.stringify({t:'output'}));
  const {offer}=JSON.parse((await once(socket,'message'))[0]);
  assert.ok(offer);
  const post=(origin,ticket)=>fetch(host.url+'/output',{method:'POST',headers:{origin,'x-taf-stream':ticket}});
  assert.equal((await post('https://example.invalid',offer)).status,404);
  assert.equal((await post(host.url,'invalid')).status,404);
  const response=await post(host.url,offer);
  assert.equal(response.status,200);
  assert.equal((await post(host.url,offer)).status,404);
  socket.send(JSON.stringify({t:'hello',stream:true}));
  const reader=response.body.getReader(),messages=[],parse=streamParser(data=>messages.push(data));
  while(!messages.length)parse((await reader.read()).value);
  assert.equal(JSON.parse(messages[0]).message,'Connected');
  socket.close();
  assert.equal((await reader.read()).done,true);
});

test('a client unable to open the stream can use the original socket',{timeout:6000},async t=>{
  const host=await serve({async run(session,caller){
    caller.lobby();
    await once(session.signal,'abort');
  },async close(){}},{stream:true});
  const socket=new WebSocket(host.url.replace('http','ws')+'/ws','tafquake-'+'2'.repeat(32),{origin:host.url});
  t.after(async()=>{socket.terminate();await host.close();});
  await once(socket,'open');
  socket.send(JSON.stringify({t:'output'}));
  const {offer}=JSON.parse((await once(socket,'message'))[0]);
  socket.send(JSON.stringify({t:'hello',stream:false}));
  assert.equal(JSON.parse((await once(socket,'message'))[0]).message,'Connected');
  const late=await fetch(host.url+'/output',{method:'POST',headers:{origin:host.url,'x-taf-stream':offer}});
  assert.equal(late.status,404);
});

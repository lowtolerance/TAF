import test from 'node:test';
import assert from 'node:assert/strict';
import {mediaWrites} from './media-writes.js';
import {WebSocket,WebSocketServer} from 'ws';
import {once} from 'node:events';

test('a fragmented frame remains one exact binary message with stereo on either side',async t=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0});
  await once(server,'listening');
  const connected=once(server,'connection');
  const client=new WebSocket('ws://127.0.0.1:'+server.address().port);
  t.after(()=>{client.terminate();server.close();});
  const [socket]=await connected;
  const output=mediaWrites(socket,true);
  const packets=[Buffer.of(3,1,2),Buffer.alloc(16384,19),Buffer.alloc(33000,42),Buffer.of(1)];
  const received=[];
  const done=Promise.withResolvers();
  client.on('message',data=>{
    received.push(data);
    if(received.length===packets.length)done.resolve();
  });
  output.audio(packets[0]);
  for(const p of packets.slice(1))output.video(p);
  await done.promise;
  assert.deepEqual(received,packets);
});
test('other hosts keep the original write',()=>{
  const data=Buffer.alloc(32768),sent=[];
  mediaWrites({send:b=>sent.push(b)},false).video(data);
  assert.deepEqual(sent,[data]);
});

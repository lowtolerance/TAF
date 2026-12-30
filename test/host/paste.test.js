import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import net from 'node:net';
import http from 'node:http';
import { once } from 'node:events';
import ssh from 'ssh2';
import WebSocket, { WebSocketServer } from 'ws';
import { TerminalSession } from '@lowtolerance/taf/session';
import { sshTransport } from '@lowtolerance/taf/transport/ssh';
import { telnetTransport } from '@lowtolerance/taf/transport/telnet';
import { attachWebTransport } from '@lowtolerance/taf/transport/web';

for (const kind of ['ssh','telnet','web']) {
  test(kind + ' clipboard and flood', {timeout:10000}, async t => {
    const host = '127.0.0.1';
    const server = kind === 'web' ? http.createServer() : net.createServer();
    const ready = Promise.withResolvers();
    const open = link => ready.resolve(new TerminalSession(link,{diagnostics:true}));
    const sockets = new Set();
    server.on('connection', s => sockets.add(s));
    t.after(() => {
      for (const s of sockets) s.destroy();
      server.close();
    });
    if (kind === 'web') attachWebTransport({server,WebSocketServer},open);
    if (kind === 'telnet') server.on('connection', s =>
      telnetTransport(s,{allowPlaintext:true,negotiateMs:30},open));
    if (kind === 'ssh') {
      const key = ssh.utils.generateKeyPairSync('ed25519').private;
      server.on('connection', s => sshTransport(s,{
        Server:ssh.Server,hostKeys:[key],authenticate:()=>({allow:true,principal:{}})
      },open));
    }
    server.listen(0,host);
    await once(server,'listening');
    const {port} = server.address();
    let send;
    if (kind === 'web') {
      const ws = new WebSocket('ws://' + host + ':' + port + '/ws');
      t.after(()=>ws.terminate());
      await once(ws,'open');
      ws.send(JSON.stringify({t:'hello',cols:80,rows:25}));
      send = d => ws.send(JSON.stringify({t:'d',d}));
    } else if (kind === 'ssh') {
      const client = new ssh.Client();
      t.after(()=>client.destroy());
      client.connect({host,port,username:'test',password:'fixture'});
      await once(client,'ready');
      const channel = await new Promise((ok,no)=>client.shell((err,ch)=>err?no(err):ok(ch)));
      channel.resume();
      send = d => channel.write(d);
    } else {
      const socket = net.connect(port,host);
      socket.resume();
      t.after(()=>socket.destroy());
      send = d => socket.write(d);
    }
    const session = await ready.promise;
    t.after(()=>session.close());
    for (const text of ['https://example.org/a?x=1&y=2','Ab12'.repeat(3072),'z']) {
      send(text);
      for (const ch of text) assert.equal((await session.key(2000))?.ch,ch);
      t.diagnostic('received ' + text.length);
    }
    assert.ok(session.diagnostics.queueHighWater <= 1024);
    const closed = once(session.signal,'abort');
    send('f'.repeat(32768));
    await closed;
    assert.equal(session.diagnostics.overflows,1);
  });
}

test('fragmented typeahead is bounded even with a stalled reader', async t => {
  const wire = new MemoryTransport();
  const session = new TerminalSession(wire,{diagnostics:true});
  t.after(()=>session.close());
  for (let i=0; i<4096; i++) wire.emit('data',Buffer.from('x'));
  for (let i=0; i<4096; i++) assert.equal((await session.key(100))?.ch,'x');
  for (let i=0; i<32 && !session.closed; i++) wire.emit('data',Buffer.alloc(1024,97));
  assert.equal(session.closed,true);
  assert.equal(session.diagnostics.overflows,1);
});

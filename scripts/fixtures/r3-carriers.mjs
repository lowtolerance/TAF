// One short-lived loopback listener per benchmark viewer. The caller owns
// session setup and terminal emulation. Only transport framing lives here.
import http from 'node:http';
import net from 'node:net';
import {once} from 'node:events';
import ssh from 'ssh2';
import WebSocket, {WebSocketServer} from 'ws';
import {sshTransport} from '@lowtolerance/taf/transport/ssh';
import {telnetTransport, TelnetParser, escapeIAC} from '@lowtolerance/taf/transport/telnet';
import {attachWebTransport} from '@lowtolerance/taf/transport/web';

const host = '127.0.0.1', term = 'xterm-256color', cols = 80, rows = 25;
let hostKey;
function ephemeralKey() {
  // Validate the fixture before opening a listener, as in check-clients.
  for (let i=0; i<8; i++) {
    const pair = ssh.utils.generateKeyPairSync('ed25519');
    const key = ssh.utils.parseKey(pair.private);
    if (!(key instanceof Error)) return {private:pair.private, public:key.getPublicSSH()};
  }
  throw Error('Could not prepare a temporary SSH host key');
}

function telnetClient(socket, receive) {
  const hello = Promise.withResolvers();
  const parser = new TelnetParser({
    data:receive,
    option(cmd,opt) {
      if (cmd===253 && opt===31) // DO NAWS
        socket.write(Buffer.from([255,251,31, 255,250,31,0,cols,0,rows,255,240]));
      if (cmd===253 && opt===24) socket.write(Buffer.from([255,251,24])); // WILL TTYPE
    },
    subneg(bytes) {
      if (bytes[0]!==24 || bytes[1]!==1) return;
      socket.write(Buffer.from([255,250,24,0,...Buffer.from(term),255,240]));
      hello.resolve(text=>socket.write(escapeIAC(Buffer.from(text))));
    },
  });
  socket.on('data',chunk=>parser.feed(chunk));
  return hello.promise;
}

export async function connectCaller(kind,onConnect,onBytes) {
  if (!['ssh','telnet','web'].includes(kind)) throw RangeError('Unknown transport');
  if (kind==='ssh') hostKey ??= ephemeralKey();
  const server = kind==='web' ? http.createServer() : net.createServer();
  server.maxConnections = 1;
  const failure = Promise.withResolvers();
  let socket, client, wss, closed = false, early = [];
  function close() {
    if (closed) return;
    closed = true;
    if (kind==='web') client?.terminate();
    else client?.destroy();
    socket?.destroy();
    wss?.close();
    server.close();
  }
  function fail(error) {
    if (closed) return;
    failure.reject(error);
    close();
  }
  function receive(chunk) {
    if (closed) return;
    if (early) early.push(chunk);
    else onBytes(chunk);
  }
  async function start() {
    server.on('error',fail);
    server.on('connection',peer=>{
      socket = peer;
      peer.on('error',fail);
      if (kind==='telnet') telnetTransport(peer,{allowPlaintext:true},onConnect);
      if (kind==='ssh') sshTransport(peer,{
        Server:ssh.Server,hostKeys:[hostKey.private],authenticate:({username,password})=>
          username==='fixture' && password==='fixture',
      },onConnect);
    });
    if (kind==='web') wss = attachWebTransport({server,WebSocketServer},onConnect);
    server.listen(0,host);
    await once(server,'listening');
    const {port} = server.address();
    client = kind==='web' ? new WebSocket('ws://'+host+':'+port+'/ws')
      : kind==='ssh' ? new ssh.Client() : net.connect(port,host);
    client.on('error',fail);
    client.once('close',()=>fail(Error(kind+' connection closed')));
    if (kind==='web') {
      client.on('message',(buf,binary)=>{ if (binary) receive(buf); });
      await once(client,'open');
      client.send(JSON.stringify({t:'hello',cols,rows}));
      return text=>client.send(JSON.stringify({t:'d',d:text.toString()}));
    }
    if (kind==='telnet') return telnetClient(client.setNoDelay(true),receive);
    client.connect({host,port,username:'fixture',password:'fixture',
      hostVerifier:key=>hostKey.public.equals(key)});
    await once(client,'ready');
    client.setNoDelay(true);
    const channel = await new Promise((resolve,reject)=>{
      client.shell({term,cols,rows},(err,ch)=>err ? reject(err) : resolve(ch));
    });
    channel.on('error',fail);
    channel.on('data',receive);
    return text=>channel.write(text);
  }

  const timer = setTimeout(()=>fail(Error(kind+' connection timed out')),8000);
  try {
    const send = await Promise.race([failure.promise,start()]);
    // A synchronous host query can arrive before the caller has a send handle.
    setImmediate(()=>{
      const chunks = early;
      early = undefined;
      for (const chunk of chunks) receive(chunk);
    });
    return {send,close};
  } catch (error) {
    close();
    throw error;
  } finally { clearTimeout(timer); }
}

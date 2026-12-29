// The host supplies ws and an HTTP(S) server. Host policy controls upgrades.
import { effectClients, effectMessages } from '../session/presentation.js';
import { makeCaps } from '../term/caps.js';
import { connection, deadline, MAX_INPUT, MAX_OUTPUT } from './contract.js';

const HIGH_WATER = 256 * 1024;

export function attachWebTransport({
  WebSocketServer, server, path = '/ws', verifyClient, resolvePeer, allowEvents = false, allowEffects = false,
  helloMs = 2000, pingMs = 30000,
}, onConnect) {
  deadline(helloMs);
  deadline(pingMs,120000);
  const wss = new WebSocketServer({server,path,verifyClient,maxPayload:MAX_INPUT,closeTimeout:2000,perMessageDeflate:false});
  wss.on('connection', (ws,req) => {
    let remote = req.socket.remoteAddress;
    // Forwarded headers have no authority unless the host trusts this proxy.
    if (resolvePeer) {
      try { remote = resolvePeer(req) ?? remote; }
      catch { ws.terminate(); return; }
    }
    let ready = false, waiting = false, pending = 0;
    const link = connection({
      kind:'web', remote, rows:25, onConnect,
      queuedBytes: () => Math.max(pending, ws.bufferedAmount),
      write(bytes) {
        if (ws.readyState !== ws.OPEN || Math.max(pending,ws.bufferedAmount) + bytes.length > MAX_OUTPUT) {
          throw new Error('WebSocket blocked or closed');
        }
        pending += bytes.length;
        ws.send(bytes,{binary:!effectMessages.has(bytes)},error => {
          pending -= bytes.length;
          if (error) return link.close();
          if (pending < HIGH_WATER) link.drain();
        });
        return pending < HIGH_WATER && ws.bufferedAmount < HIGH_WATER;
      },
      end() {
        clearTimeout(hello);
        clearInterval(ping);
        if (ws.readyState === ws.OPEN) ws.close();
      },
    });
    link.transport.binary = false; // Input arrives as JSON text only.
    function start() {
      clearTimeout(hello);
      ready = true;
      link.start(makeCaps('web'));
    }
    const hello = setTimeout(start,helloMs);
    const ping = setInterval(() => {
      if (ws.readyState !== ws.OPEN) return link.close();
      if (waiting) {
        ws.terminate();
        link.close();
      } else {
        waiting = true;
        ws.ping();
      }
    },pingMs);
    link.listen(ws,'pong',() => { waiting = false; });
    link.listen(ws,'close',link.close);
    link.listen(ws,'error',link.close);
    link.listen(ws,'message',(raw,binary) => {
      if (binary || raw.length > MAX_INPUT) return;
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg?.t === 'hello' && !ready) {
        link.resize(msg.cols,msg.rows,20,10);
        if (allowEffects===true && msg.effects===1 && msg.reducedMotion!==true)
          effectClients.add(link.transport);
        if (msg.reducedMotion===true) link.transport.reducedMotion=true;
        start();
      } else if (msg?.t === 'd' && typeof msg.d === 'string') {
        link.data(msg.d);
      } else if (msg?.t === 'r' && ready) {
        link.resize(msg.cols,msg.rows,20,10);
      } else if (msg?.t === 'x' && ready && allowEvents === true && msg.d &&
                 typeof msg.d === 'object' && !Array.isArray(msg.d)) {
        link.transport.emit('event',msg.d);
      }
    });
  });
  return wss;
}

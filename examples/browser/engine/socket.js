// A small WebSocket client over the browser's own guarded connections, so a page's
// socket is held to the same address rules as its requests.
import {createHash,randomBytes} from 'node:crypto';

const MAX = 4*1024*1024;

/** Speak the protocol on an upgraded connection. */
export function frames(socket,head,{onMessage,onClose}) {
  let buffer = head?.length ? Buffer.from(head) : Buffer.alloc(0), parts = [], kind = 0, size = 0, done = false, closing;
  function send(op,data) {
    if (done || !socket.writable) return;
    const n = data.length, mask = randomBytes(4), h = Buffer.alloc(n < 126 ? 6 : n < 65536 ? 8 : 14);
    h[0] = 128|op;
    if (n < 126) h[1] = 128|n; else if (n < 65536) { h[1] = 254; h.writeUInt16BE(n,2); } else { h[1] = 255; h.writeBigUInt64BE(BigInt(n),2); }
    h.set(mask,h.length-4);
    const body = Buffer.from(data);
    for (let i = 0; i < n; i++) body[i] ^= mask[i&3];
    socket.write(Buffer.concat([h,body]));
  }
  function finish(code,reason,clean) {
    if (done) return;
    done = true;
    clearTimeout(closing);
    socket.destroy();
    onClose({code,reason,clean});
  }
  const fail = code=>{ const b = Buffer.alloc(2); b.writeUInt16BE(code); send(8,b); finish(code === 1009 ? 1009 : 1006,'',false); };
  function read() {
    while (!done && buffer.length >= 2) {
      const fin = buffer[0]&128, op = buffer[0]&15;
      let n = buffer[1]&127, at = 2;
      if (buffer[0]&112 || buffer[1]&128) return fail(1002);
      if (n === 126) { if (buffer.length < 4) return; n = buffer.readUInt16BE(2); at = 4; }
      else if (n === 127) { if (buffer.length < 10) return; const big = buffer.readBigUInt64BE(2); if (big > BigInt(MAX)) return fail(1009); n = Number(big); at = 10; }
      if (op > 7 && (n > 125 || !fin)) return fail(1002);
      if (n+size > MAX) return fail(1009);
      if (buffer.length < at+n) return;
      const data = Buffer.from(buffer.subarray(at,at+n));
      buffer = buffer.subarray(at+n);
      if (op === 8) { const code = data.length >= 2 ? data.readUInt16BE(0) : 1005; send(8,data.subarray(0,2)); return finish(code,data.toString('utf8',2),true); }
      if (op === 9) { send(10,data); continue; }
      if (op === 10) continue;
      if (op === 0 ? !kind : kind) return fail(1002);
      if (op) { if (op > 2) return fail(1002); kind = op; }
      parts.push(data);
      size += n;
      if (!fin) continue;
      const whole = Buffer.concat(parts), text = kind === 1;
      parts = []; size = 0; kind = 0;
      if (!text) onMessage(whole);
      else { let s; try { s = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(whole); } catch { return fail(1007); } onMessage(s); }
    }
  }
  socket.on('data',d=>{ buffer = buffer.length ? Buffer.concat([buffer,d]) : d; read(); });
  socket.on('error',()=>finish(1006,'',false));
  socket.on('close',()=>finish(1006,'',false));
  socket.on('end',()=>finish(1006,'',false));
  // The first message can arrive in the same packet as the handshake.
  setImmediate(read);
  return {
    send(data) { if (typeof data === 'string') send(1,Buffer.from(data)); else send(2,data); },
    close(code = 1000,reason = '') { if (done) return; const b = Buffer.alloc(2+Buffer.byteLength(reason)); b.writeUInt16BE(code); b.write(reason,2); send(8,b); closing ??= setTimeout(()=>finish(1006,'',false),3000); closing.unref?.(); },
    pause() { socket.pause(); }, resume() { socket.resume(); },
    destroy() { finish(1001,'',false); },
  };
}
export const handshake = ()=>{ const key = randomBytes(16).toString('base64'); return {key,answer:createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}; };

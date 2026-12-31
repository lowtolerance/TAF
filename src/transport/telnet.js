// Byte-oriented Telnet. The parser can also be used by outbound doors.
import { capsForTerm } from '../term/caps.js';
import { connection, deadline, finishSocket, MAX_INPUT } from './contract.js';

const IAC = 255, DONT = 254, DO = 253, WONT = 252, WILL = 251, SB = 250, SE = 240;
const BINARY = 0, ECHO = 1, SGA = 3, TTYPE = 24, NAWS = 31;
const TTYPE_IS = 0, TTYPE_SEND = 1;

export class TelnetParser {
  constructor(handlers) {
    this.h = handlers;
    this.state = 'data';
    this.sb = [];
  }

  feed(buf) {
    // Large text and base64 image chunks normally contain no Telnet commands.
    // Keep the original detached-buffer contract without staging a JS array.
    if (this.state==='data' && buf instanceof Uint8Array && buf.length && !buf.includes(IAC)) {
      this.h.data(Buffer.from(buf));
      return;
    }
    let data = [];
    const flush = () => {
      if (data.length) this.h.data(Buffer.from(data));
      data = [];
    };
    for (const b of buf) {
      switch (this.state) {
        case 'data':
          if (b === IAC) this.state = 'iac';
          else data.push(b);
          break;
        case 'iac':
          if (b === IAC) { data.push(IAC); this.state = 'data'; }
          else if (b === SB) { this.sb = []; this.state = 'sb'; }
          else if (b >= WILL && b <= DONT) { this.cmd = b; this.state = 'opt'; }
          else this.state = 'data';
          break;
        case 'opt':
          flush();
          this.h.option(this.cmd,b);
          this.state = 'data';
          break;
        case 'sb':
          if (b === IAC) this.state = 'sb-iac';
          else this.append(b);
          break;
        case 'sb-iac':
          if (b === SE) {
            flush();
            if (this.sb) this.h.subneg(this.sb);
            this.state = 'data';
          } else {
            if (b === IAC) this.append(b);
            else this.sb = null;
            this.state = 'sb';
          }
          break;
      }
    }
    flush();
  }

  // Ignore a malformed or oversized option through IAC SE. Never treat its
  // truncated prefix as a valid size or the tail as keystrokes.
  append(b) {
    if (this.sb?.length === 512) this.sb = null;
    this.sb?.push(b);
  }
}

export function escapeIAC(buf) {
  if (!buf.includes(IAC)) return buf;
  let extra = 0;
  for (const b of buf) if (b === IAC) extra++;
  const out = Buffer.allocUnsafe(buf.length + extra);
  let index = 0;
  for (const b of buf) {
    out[index++] = b;
    if (b === IAC) out[index++] = IAC;
  }
  return out;
}

// Call from the host's net or tls connection handler. Plain TCP is opt-in.
export function telnetTransport(socket, {allowPlaintext = false, negotiateMs = 1200}, onConnect) {
  if (!socket.encrypted && allowPlaintext !== true) {
    socket.destroy();
    return;
  }
  deadline(negotiateMs);
  socket.setNoDelay(true);
  socket.setKeepAlive(true,60000);
  const link = connection({
    kind:'telnet', remote:socket.remoteAddress?.replace(/^::ffff:/,''), onConnect,
    queuedBytes: () => socket.writableLength,
    write(bytes) {
      if (!socket.writable) throw new Error('Telnet stream closed');
      return socket.write(escapeIAC(bytes));
    },
    end() {
      clearTimeout(timer);
      finishSocket(socket);
    },
  });
  let gotNaws = false, gotType = false, asked = false, started = false, term = '';
  function start() {
    if (started || link.transport.closed) return;
    started = true;
    clearTimeout(timer);
    link.start(capsForTerm(term));
  }
  const timer = setTimeout(start,negotiateMs);
  const parser = new TelnetParser({
    data:link.data,
    option(cmd,opt) {
      if (link.transport.closed) return;
      if (cmd === WILL && opt === TTYPE && !asked) {
        socket.write(Buffer.from([IAC,SB,TTYPE,TTYPE_SEND,IAC,SE]));
        asked = true;
      }
      if (cmd === WONT && opt === TTYPE) gotType = true;
      if (cmd === WONT && opt === NAWS) gotNaws = true;
      if (gotNaws && gotType) start();
    },
    subneg(sb) {
      if (sb[0] === NAWS && sb.length === 5) {
        const cols = sb[1]*256 + sb[2], rows = sb[3]*256 + sb[4];
        if (cols && rows) link.resize(cols,rows);
        gotNaws = true;
      } else if (sb[0] === TTYPE && sb[1] === TTYPE_IS && !started) {
        const value = Buffer.from(sb.slice(2)).toString('latin1');
        if (/^[ -~]{1,128}$/.test(value)) term = value;
        gotType = true;
      }
      if (gotNaws && gotType) start();
    },
  });
  link.listen(socket,'data',d => d.length > MAX_INPUT ? link.close() : parser.feed(d));
  link.listen(socket,'drain',link.drain);
  link.listen(socket,'close',link.close);
  link.listen(socket,'end',link.close);
  link.listen(socket,'error',link.close);
  socket.write(Buffer.from([IAC,WILL,ECHO, IAC,WILL,SGA, IAC,DO,SGA,
    IAC,WILL,BINARY, IAC,DO,BINARY, IAC,DO,NAWS, IAC,DO,TTYPE]));
}

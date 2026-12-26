// The far end of a connection, reduced to what a server can observe: bytes, time and backpressure.
import {EventEmitter} from 'node:events';

// Let a write queue this much before asking the app to wait, like a small socket buffer.
const WINDOW_MS = 50;

export class CountingTerminal extends EventEmitter {
  kind = 'memory';
  cells = false;
  closed = false;
  bytes = 0;
  writes = 0;
  blocked = 0;
  #rate; #free = 0; #timers = new Set(); #draining = false;

  constructor({cols,rows,caps,bytesPerSecond}) {
    super();
    Object.assign(this,{cols,rows,caps});
    this.#rate = bytesPerSecond;
  }
  #later(ms,fn) {
    const timer = setTimeout(() => { this.#timers.delete(timer); if (!this.closed) fn(); },ms);
    this.#timers.add(timer);
  }
  send(input) { if (!this.closed) this.emit('data',typeof input === 'string' ? Buffer.from(input,'latin1') : input); }

  write(output) {
    if (this.closed) throw Error('Transport is not writable');
    const now = performance.now();
    this.bytes += output.length;
    this.writes++;
    // When the last byte would leave a line this fast. An unlimited line delivers at once.
    this.#free = this.#rate ? Math.max(now,this.#free)+output.length*1000/this.#rate : now;
    const wait = this.#free-now;
    this.onWrite?.(output,this.#free);
    // Terminals answer "are you there". Doom paces itself with it, so answer when the bytes have arrived.
    if (output.includes('\x1b[5n')) this.#later(wait,() => this.send('\x1b[0n'));
    if (wait <= WINDOW_MS) return true;
    this.blocked++;
    if (!this.#draining) {
      this.#draining = true;
      this.#later(wait-WINDOW_MS/2,() => { this.#draining = false; this.emit('drain'); });
    }
    return false;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear();
    this.emit('close');
  }
}

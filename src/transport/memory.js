import { EventEmitter } from 'node:events';
import { makeCaps } from '../term/caps.js';

// The host drives one end with send/resize/take, the session writes the other.
// A false write means accepted, but no further writes until drain.
export class MemoryTransport extends EventEmitter {
  kind = 'memory';
  closed = false;
  #out = [];
  #limit;

  constructor({cols = 80, rows = 25, caps = makeCaps('web'), cells = false, capacity = 16, secure = false} = {}) {
    super();
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('Invalid capacity');
    this.#limit = capacity;
    Object.assign(this, {cols,rows,caps,cells,secure:secure === true});
  }

  send(input) {
    if (!this.closed) this.emit(!this.cells ? 'data' : input?.kind === 'pointer' ? 'pointer' : 'key', input);
  }
  resize(cols,rows) {
    if (this.closed) return;
    this.cols = cols;
    this.rows = rows;
    this.emit('resize', {cols,rows});
  }
  write(output) {
    if (this.closed || this.#out.length === this.#limit) throw new Error('Transport is not writable');
    this.#out.push(output);
    return this.#out.length < this.#limit;
  }
  take() {
    const out = this.#out;
    this.#out = [];
    if (!this.closed && out.length === this.#limit) this.emit('drain');
    return out;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
}

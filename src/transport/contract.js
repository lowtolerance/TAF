// Shared lifecycle for host-supplied network connections. Never open a port here.
import { EventEmitter } from 'node:events';

export const MAX_INPUT = 64 * 1024;
export const MAX_OUTPUT = 2 * 1024 * 1024;
const MAX_EARLY = 4096;

function dimension(value, min, max, fallback) {
  return Number.isSafeInteger(value) && value > 0 ? Math.max(min, Math.min(value,max)) : fallback;
}

export function deadline(ms, max = 2000) {
  if (!Number.isInteger(ms) || ms < 1 || ms > max) throw new RangeError('Invalid negotiation timeout');
  return ms;
}

// The adapter accepts a write before returning false. A producer that ignores
// backpressure must never silently advance the front buffer on a missing frame.
// secure: did the host see encryption between this process and the caller?
export function connection({kind, remote, secure, rows = 24, write, end, onConnect}) {
  const cleanups = [];
  const early = [];
  let bytes = 0, started = false, blocked = false;
  const transport = Object.assign(new EventEmitter(), {
    kind, remote, secure:secure === true, cols:80, rows, closed:false, close,
    write(buf) {
      if (transport.closed || blocked) throw new Error('Transport is not writable');
      if (!(buf instanceof Uint8Array) || buf.length > MAX_OUTPUT) throw new RangeError('Invalid output');
      blocked = write(buf) === false;
      return !blocked;
    },
  });

  function listen(target, event, fn) {
    target.on(event,fn);
    cleanups.push(() => target.off(event,fn));
  }
  function drain() {
    if (blocked && !transport.closed) {
      blocked = false;
      transport.emit('drain');
    }
  }
  function close() {
    if (transport.closed) return;
    transport.closed = true;
    early.length = 0;
    for (const remove of cleanups) remove();
    try { end(); }
    finally { transport.emit('close'); }
  }
  function start(caps, principal) {
    if (started || transport.closed) return;
    started = true;
    transport.caps = caps;
    // The host installs its session synchronously, before the first input.
    // A principal, if supplied, goes to the host and never onto the transport.
    try {
      Promise.resolve(onConnect(transport,principal)).catch(close);
      for (const chunk of early) data(chunk);
    } catch {
      close();
    } finally {
      early.length = 0;
    }
  }
  function resize(cols, rows, minCols = 1, minRows = 1) {
    if (transport.closed) return;
    cols = dimension(cols,minCols,300,transport.cols);
    rows = dimension(rows,minRows,120,transport.rows);
    if (cols === transport.cols && rows === transport.rows) return;
    Object.assign(transport,{cols,rows});
    if (started) transport.emit('resize',{cols,rows});
  }
  function data(chunk) {
    if (transport.closed || !chunk.length) return;
    const size = Buffer.byteLength(chunk);
    if (size > MAX_INPUT) return close();
    if (started) return transport.emit('data',chunk);
    bytes += size;
    if (bytes > MAX_EARLY) return close();
    early.push(chunk);
  }
  return {transport, listen, drain, start, resize, data, close};
}

// A final write can fail after application callbacks have detached. Limit
// graceful shutdown even if the peer keeps talking without reading output.
export function finishSocket(socket) {
  if (socket.destroyed) return;
  const destroy = () => socket.destroy();
  const timer = setTimeout(destroy,2000);
  socket.on('error',destroy);
  socket.once('close',() => {
    clearTimeout(timer);
    socket.off('error',destroy);
  });
  socket.end();
}

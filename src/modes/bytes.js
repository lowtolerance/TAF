import { StringDecoder } from 'node:string_decoder';
import { encodeCP437, decodeCP437 } from '../term/cp437.js';

// Classic doors expect CP437, a bare CR for Enter, and normally BS for DEL.
// Keep both the text decoder and the CR state across transport chunks.
function rawInput(encoding,backspace) {
  const decoder = new StringDecoder('utf8');
  let afterCR = false, high = '';
  return chunk => {
    let bytes;
    if (encoding === 'cp437' && typeof chunk !== 'string') {
      bytes = Buffer.from(chunk);
    } else {
      let text = high + (typeof chunk === 'string' ? chunk : decoder.write(chunk));
      high = '';
      if (/[\uD800-\uDBFF]$/.test(text)) {
        high = text.slice(-1);
        text = text.slice(0,-1);
      }
      bytes = encodeCP437(text);
    }
    let n = 0;
    for (const b of bytes) {
      const skip = afterCR && (b === 0 || b === 10);
      afterCR = b === 13;
      if (!skip) bytes[n++] = b === 127 && backspace === 'bs' ? 8 : b;
    }
    return bytes.subarray(0,n);
  };
}

// One short-lived owner. The session supplies the same write and five-second
// stalled-output deadline as normal rendering. No implicit terminal observer.
export function byteMode({raw, encoding, backspace = 'bs', observe, signal, send, blocked, close}) {
  if (!['bs','del'].includes(backspace)) throw new RangeError('Invalid Backspace mode');
  if (observe !== undefined && typeof observe !== 'function') throw new TypeError('Invalid observer');
  const convert = raw ? rawInput(encoding,backspace) : chunk => Buffer.from(chunk,'latin1');
  const listeners = new Set();
  const queue = [];
  const scope = new AbortController();
  let queued = 0, waiting, done;

  function input(chunk) {
    if (scope.signal.aborted) return;
    try {
      const bytes = convert(chunk);
      if (bytes.length) for (const fn of listeners) {
        const result = fn(bytes);
        if (result?.then) Promise.resolve(result).catch(error => {
          if (!scope.signal.aborted) close(error);
        });
      }
    } catch (error) {
      // An asynchronous input handler can fail outside the job's call stack.
      close(error);
    }
  }

  function resume() {
    while (!blocked() && queue.length && !signal.aborted) {
      const bytes = queue.shift();
      queued -= bytes.length;
      send(bytes);
    }
    if (!blocked() && !signal.aborted) {
      waiting?.resolve();
      waiting = undefined;
    }
  }

  function drain() {
    signal.throwIfAborted();
    if (!blocked()) return Promise.resolve();
    waiting ??= Promise.withResolvers();
    return waiting.promise;
  }

  function stop() {
    listeners.clear();
    scope.abort(signal.reason);
    queue.length = 0;
    waiting?.reject(signal.reason);
    done?.reject(signal.reason);
  }

  function write(bytes) {
    if (blocked()) {
      // Allow a bounded burst of protocol headers between awaited drains.
      if (queue.length >= 256 || queued + bytes.length > 256*1024) {
        close(new Error('Transfer backlog exceeded'));
        signal.throwIfAborted();
      }
      queue.push(bytes);
      queued += bytes.length;
    } else {
      send(bytes);
      signal.throwIfAborted();
    }
    return !blocked();
  }

  const io = Object.freeze({
    signal:scope.signal,
    onData(fn) {
      scope.signal.throwIfAborted();
      if (typeof fn !== 'function') throw new TypeError('Invalid input handler');
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    write(buf) {
      scope.signal.throwIfAborted();
      if (!(buf instanceof Uint8Array) || buf.length > 256*1024) throw new RangeError('Invalid transfer chunk');
      if (!buf.length) return !blocked();
      let bytes = Buffer.from(buf);
      if (raw && (observe || encoding === 'utf8')) {
        const text = decodeCP437(bytes);
        observe?.(text);
        scope.signal.throwIfAborted();
        if (encoding === 'utf8') bytes = Buffer.from(text);
      }
      return write(bytes);
    },
    async drain() {
      scope.signal.throwIfAborted();
      await drain();
    },
  });

  // Event-driven doors need a synchronous input hand-off. Both APIs share
  // the same activation, cancellation, final drain and screen reset.
  function open() {
    signal.addEventListener('abort',stop,{once:true});
    if (raw) write(Buffer.from('\x1b[0m\x1b[2J\x1b[H\x1b[?25h'));
    signal.throwIfAborted();
    return io;
  }

  function reset() {
    signal.removeEventListener('abort',stop);
    signal.throwIfAborted();
    send(Buffer.from(raw ? '\x1b[0m\x1b[?25l\x1b[2J\x1b[H' : '\x1b[0m\x1b[2J\x1b[H'));
    signal.throwIfAborted();
  }

  function finish() {
    listeners.clear();
    scope.abort();
    signal.throwIfAborted();
    if (blocked()) return drain().then(reset);
    reset();
  }

  async function run(job) {
    done = Promise.withResolvers();
    try {
      try {
        Promise.resolve(job(open())).then(done.resolve,done.reject);
      } catch (error) {
        done.reject(error);
      }
      return await done.promise;
    } finally {
      await finish();
    }
  }
  return {input,resume,run,open,finish};
}

// Prepare a replacement without disturbing the active generation. Hosts choose
// a safe point for commit. Leases let asynchronous users finish on an old one.
export function createLiveResource(initial, {
  prepare = value => value, dispose = () => {}, onError = () => {},
} = {}) {
  let closed = false, busy = false, pending, version = 1;
  function build(raw) {
    const scope = new AbortController();
    try {
      const value = prepare(raw, scope.signal);
      if (typeof value?.then === 'function') {
        Promise.resolve(value).catch(() => {});
        throw new TypeError('prepare must be synchronous');
      }
      return { value, scope, leases:0, retired:false };
    } catch (error) {
      scope.abort();
      throw error;
    }
  }
  let active = build(initial);
  function report(error) {
    // A cleanup failure cannot undo a swap or strand a lease.
    try { onError(error); } catch {}
  }
  function retire(entry) {
    if (!entry) return;
    entry.retired = true;
    if (entry.leases || entry.scope.signal.aborted) return;
    entry.scope.abort();
    try { Promise.resolve(dispose(entry.value)).catch(report); }
    catch (error) { report(error); }
  }
  function check() {
    if (closed) throw new Error('Live resource closed');
    if (busy) throw new Error('Reentrant live resource update');
  }
  return Object.freeze({
    get current() { check(); return active.value; },
    get version() { return version; },
    get pending() { return !!pending; },
    stage(raw) {
      check();
      busy = true;
      try {
        const old = pending;
        pending = build(raw);
        retire(old);
      } finally { busy = false; }
    },
    discard() {
      check();
      if (!pending) return false;
      const old = pending;
      pending = undefined;
      busy = true;
      try { retire(old); } finally { busy = false; }
      return true;
    },
    commit() {
      check();
      if (!pending) return false;
      const old = active;
      active = pending;
      pending = undefined;
      version++;
      retire(old);
      return true;
    },
    acquire() {
      check();
      const entry = active;
      entry.leases++;
      let released = false;
      return Object.freeze({
        value:entry.value, version,
        release() {
          if (released) return;
          released = true;
          entry.leases--;
          if (entry.retired) retire(entry);
        },
      });
    },
    close() {
      if (closed) return;
      check();
      closed = true;
      retire(pending);
      pending = undefined;
      retire(active);
    },
  });
}

// Pass .app to runApp or ui.push. A caller keeps its original implementation
// until it returns, including any suspended dialogs or outstanding key reads.
export function createLiveApp(initial, options = {}) {
  const live = createLiveResource(initial, {
    ...options,
    prepare(source, signal) {
      const fn = options.prepare ? options.prepare(source, signal) : source;
      if (typeof fn !== 'function') {
        if (typeof fn?.then === 'function') Promise.resolve(fn).catch(() => {});
        throw new TypeError('Expected an application function');
      }
      return fn;
    },
  });
  return Object.freeze({
    stage:live.stage, commit:live.commit, close:live.close,
    get version() { return live.version; },
    get pending() { return live.pending; },
    async app(ui) {
      const lease = live.acquire();
      try { return await lease.value(ui); }
      finally { lease.release(); }
    },
  });
}

function checkLimit(maxBytes) {
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 4194304)
    throw new RangeError('Invalid JSON byte limit');
}

async function readText(path, maxBytes) {
  const { lstat, open, constants } = await import('node:fs/promises');
  if (!(await lstat(path)).isFile()) throw new Error('Expected a regular JSON file');
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Invalid JSON file or size');
    const data = new Uint8Array(stat.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await file.stat();
    if (offset !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs)
      throw new Error('JSON file changed during read');
    return new TextDecoder('utf-8', { fatal:true }).decode(data.subarray(0, offset));
  } finally { await file.close(); }
}

// One bounded read for hosts that require explicit operator review.
export async function readJsonFile(path, {maxBytes = 65536} = {}) {
  checkLimit(maxBytes);
  return JSON.parse(await readText(path, maxBytes));
}

// Poll a small operator-owned JSON file. One read at a time also handles
// atomic replacements on Windows and avoids overlapping, out-of-order loads.
export function watchJsonFile(path, resource, {
  intervalMs = 1000, maxBytes = 65536, onStage = () => {}, onError = () => {},
} = {}) {
  if (!Number.isInteger(intervalMs) || intervalMs < 10 || intervalMs > 2147483647)
    throw new RangeError('Invalid polling interval');
  checkLimit(maxBytes);
  let timer, stopped = false, last, failure;
  async function poll() {
    try {
      const text = await readText(path, maxBytes);
      if (stopped) return;
      if (text !== last) {
        resource.stage(JSON.parse(text));
        last = text;
        onStage();
      }
      failure = undefined;
    } catch (error) {
      const reason = error?.code ?? error?.message ?? String(error);
      if (!stopped && failure !== reason) {
        failure = reason;
        try { onError(error); } catch {}
      }
    } finally {
      if (!stopped) timer = setTimeout(poll, intervalMs).unref();
    }
  }
  void poll();
  return () => { stopped = true; clearTimeout(timer); };
}

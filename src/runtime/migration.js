import { createLiveResource } from './live.js';

// Only a bounded tree of ordinary JSON data crosses the boundary. Reject
// accessors, cycles and lossy conversions instead of invoking toJSON.
function snapshot(value, limit) {
  let nodes = 0, chars = 0;
  function copy(x, depth) {
    if (++nodes > 4096 || depth > 32) throw RangeError('Checkpoint too complex');
    if (typeof x === 'string') chars += x.length;
    if (chars > limit) throw RangeError('Checkpoint too large');
    if (x === null || typeof x === 'boolean' || typeof x === 'string' || Number.isFinite(x)) return x;
    if (!x || typeof x !== 'object') throw TypeError('Expected JSON state');
    const array = Array.isArray(x);
    if (array ? Object.getPrototypeOf(x) !== Array.prototype :
        ![null,Object.prototype].includes(Object.getPrototypeOf(x))) throw TypeError('Expected plain state');
    const out = array ? [] : {};
    const keys = Reflect.ownKeys(x);
    if (keys.length > 4096 || (array && keys.length !== x.length + 1)) throw RangeError('Invalid state size');
    for (const key of keys) {
      if (array && key === 'length') continue;
      const d = Object.getOwnPropertyDescriptor(x, key);
      if (typeof key !== 'string' || !d.enumerable || !('value' in d) ||
          (array && key !== String(out.length))) throw TypeError('Expected JSON fields');
      chars += key.length;
      Object.defineProperty(out, key, {value:copy(d.value, depth+1), enumerable:true, writable:true, configurable:true});
    }
    return out;
  }
  const data = copy(value, 0);
  if (new TextEncoder().encode(JSON.stringify(data)).length > limit) throw RangeError('Checkpoint too large');
  return data;
}

function sync(value) {
  if (typeof value?.then === 'function') {
    Promise.resolve(value).catch(() => {});
    throw TypeError('Checkpoint hooks must be synchronous');
  }
  return value;
}

// Registry entries belong to a host. Each open handle owns exactly one
// generation lease and one caller-local cancellation scope at a time.
export function createAppRegistry({onEvent = () => {}, maxBytes = 16384} = {}) {
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 1048576)
    throw RangeError('Invalid checkpoint byte limit');
  const apps = new Map();
  let closed = false;
  function register(name, initial, {
    prepare = x => x, policy = 'drain', dispose, onError = () => {},
  } = {}) {
    if (closed || typeof name !== 'string' || !name || apps.has(name)) throw Error('Invalid or duplicate app');
    if (!['drain','resume'].includes(policy)) throw Error('Invalid migration policy');
    const live = createLiveResource(initial, {
      dispose, onError,
      prepare(raw, signal) {
        const impl = sync(prepare(raw, signal));
        const required = policy === 'resume' ? ['start','save','restore','validate'] : ['start','validate'];
        if (!Number.isSafeInteger(impl?.schema) || impl.schema < 1 ||
            required.some(k => typeof impl[k] !== 'function')) throw TypeError('Invalid application generation');
        return impl;
      },
    });
    let draining = false, count = 0;
    function audit(type, from, to) {
      try { onEvent(Object.freeze({name, type, from, to})); } catch {}
    }
    function open(context, {signal, canMigrate} = {}) {
      signal?.throwIfAborted();
      let slot, ended = false, busy = false, rejected = 0;
      function release(s) {
        s.scope.abort();
        s.lease.release();
      }
      function build(ctx, previous) {
        const lease = live.acquire(), scope = new AbortController();
        try {
          const impl = lease.value;
          if (previous?.lease.value.step && typeof impl.step !== 'function')
            throw TypeError('Replacement has no step handler');
          const state = previous
            ? sync(impl.restore(snapshot(sync(previous.lease.value.save(previous.state)), maxBytes),
                previous.lease.value.schema, ctx, scope.signal))
            : sync(impl.start(ctx, scope.signal));
          if (sync(impl.validate(state, ctx)) !== true) throw Error('Invalid application state');
          signal?.throwIfAborted();
          if (ended || draining || lease.version !== live.version) throw Error('Stale application generation');
          return {lease, scope, state};
        } catch (error) { release({scope, lease}); throw error; }
      }
      slot = build(context);
      count++;
      function close() {
        if (ended) return;
        ended = true;
        signal?.removeEventListener('abort',close);
        count--;
        release(slot);
      }
      signal?.addEventListener('abort',close,{once:true});
      function active() { if (ended) throw Error('Application handle closed'); }
      return Object.freeze({
        get state() { active(); return slot.state; },
        get implementation() { active(); return slot.lease.value; },
        get signal() { return slot.scope.signal; },
        get version() { return slot.lease.version; },
        checkpoint(ctx) {
          const from = slot.lease.version, to = live.version;
          if (policy !== 'resume' || ended || busy || draining || from === to || rejected === to) return false;
          busy = true;
          try {
            if (canMigrate?.() !== true || ended) return false;
            const old = slot;
            slot = build(ctx, old);
            release(old);
            audit('migrated', from, to);
            return true;
          } catch (error) {
            rejected = to; // drain this caller instead of retrying on every frame
            audit('rejected', from, to);
            try { onError(error); } catch {}
            return false;
          } finally { busy = false; }
        },
        close,
      });
    }
    const entry = Object.freeze({
      get current() { return live.current; },
      get version() { return live.version; },
      get pending() { return live.pending; },
      get active() { return count; },
      stage:live.stage,
      commit() {
        const from = live.version;
        if (!live.commit()) return false;
        audit('published', from, live.version);
        return true;
      },
      open,
      async app(ui) {
        const handle = open(ui, {canMigrate:() => ui.canCheckpoint, signal:ui.signal});
        try {
          for (;;) {
            ui.signal.throwIfAborted();
            const result = await handle.implementation.step(ui, handle.state, handle.signal);
            if (result.done) return result.value;
            if (result.checkpoint === true) handle.checkpoint(ui);
          }
        } finally { handle.close(); }
      },
      close() {
        draining = true;
        if (apps.get(name) === entry) apps.delete(name);
        live.close();
      },
    });
    apps.set(name, entry);
    return entry;
  }
  return Object.freeze({
    register,
    get:name => apps.get(name),
    inspect:() => Array.from(apps, ([name, {version, pending, active}]) => ({name, version, pending, active})),
    close() { closed = true; for (const app of apps.values()) app.close(); },
  });
}

import { createLiveResource } from './live.js';

// Only a bounded tree of ordinary JSON data crosses the boundary. Reject
// accessors, cycles and lossy conversions instead of invoking toJSON.
export function snapshot(value, limit) {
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
      stage:live.stage, discard:live.discard,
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

// Managed sources are small JSON documents. Keep the unmodified source for
// one rollback, separate from mutable implementations and caller checkpoints.
export function createUpdateManager({onEvent = () => {}, maxBytes, sourceBytes = 65536} = {}) {
  if (!Number.isInteger(sourceBytes) || sourceBytes < 1 || sourceBytes > 1048576)
    throw RangeError('Invalid source byte limit');
  const apps = new Map();
  let closed = false, busy = false, serial = 0;
  function notify(event) {
    try { onEvent(Object.freeze(event)); } catch {}
  }
  const registry = createAppRegistry({maxBytes, onEvent(event) {
    // Report publication once, after updating the review and rollback slots.
    if (event.type !== 'published') notify(event);
  }});
  function change(action) {
    if (closed || busy) throw Error('Update manager closed or busy');
    busy = true;
    try { return action(); } finally { busy = false; }
  }
  function describeSource(raw, describe) {
    const source = snapshot(raw, sourceBytes);
    const lines = sync(describe(snapshot(source, sourceBytes)));
    if (!Array.isArray(lines) || !lines.length || lines.length > 128 ||
        Array.from(lines).some(s => typeof s !== 'string' || s.length > 120 ||
          /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s))) throw TypeError('Invalid update description');
    return {source, lines:Object.freeze([...lines])};
  }
  // The host holds the external writer lock throughout. No await, callback
  // into the event loop or implicit retry between release and acquisition.
  function registerService(name, initial, {
    describe, compatible, canCommit, checkpoint, release, acquire, active = () => 0,
    healthy, commit = () => true,
  }) {
    return change(() => {
      if (typeof name !== 'string' || !name || apps.has(name)) throw Error('Invalid or duplicate service');
      for (const hook of [describe,compatible,canCommit,checkpoint,release,acquire,active,commit,
        ...(healthy === undefined ? [] : [healthy])]) {
        if (typeof hook !== 'function' || Object.prototype.toString.call(hook) !== '[object Function]')
          throw TypeError('Expected synchronous service hooks');
      }
      let current = describeSource(initial,describe), pending, previous, receipt = null;
      let revision = ++serial, version = 1, fenced = false, health = 'unchecked';
      const copy = item => snapshot(item.source,sourceBytes);
      function validate(next) {
        if (sync(compatible(copy(current),copy(next))) !== true) throw Error('Incompatible service');
      }
      validate(current);
      function inspect() {
        const count = sync(active());
        if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid service count');
        return Object.freeze({name, policy:'checkpoint', revision, version, active:count, fenced, receipt,
          health:fenced ? 'fenced' : health,
          current:current.lines, pending:pending?.lines ?? null, previous:previous?.lines ?? null});
      }
      function review(expected, action) {
        return change(() => {
          if (fenced) throw Error('Service fenced');
          if (expected !== revision) throw Error('Stale update review');
          const from = version;
          let type;
          try { type = action(); }
          finally {
            revision = ++serial;
            notify({name,type:type ?? (fenced ? 'fenced' : 'rejected'),from,to:version});
          }
          return inspect();
        });
      }
      // A probe may read the acquired writer but must never mutate it or
      // schedule work. A thenable violates that contract, so leave it fenced.
      function probe(item,id,recovering) {
        if (!healthy) return true;
        let result;
        try { result = healthy(copy(item),id,recovering); }
        catch { return false; }
        return sync(result) === true;
      }
      function publish(rollback) {
        const next = rollback ? previous : pending;
        if (!next || (rollback && pending)) throw Error('No eligible service update');
        validate(next);
        if (sync(canCommit()) !== true) throw Error('Service busy');
        const id = sync(checkpoint(copy(current),copy(next)));
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw Error('Invalid checkpoint receipt');
        receipt = id;
        // An exception or ambiguous result may mean there is still a writer.
        // Only an explicit false promises a clean failure with no open writer.
        fenced = true;
        if (sync(release(id)) !== true) throw Error('Unconfirmed writer release');
        const acquired = sync(acquire(copy(next),id,false));
        if (acquired !== true && acquired !== false) throw Error('Unconfirmed writer acquisition');
        if (!acquired || !probe(next,id,false)) {
          // If we got far enough to probe, there IS an open candidate.
          // Never reopen the old writer until release is confirmed.
          if (acquired && sync(release(id)) !== true) throw Error('Unconfirmed candidate release');
          if (sync(acquire(copy(current),id,true)) !== true || !probe(current,id,true))
            throw Error('Writer recovery failed');
          health = 'recovered';
          fenced = false;
          throw Error('Candidate failed, previous writer recovered');
        }
        // An uncertain durable commit cannot be undone by a blind reopen.
        if (sync(commit(copy(next),id)) !== true) throw Error('Unconfirmed service commit');
        health = healthy ? 'healthy' : 'unchecked';
        fenced = false;
        previous = rollback ? undefined : current;
        current = next;
        pending = undefined;
        version++;
        return rollback ? 'rolledBack' : 'published';
      }
      const service = Object.freeze({
        inspect,
        stage(raw,expected) {
          return review(expected,()=>{
            pending = undefined;
            const next = describeSource(raw,describe);
            validate(next);
            pending = next;
            return 'staged';
          });
        },
        discard:expected=>review(expected,()=>{pending=undefined; return 'discarded';}),
        apply:expected=>review(expected,()=>publish(false)),
        rollback:expected=>review(expected,()=>publish(true)),
      });
      apps.set(name,service);
      return service;
    });
  }
  function register(name, initial, {describe, policy = 'drain', ...options}) {
    return change(() => {
      if (apps.has(name)) throw Error('Invalid or duplicate app');
      const record = raw => describeSource(raw,describe);
      let current = record(initial), pending, previous;
      const entry = registry.register(name, snapshot(current.source, sourceBytes), {policy, ...options});
      let revision = ++serial;
      function inspect() {
        return Object.freeze({name, policy, revision, version:entry.version, active:entry.active,
          current:current.lines, pending:pending?.lines ?? null, previous:previous?.lines ?? null});
      }
      function review(expected, action) {
        return change(() => {
          if (revision !== expected) throw Error('Stale update review');
          const from = entry.version;
          const type = action();
          revision = ++serial;
          notify({name, type, from, to:entry.version});
          return inspect();
        });
      }
      const app = Object.freeze({
        open:entry.open, app:entry.app, inspect,
        stage(raw, expected) {
          return review(expected, () => {
            // A failed replacement must never leave a prior approval usable.
            pending = undefined;
            entry.discard();
            try {
              const candidate = record(raw);
              entry.stage(snapshot(candidate.source, sourceBytes));
              pending = candidate;
              return 'staged';
            } catch (error) {
              revision = ++serial;
              notify({name, type:'invalid', from:entry.version, to:entry.version});
              throw error;
            }
          });
        },
        discard(expected) {
          return review(expected, () => {
            entry.discard();
            pending = undefined;
            return 'discarded';
          });
        },
        apply(expected) {
          return review(expected, () => {
            if (!pending || !entry.commit()) throw Error('No staged update');
            previous = current;
            current = pending;
            pending = undefined;
            return 'published';
          });
        },
        rollback(expected) {
          return review(expected, () => {
            if (!previous || pending) throw Error('Discard pending work before rollback or no previous version');
            // Always prepare again. The old lease may already be disposed.
            entry.stage(snapshot(previous.source, sourceBytes));
            entry.commit();
            current = previous;
            previous = undefined;
            return 'rolledBack';
          });
        },
      });
      apps.set(name, app);
      return app;
    });
  }
  return Object.freeze({
    register, registerService,
    inspect:() => Array.from(apps.values(), app => app.inspect()),
    close() {
      if (closed) return;
      change(() => { closed = true; apps.clear(); registry.close(); });
    },
  });
}

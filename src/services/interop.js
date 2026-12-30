import { observeService } from './observation.js';
import { liveViews } from './live-views.js';
import { randomUUID } from 'node:crypto';

function id(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,63}$/.test(value))
    throw TypeError('Invalid host identity');
  return value;
}

function topics(names) {
  if (!Array.isArray(names) || names.length > 16 ||
      names.some(name => typeof name !== 'string' || name.length > 96 ||
        !/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+\.v[1-9]\d*$/.test(name)))
    throw TypeError('Expected up to 16 versioned topics');
  return new Set(names);
}

// A trusted host owns this object. Each open() creates one revocable app
// invocation. Grant only that port to the app, never the hub itself.
export function createHub({canSee = () => false, canView = () => false, now = () => performance.now(), leaseMs = 60000} = {}) {
  if (typeof canSee !== 'function' || typeof canView !== 'function' || typeof now !== 'function' ||
      !Number.isSafeInteger(leaseMs) || leaseMs < 1) throw TypeError('Invalid policy');
  const ports = new Set();
  let dropped = 0, failures = 0, nextExpiry = Infinity;

  const views = liveViews({now,canView,visible,failed:()=>{ failures++; }});

  function visible(viewer, source) {
    if (viewer.tenant !== source.tenant || !ports.has(source) || !ports.has(viewer)) return false;
    try {
      const result = canSee(viewer.user, source.user, viewer.tenant);
      if (typeof result?.then==='function') Promise.resolve(result).catch(()=>{ failures++; });
      return result===true;
    } catch {
      return false;
    }
  }

  // One row per user and application. If two devices are present, prefer
  // one that offers an action. Disconnecting either invalidates its tokens.
  function refresh(p) {
    const next = new Map();
    for (const source of ports) {
      if (!source.lease || !visible(p,source)) continue;
      const key = JSON.stringify([source.user,source.app]);
      if (!next.has(key) || (!next.get(key).lease.offer && source.lease.offer))
        next.set(key,source);
    }
    const rows = new Map();
    for (const [key,source] of next) {
      const old = p.rows.get(key);
      if (old?.lease === source.lease) rows.set(key,old);
      else rows.set(key,{
        lease:source.lease, source,
        invite:source.lease.offer && p.grants.has('join') ? randomUUID() : undefined,
      });
    }
    if (rows.size === p.rows.size && [...rows].every(([k,v]) => p.rows.get(k) === v)) return;
    p.rows = rows;
    changed(p);
  }

  function changed(p) {
    p.revision++;
    wake(p);
  }

  // Keep one callback in flight. The revision tracks changes while it runs.
  function wake(p) {
    const watch = p.watch;
    if (!watch || watch.pending) return;
    watch.pending = true;
    queueMicrotask(async () => {
      if (p.watch !== watch) return;
      const {fn} = watch, {revision} = p;
      try {
        observeService(p.handle,'event','presence');
        const result = fn(revision);
        if (typeof result?.then === 'function') await result;
      } catch { failures++; observeService(p.handle,'event','failure'); }
      watch.pending = false;
      if (p.watch === watch && p.revision !== revision) wake(p);
    });
  }

  function sweep() {
    const time = now();
    nextExpiry = Infinity;
    for (const p of ports) {
      if (!p.lease) continue;
      if (p.lease.until <= time) p.lease = undefined;
      else nextExpiry = Math.min(nextExpiry,p.lease.until);
    }
    for (const p of ports) {
      if (p.grants.has('watch')) refresh(p);
      views.reconcile(p);
      // Revocation wins even if policy is restored before delivery.
      if (p.queue.length) p.queue = p.queue.filter(item=>item.offer
        ? views.retain(p,item.offer) : visible(p,item.source));
    }
  }

  function readPresence(p) {
    // A local read must recheck its own policy. Only lease expiry needs a
    // global refresh. The host explicitly sweeps after policy changes.
    if (now() >= nextExpiry) sweep();
    else refresh(p);
  }

  function enqueue(p, source, event, feed) {
    // A replacement retires the previous broadcast even across topics.
    // Release obsolete invitations before applying the queue capacity.
    if (feed && p.queue.length)
      p.queue = p.queue.filter(item=>!item.offer || item.source!==source);
    const handler = p.listeners.get(event.topic);
    if (!handler) return;
    const offer = feed && views.prepare(p,feed,handler,event.expiresAt);
    if (feed ? !offer : !visible(p,source)) return;
    if (p.queue.length + p.inFlight >= 64) { dropped++; observeService(p.handle,'event','drop'); return; }
    // Keep waiting work visible to sweep and unsubscribe during callbacks.
    // A listener can enqueue again, but that always belongs to a later turn.
    const batch = p.scheduled ?? {};
    p.queue.push({source,event,handler,offer,batch});
    if (p.scheduled) return;
    p.scheduled = batch;
    setImmediate(() => {
      p.scheduled = undefined;
      while (p.queue[0]?.batch===batch) {
        const item = p.queue.shift();
        if (item.event.expiresAt !== undefined && item.event.expiresAt <= now()) {
          dropped++;
          observeService(p.handle,'event','drop');
          continue;
        }
        if (p.listeners.get(item.event.topic) !== item.handler ||
            (!item.offer && !visible(p,item.source))) continue;
        const event = item.offer ? views.notice(p,item.offer,item.event) : item.event;
        if (!event) continue;
        observeService(p.handle,'event','deliver');
        p.inFlight++;
        try {
          const {fn} = item.handler;
          const result = fn(event);
          if (typeof result?.then === 'function') {
            Promise.resolve(result).then(
              () => { p.inFlight--; },
              () => { p.inFlight--; failures++; observeService(p.handle,'event','failure'); });
            continue;
          }
        } catch { failures++; observeService(p.handle,'event','failure'); }
        p.inFlight--;
      }
    });
  }

  function open({tenant='local', user, app, signal, grants=[], publish=[], subscribe=[]}) {
    if (ports.size >= 256) throw RangeError('Port limit reached');
    if (!Array.isArray(grants) || grants.some(g => !['watch','presence','offer','join','share','spectate'].includes(g)))
      throw TypeError('Unknown grant');
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw TypeError('Invalid signal');
    signal?.throwIfAborted();
    const p = {
      tenant:id(tenant), user:id(user), app:id(app), grants:new Set(grants),
      publishes:topics(publish), subscribes:topics(subscribe), listeners:new Map(),
      queue:[], inFlight:0, rows:new Map(), revision:0,
    };
    function requireGrant(grant) {
      if (!ports.has(p)) throw Error('Closed port');
      if (grant && !p.grants.has(grant)) throw Error('Missing grant');
    }
    function close() {
      if (!ports.delete(p)) return;
      signal?.removeEventListener('abort',close);
      views.close(p);
      if (p.watch) observeService(p.handle,'subscription','unwatch',p.watch);
      for (const entry of p.listeners.values()) observeService(p.handle,'subscription','unsubscribe',entry);
      p.watch = p.lease = undefined;
      p.rows.clear();
      p.listeners.clear();
      p.queue.length = 0;
      sweep();
    }
    function deliver(topic, text, notice, feed) {
      requireGrant();
      if (!p.publishes.has(topic)) throw Error('Missing publication grant');
      if (typeof text !== 'string' || text.length > 4096 || /[\x00-\x1f\x7f-\x9f]/.test(text))
        throw TypeError('Expected bounded printable text');
      const event = Object.freeze({topic,user:p.user,app:p.app,text,...notice});
      if (Buffer.byteLength(JSON.stringify(event)) > 4096) throw RangeError('Event exceeds 4 KiB');
      observeService(p.handle,'event','publish');
      for (const viewer of ports) enqueue(viewer,p,event,feed);
    }
    function sendNotice(topic,text,{level='info',ttlMs=5000}={},feed) {
      if (!['info','warning'].includes(level) || !Number.isInteger(ttlMs) ||
          ttlMs < 1 || ttlMs > 60000 || typeof text !== 'string' ||
          !text.trim() || text.length > 256 || /[\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(text))
        throw TypeError('Invalid notice');
      deliver(topic,text,{kind:'notice',level,expiresAt:now()+ttlMs},feed);
    }
    ports.add(p);
    signal?.addEventListener('abort',close,{once:true});
    p.handle = Object.freeze({
      close,
      enter(offer) {
        requireGrant('presence');
        if (offer !== undefined) {
          requireGrant('offer');
          if (typeof offer !== 'function') throw TypeError('Expected a join handler');
        }
        p.lease = {offer,until:now()+leaseMs};
        sweep();
      },
      renew() {
        requireGrant('presence');
        if (now() >= nextExpiry) sweep();
        if (!p.lease) return false;
        p.lease.until = now()+leaseMs;
        return true;
      },
      leave() {
        requireGrant('presence');
        p.lease = undefined;
        sweep();
      },
      watch(fn) {
        requireGrant('watch');
        if (p.watch || typeof fn !== 'function') throw Error('Expected one watcher');
        readPresence(p);
        const watch = {fn};
        p.watch = watch;
        observeService(p.handle,'subscription','watch',watch);
        return () => {
          if (p.watch !== watch) return;
          p.watch = undefined;
          observeService(p.handle,'subscription','unwatch',watch);
        };
      },
      get revision() {
        requireGrant('watch');
        return p.revision;
      },
      snapshot() {
        requireGrant('watch');
        readPresence(p);
        return [...p.rows.values()].map(({source,invite,used}) => ({user:source.user,app:source.app,invite:used ? undefined : invite}));
      },
      join(token) {
        requireGrant('join');
        if (!p.grants.has('watch') || !token) return 'denied';
        const row = [...p.rows.values()].find(r => r.invite === token);
        if (!row) return 'denied';
        if (row.lease.until <= now()) { sweep(); return 'expired'; }
        if (!visible(p,row.source)) { sweep(); return 'denied'; }
        if (row.used) return 'unavailable';
        row.used = true; // Reserve before calling even a reentrant handler.
        changed(p);
        try {
          const {offer} = row.lease;
          const result = offer(Object.freeze({user:p.user,app:p.app}));
          if (result === true) return 'joined';
          if (result === false) return 'busy';
          Promise.resolve(result).catch(() => { failures++; });
        } catch { failures++; }
        return 'unavailable';
      },
      subscribe(topic, fn) {
        requireGrant();
        if (!p.subscribes.has(topic)) throw Error('Missing subscription grant');
        if (p.listeners.has(topic) || typeof fn !== 'function') throw Error('Expected one listener per topic');
        const entry = {fn};
        p.listeners.set(topic,entry);
        observeService(p.handle,'subscription','subscribe',entry);
        return () => {
          if (p.listeners.get(topic) !== entry) return;
          p.listeners.delete(topic);
          observeService(p.handle,'subscription','unsubscribe',entry);
          p.queue = p.queue.filter(item=>item.handler!==entry);
          views.reconcile(p);
        };
      },
      publish(topic, text) { deliver(topic,text); },
      notify(topic, text, options) { sendNotice(topic,text,options); },
      shareView(topic,text,options) {
        requireGrant('share');
        return views.share(p,topic,feed=>sendNotice(topic,text,options,feed));
      },
      openView(token,mode,onChange) {
        requireGrant('spectate');
        return views.open(p,token,mode,onChange);
      },
    });
    return p.handle;
  }

  function stats() {
    let queued = 0, subscriptions = 0, leases = 0;
    for (const p of ports) {
      queued += p.queue.length + p.inFlight;
      subscriptions += p.listeners.size + Number(!!p.watch);
      leases += Number(!!p.lease);
    }
    return {ports:ports.size, subscriptions, leases, queued, dropped, failures};
  }
  return Object.freeze({open,sweep,stats});
}

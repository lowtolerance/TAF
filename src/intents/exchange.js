import {addAbortListener} from 'node:events';
import {isPromise,isProxy} from 'node:util/types';
import {digest} from '../packages/files.js';
import {copy,fields} from '../security/resources.js';

const principal = s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(s);
const app = s=>typeof s==='string' && s.length<=128 && /^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(s);
const scopeKeys = ['tenant','user','source','target','signal','action','version'];
const unavailable = ()=>Error('Document unavailable');

export function validMediaType(value) {
  return typeof value==='string' && value.length<=96 && /^[a-z][a-z0-9-]*\/[a-z0-9][a-z0-9.+_-]*$/.test(value);
}

// Preserve opaque UUID revisions used by document stores as well as
// numeric settings revisions. Never coerce or order either representation.
function validRevision(value) {
  return (Number.isSafeInteger(value) && value>0) || (typeof value==='string' && value.length===36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value));
}

function identity(input) {
  const scope = fields(input,scopeKeys);
  if (('action' in scope || 'version' in scope) &&
      (typeof scope.action!=='string' || !/^[a-z][a-z0-9-]{0,47}$/.test(scope.action) ||
       !Number.isInteger(scope.version) || scope.version<1 || scope.version>65535)) throw unavailable();
  if (!principal(scope.tenant) || !principal(scope.user) || !app(scope.source) || !app(scope.target) ||
      isProxy(scope.signal) || !(scope.signal instanceof AbortSignal) || scope.signal.aborted) throw unavailable();
  return Object.freeze({...scope});
}

function sync(value) {
  if (!isPromise(value)) return value;
  value.catch(()=>{});
  throw unavailable();
}

// Host code alone selects the principals and supplies the reader. The only
// transferable authority is the exact ticket object from this host instance.
export function createExchange(options) {
  const {read,ttlMs=60000,maxBytes=16384,maxHandles=16} = fields(options,['read','ttlMs','maxBytes','maxHandles']);
  const within = (n,limit)=>Number.isSafeInteger(n) && n>0 && n<=limit;
  if (typeof read!=='function' || isProxy(read) || !within(ttlMs,3600000) ||
      !within(maxBytes,1048576) || !within(maxHandles,256)) throw TypeError('Invalid document exchange configuration');
  const pending = new WeakMap(), groups = new WeakMap();

  function release(slot) {
    if (!slot.scope) return;
    const {signal} = slot.scope;
    const group = groups.get(signal);
    group.slots.delete(slot);
    slot.scope = slot.guard = slot.ref = undefined;
    if (!group.slots.size) {
      group.listener[Symbol.dispose]();
      groups.delete(signal);
    }
  }

  // One listener per active source. Expiry is checked at use and swept before
  // reserving capacity. Idle entries cannot outlive the source invocation.
  function reserve(scope,ref) {
    const {signal} = scope, now = performance.now();
    const previous = groups.get(signal);
    if (previous) for (const slot of previous.slots) if (slot.expires<=now) release(slot);
    let group = groups.get(signal);
    if (!group) {
      const slots = new Set();
      const listener = addAbortListener(signal,()=>{ for (const slot of slots) release(slot); });
      group = {slots,listener};
      groups.set(signal,group);
    }
    if (group.slots.size>=maxHandles) throw unavailable();
    const slot = {scope,ref,expires:now+ttlMs};
    group.slots.add(slot);
    return slot;
  }

  function live(slot) {
    return slot.scope && !slot.scope.signal.aborted && performance.now()<slot.expires;
  }

  function check(slot) {
    const {guard} = slot;
    if (!live(slot) || (guard && (sync(guard())!==undefined || !live(slot)))) throw unavailable();
  }

  // Pin the bytes too. A provider that reuses a revision for different
  // content cannot silently substitute data. Never cache the document.
  function access(slot) {
    if (slot.busy) throw unavailable();
    slot.busy = true;
    try {
      check(slot);
      const result = sync(read(slot.scope,slot.ref));
      const {type,revision,data} = fields(result,['type','revision','data']);
      if (!validMediaType(type) || !validRevision(revision)) throw unavailable();
      const value = copy(sync(data),maxBytes), hash = digest(JSON.stringify(value));
      check(slot);
      if (!slot.hash) Object.assign(slot,{type,revision,hash});
      else if (slot.type!==type || slot.revision!==revision || slot.hash!==hash) throw unavailable();
      return value;
    } catch {
      release(slot);
      throw unavailable();
    } finally { slot.busy = false; }
  }

  function issue(scope,ref) {
    if (typeof ref!=='string' || !/^[a-z][a-z0-9-]{0,63}$/.test(ref)) throw unavailable();
    let slot;
    try { slot = reserve(identity(scope),ref); }
    catch { throw unavailable(); }
    access(slot);
    const ticket = Object.freeze({type:slot.type,revision:slot.revision,revoke:()=>release(slot)});
    pending.set(ticket,slot);
    return ticket;
  }

  function redeem(ticket,scope,accepts,guard) {
    const slot = pending.get(ticket);
    if (!slot?.scope || typeof guard!=='function' || isProxy(guard)) throw unavailable();
    try {
      const caller = identity(scope);
      const types = copy(accepts,4096);
      if (!scopeKeys.every(k=>slot.scope[k]===caller[k]) || !Array.isArray(types) ||
          !types.every(validMediaType) || !types.includes(slot.type)) throw unavailable();
    } catch { throw unavailable(); }
    // Burn the ticket before calling any host code, including the guard.
    pending.delete(ticket);
    slot.guard = guard;
    access(slot);
    return Object.freeze({type:slot.type,revision:slot.revision,read:()=>access(slot)});
  }

  return Object.freeze({issue,redeem});
}

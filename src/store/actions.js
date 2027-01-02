// Optional application layer. Only the host owns permissions. The wire remains
// the normal set of scopes and commits, so callers receive no executable code.
import {copy} from '../game/game-data.js';

const actionLimit = 16384;
const natural = n => Number.isSafeInteger(n) && n >= 0;
const callable = f => typeof f === 'function';
function check(ok,why) { if (!ok) throw new TypeError(why); }
function readAction(input) {
  const action = copy(input,actionLimit);
  check(action && typeof action === 'object' && !Array.isArray(action) &&
    Object.hasOwn(action,'type') && typeof action.type === 'string' &&
    action.type.trim().length > 0 && action.type.length <= 128,'Missing or invalid action type');
  return action;
}

// Preserve identities for selectors after copy() validates and freezes the
// reducer's entire result. Never trust a user-provided frozen object directly.
function share(before,after) {
  if (before === after || !before || !after || typeof before !== 'object' ||
      typeof after !== 'object' || Array.isArray(before) !== Array.isArray(after)) return after;
  const keys = Object.keys(after), oldKeys = Object.keys(before);
  let same = keys.length === oldKeys.length, out;
  for (const [i,key] of keys.entries()) {
    const child = Object.hasOwn(before,key) ? share(before[key],after[key]) : after[key];
    if (key !== oldKeys[i] || child !== before[key]) same = false;
    if (child !== after[key]) {
      out ??= Array.isArray(after) ? after.slice() : {...after};
      out[key] = child;
    }
  }
  return same ? before : out ? Object.freeze(out) : after;
}
function step(reduce,state,action) {
  return share(state,copy(reduce(state,action)));
}

/** One-entry memoization. Project only after an input changed. */
export function createStoreSelector(inputs,project) {
  check(Array.isArray(inputs) && inputs.every(callable) && callable(project),'Invalid selector');
  const pick = [...inputs];
  let previous, result, count = 0;
  function select(state) {
    const next = pick.map(input => input(state));
    if (!previous || !next.every((value,i) => Object.is(previous[i],value))) {
      result = project(...next);
      previous = next;
      count++;
    }
    return result;
  }
  Object.defineProperty(select,'recomputations',{get:() => count});
  return Object.freeze(select);
}

/** Bounded, process-local history. Inspect or replay without writing to live scopes. */
export function createStoreActions({initial,reduce,allow = () => false,middleware = [],publish,limit = 64}) {
  check(callable(reduce) && callable(allow) && Array.isArray(middleware) && middleware.every(callable)
    && (publish === undefined || callable(publish)) && natural(limit) && limit <= 1024,'Invalid action options');
  const gates = [allow,...middleware], journal = [];
  let state = copy(initial), revision = 0, checkpoint = state, busy = false;

  function dispatch(actor,input) {
    check(!busy,'Nested store dispatch');
    busy = true;
    try {
      const action = readAction(input);
      const request = Object.freeze({actor,action,state,revision});
      for (const gate of gates) check(gate(request) === true,'Store action denied');
      const previous = state;
      state = step(reduce,previous,action);
      revision++;
      if (limit) {
        journal.push(Object.freeze({revision,action,state}));
        if (journal.length > limit) checkpoint = journal.shift().state;
      } else checkpoint = state;
      // The state is committed. A failed external write must not cause the
      // caller to retry the action. Recover the projection from current state.
      publish?.(Object.freeze({actor,action,state,previous,revision}));
      return state;
    } finally { busy = false; }
  }

  function offset(at) {
    const n = at - (revision-journal.length);
    if (!natural(at) || n < 0 || n > journal.length) throw new RangeError('Store revision unavailable');
    return n;
  }
  function at(rev) {
    const n = offset(rev);
    return n ? journal[n-1].state : checkpoint;
  }
  function replay(rev = revision) {
    check(!busy,'Nested store replay');
    busy = true;
    try {
      const n = offset(rev);
      let current = checkpoint;
      for (let i = 0; i < n; i++) {
        current = step(reduce,current,journal[i].action);
        if (JSON.stringify(current) !== JSON.stringify(journal[i].state))
          throw new Error('Store replay diverged at revision '+journal[i].revision);
      }
      return current;
    } finally { busy = false; }
  }

  return Object.freeze({dispatch,at,replay,
    get state() { return state; },
    get revision() { return revision; },
    get oldest() { return revision-journal.length; },
    get history() { return Object.freeze(journal.slice()); },
  });
}

/**
 * One client, one ordered action stream. The authority advances ack for each
 * processed request, even on rejection. Only the local projection is predicted.
 */
export function createStorePrediction({initial,reduce,revision = 0,ack = 0,limit = 64}) {
  check(callable(reduce) && natural(revision) && natural(ack) &&
    natural(limit) && limit > 0 && limit <= 1024,'Invalid prediction options');
  let confirmed = copy(initial), state = confirmed, pending = [], sent = ack, busy = false;
  function predict(input) {
    check(!busy,'Nested prediction');
    check(pending.length < limit && natural(sent+1),'Prediction window full');
    busy = true;
    try {
      const action = readAction(input);
      state = step(reduce,state,action);
      const request = Object.freeze({id:++sent,action});
      pending.push(request);
      return request;
    } finally { busy = false; }
  }
  function reconcile({state:authoritative,revision:version,ack:through}) {
    check(!busy,'Nested prediction');
    check(natural(version) && natural(through) && through <= sent,'Invalid acknowledgement');
    if (version < revision || through < ack || (version === revision && through === ack)) return false;
    busy = true;
    try {
      const base = share(confirmed,copy(authoritative));
      check(version !== revision || base === confirmed,'Conflicting authority revision');
      const remaining = pending.filter(request => request.id > through);
      let next = base;
      for (const request of remaining) next = step(reduce,next,request.action);
      // A failed replay leaves the last complete client state untouched.
      confirmed = base;
      state = next;
      revision = version;
      ack = through;
      pending = remaining;
      return true;
    } finally { busy = false; }
  }
  return Object.freeze({predict,reconcile,
    get state() { return state; },
    get confirmed() { return confirmed; },
    get revision() { return revision; },
    get ack() { return ack; },
    get pending() { return Object.freeze(pending.slice()); },
  });
}

// Shared state for many callers. The host keeps one copy per scope, encodes
// each commit once and sends the same text to everyone who subscribes. A
// connection is a cursor into the commit log, never a queue, so a caller who
// falls behind costs nothing and catches up with one merged change.
import {copy} from '../game/game-data.js';
import {checkView, viewHash} from './view.js';

const LIMIT = 1024*1024, MAX_FIELDS = 64;
const KINDS = new Set(['value','map','list']);
const own = (o,k) => Object.hasOwn(o,k);
const natural = n => Number.isSafeInteger(n) && n >= 0;
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
function check(ok,message = 'Invalid store data') { if (!ok) throw TypeError(message); }
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 128;

/** {topic:'value', who:'map', log:{list:200}} becomes [[name,kind,cap]]. */
function prepareSchema(schema) {
  check(record(schema),'Invalid store schema');
  const fields = Object.entries(schema).map(([name,type]) => {
    const list = record(type) && Object.keys(type).length === 1 && own(type,'list');
    const kind = list ? 'list' : type, cap = list ? type.list : 0;
    check(/^[a-zA-Z][\w-]{0,31}$/.test(name) && KINDS.has(kind) && (!list || (natural(cap) && cap > 0 && cap <= 4096)) &&
      (kind !== 'list' || list),'Invalid store schema');
    return [name,kind,cap];
  });
  check(fields.length > 0 && fields.length <= MAX_FIELDS,'Invalid store schema');
  return fields;
}

const empty = fields => fields.map(([,kind]) => kind === 'map' ? new Map() : kind === 'list' ? [] : null);

// An operation starts with its field number. The schema says what follows.
//   value  [f, value]
//   list   [f, row, ...]
//   map    [f, id, row]   [f, id, partial, 1]   [f, id]
// The whole list is checked before the first change, so a commit is atomic.
function checkOps(fields,data,ops) {
  check(Array.isArray(ops));
  const known = new Map();
  for (const op of ops) {
    check(Array.isArray(op) && natural(op[0]) && op[0] < fields.length);
    const [f,id,row,partial] = op, kind = fields[f][1];
    if (kind === 'value') check(op.length === 2);
    else if (kind === 'list') check(op.length > 1);
    else {
      check(validId(id) && op.length <= 4);
      const key = f+':'+id, exists = known.get(key) ?? data[f].has(id);
      if (op.length > 2) check(record(row));
      if (op.length === 4) check(partial === 1 && exists);
      known.set(key,op.length > 2);
    }
  }
}
function applyOps(fields,data,ops) {
  for (const op of ops) {
    const [f,id,row] = op, [,kind,cap] = fields[f];
    if (kind === 'value') data[f] = op[1];
    else if (kind === 'list') {
      for (let i = 1; i < op.length; i++) data[f].push(op[i]);
      if (data[f].length > cap) data[f].splice(0,data[f].length-cap);
    } else if (op.length === 2) data[f].delete(id);
    else data[f].set(id,op.length === 4 ? Object.freeze({...data[f].get(id),...row}) : row);
  }
}

// Map order depends on the route a replica took, so nothing may rely on it.
const order = (a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
const plain = data => data.map(v => v instanceof Map ? [...v].sort(order) : v);
/** FNV-1a over the canonical state. It finds mistakes, not tampering. */
function checksum(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h^text.charCodeAt(i),0x01000193);
  return h>>>0;
}

/** A read-only look at the fields by name. Maps read as rows sorted by id. */
function reader(fields,data) {
  const at = new Map(fields.map(([name],i) => [name,i]));
  return Object.freeze({
    has: name => at.has(name),
    get(name) {
      const v = data[at.get(name)];
      return v instanceof Map ? [...v].sort(order).map(([,row]) => row) : Array.isArray(v) ? v.slice() : v;
    },
    row: (name,id) => data[at.get(name)]?.get?.(id),
    size: name => { const v = data[at.get(name)]; return v instanceof Map ? v.size : Array.isArray(v) ? v.length : v == null ? 0 : 1; },
  });
}

let epochs = 0;

export function createStoreHost({epoch = Date.now().toString(36)+'-'+(++epochs), log = 1024, verifyEvery = 64} = {}) {
  check(validId(epoch) && natural(log) && log > 0 && log <= 65536 && natural(verifyEvery),'Invalid store options');
  const scopes = new Map(), views = new Map(), connections = new Set();
  const counters = {commits:0,encoded:0,writes:0,bytes:0,catchups:0,snapshots:0};
  let numbers = 0;
  const encode = value => { counters.encoded++; return JSON.stringify(value); };

  function scope(name,schema,initial = {}) {
    check(validId(name) && !scopes.has(name),'Invalid or duplicate store scope');
    const fields = prepareSchema(schema), data = empty(fields), number = ++numbers;
    const at = new Map(fields.map(([field],i) => [field,i]));
    const subscribers = new Set(), touched = [];
    let seq = 0, closed = false, snap, summed, merged = new Map(), busy = false;

    const sum = () => {
      if (summed?.seq !== seq) summed = {seq,value:checksum(JSON.stringify(plain(data)))};
      return summed.value;
    };
    const index = (field,kind) => {
      const i = at.get(field);
      check(i !== undefined && fields[i][1] === kind,`Store field ${String(field)} is not a ${kind}`);
      return i;
    };
    function snapshot() {
      if (snap?.seq !== seq) snap = {seq,text:encode(['s',number,name,epoch,seq,fields,plain(data),sum()])};
      return snap.text;
    }
    // Everything after `from`, merged. Values and rows come from the current
    // state, so only the last one of a run is sent. Every list row is kept.
    function since(from) {
      if (!natural(from) || from > seq || seq-from > touched.length) return;
      let text = merged.get(from);
      if (text !== undefined) return text;
      const values = new Set(), rows = new Map(), counts = new Map();
      for (const ops of touched.slice(touched.length-(seq-from))) for (const op of ops) {
        const f = op[0], kind = fields[f][1];
        if (kind === 'value') values.add(f);
        else if (kind === 'list') counts.set(f,(counts.get(f) ?? 0)+op[1]);
        else { if (!rows.has(f)) rows.set(f,new Set()); rows.get(f).add(op[1]); }
      }
      const ops = [...values].map(f => [f,data[f]]);
      for (const [f,count] of counts) ops.push([f,...data[f].slice(-count)]);
      for (const [f,ids] of rows) for (const id of ids) ops.push(data[f].has(id) ? [f,id,data[f].get(id)] : [f,id]);
      // A row that came and went is unknown to this reader, which is harmless.
      text = encode(['u',number,from,seq,ops,sum()]);
      // A long gap can cost more than starting over.
      if (text.length > 1024 && text.length >= snapshot().length) text = snapshot();
      if (merged.size >= 64) merged.clear();
      merged.set(from,text);
      return text;
    }
    function commit(ops) {
      check(!closed && !busy,'Store scope is closed or busy');
      if (!ops.length) return seq;
      ops = copy(ops,LIMIT);
      checkOps(fields,data,ops);
      applyOps(fields,data,ops);
      seq++;
      counters.commits++;
      merged = new Map();
      touched.push(ops.map(op => fields[op[0]][1] === 'list' ? [op[0],op.length-1] : [op[0],op[1]]));
      if (touched.length > log) touched.shift();
      if (!subscribers.size) return seq;
      const verify = verifyEvery && seq%verifyEvery === 0;
      const text = encode(verify ? ['c',number,seq,ops,sum()] : ['c',number,seq,ops]);
      busy = true;
      try { for (const follower of [...subscribers]) follower.commit(self,text); }
      finally { busy = false; }
      return seq;
    }
    function builder(ops) {
      return Object.freeze({
        set(field,value) { ops.push([index(field,'value'),value]); },
        append(field,...rows) { const f = index(field,'list'); if (rows.length) ops.push([f,...rows]); },
        put(field,id,row) { ops.push([index(field,'map'),id,row]); },
        patch(field,id,part) { ops.push([index(field,'map'),id,part,1]); },
        remove(field,id) { ops.push([index(field,'map'),id]); },
      });
    }
    const single = method => (...args) => { const ops = []; builder(ops)[method](...args); return commit(ops); };
    const self = {name,number,snapshot,since,subscribers,get seq() { return seq; }};
    const start = [];
    for (const [field,value] of Object.entries(initial)) {
      check(at.has(field),'Unknown store field '+field);
      const tx = builder(start), kind = fields[at.get(field)][1];
      if (kind === 'value') tx.set(field,value);
      else if (kind === 'list') tx.append(field,...value);
      else for (const [id,row] of Object.entries(value)) tx.put(field,id,row);
    }
    commit(start);
    scopes.set(name,self);
    return Object.freeze({
      name,...reader(fields,data),
      set:single('set'),append:single('append'),put:single('put'),patch:single('patch'),remove:single('remove'),
      /** Several changes that every reader sees together or not at all. */
      commit(change) { const ops = []; change(builder(ops)); return commit(ops); },
      get seq() { return seq; },
      close() {
        if (closed) return;
        closed = true;
        scopes.delete(name);
        for (const follower of [...subscribers]) follower.drop(self);
      },
    });
  }

  function view(definition) {
    const value = checkView(definition), hash = viewHash(value);
    if (!views.has(hash)) views.set(hash,encode(['V',hash,value]));
    return hash;
  }

  /**
   * write(text) returns false when the transport is full. The text was still
   * taken, as with a Node stream. Call drain() when there is room again.
   * allow(name) decides every subscription, including one a client asks for.
   */
  function connect({write,allow = () => false}) {
    const cursors = new Map(), granted = new Set();
    let blocked = false, closed = false;
    function send(text) {
      counters.writes++;
      counters.bytes += text.length;
      if (write(text) === false) blocked = true;
    }
    function catchUp(target) {
      if (blocked || closed) return;
      const from = cursors.get(target);
      if (from === target.seq) return;
      const text = target.since(from);
      cursors.set(target,target.seq);
      counters[text === undefined || text.startsWith('["s"') ? 'snapshots' : 'catchups']++;
      send(text ?? target.snapshot());
    }
    const follower = {
      commit(target,text) {
        if (blocked || closed) return;
        if (cursors.get(target) !== target.seq-1) return catchUp(target);
        cursors.set(target,target.seq);
        send(text);
      },
      drop(target) {
        if (!cursors.delete(target)) return;
        target.subscribers.delete(follower);
        if (!closed) send(JSON.stringify(['x',target.number]));
      },
    };
    function subscribe(name,resume) {
      const target = scopes.get(name);
      if (closed || !target || allow(name) !== true) return false;
      // Only this host's own numbers mean anything here.
      // Reusing a name after close() starts a new scope even in this epoch.
      // Older clients omit the number and safely receive a fresh snapshot.
      const known = resume?.epoch === epoch && resume.number === target.number &&
        natural(resume.seq) && resume.seq <= target.seq;
      cursors.set(target,known ? resume.seq : -1);
      target.subscribers.add(follower);
      if (known && resume.seq === target.seq) send(JSON.stringify(['u',target.number,target.seq,target.seq,[]]));
      else catchUp(target);
      return true;
    }
    const link = Object.freeze({
      subscribe,
      unsubscribe(name) { const target = scopes.get(name); if (target) follower.drop(target); },
      /** Names an installed view and which scope each of its aliases reads. */
      show(hash,bind) {
        check(views.has(hash),'Unknown store view');
        granted.add(hash);
        send(JSON.stringify(['v',hash,copy(bind,8192)]));
      },
      /** Apply allow() again, for example after an access change. */
      recheck() { for (const target of [...cursors.keys()]) if (allow(target.name) !== true) follower.drop(target); },
      drain() {
        blocked = false;
        for (const target of cursors.keys()) { if (blocked) break; catchUp(target); }
      },
      /** Requests from the client. False means it was not one we accept. */
      receive(text) {
        let m;
        try { m = JSON.parse(text); } catch { return false; }
        if (closed || !Array.isArray(m)) return false;
        if (m[0] === 'r') {
          for (const target of cursors.keys()) if (target.number === m[1]) {
            cursors.set(target,-1);
            catchUp(target);
            return true;
          }
          return false;
        }
        if (m[0] === 'o') return typeof m[1] === 'string' && subscribe(m[1],{epoch:m[2],seq:m[3],number:m[4]});
        if (m[0] === 'V' && granted.has(m[1])) { send(views.get(m[1])); return true; }
        return false;
      },
      close() {
        if (closed) return;
        closed = true;
        for (const target of cursors.keys()) target.subscribers.delete(follower);
        cursors.clear();
        connections.delete(link);
      },
      get blocked() { return blocked; },
    });
    connections.add(link);
    return link;
  }

  return Object.freeze({epoch,scope,view,connect,get counters() { return {...counters,connections:connections.size}; },
    close() { for (const link of [...connections]) link.close(); }});
}

/**
 * The client's copy. Nothing changes until a whole frame has been checked. On a
 * gap or a failed checksum it keeps the last good state, marks it stale and asks
 * again. Keep the same replica across a reconnect and send resume().
 */
export function createStoreReplica({send = () => {},onChange = () => {},views = new Map()} = {}) {
  const numbers = new Map(), names = new Map();
  let shown, later = [];
  const counters = {frames:0,snapshots:0,resyncs:0};

  function again(target) {
    if (target.stale) return;
    target.stale = true;
    counters.resyncs++;
    later.push(() => send(JSON.stringify(['r',target.number])));
  }
  const changed = name => later.push(() => onChange(name));
  const agrees = (data,sum) => sum === undefined || checksum(JSON.stringify(plain(data))) === sum;

  function snapshot([,number,name,epoch,seq,fields,state,sum]) {
    check(natural(number) && validId(name) && validId(epoch) && natural(seq) && Array.isArray(fields) &&
      fields.length <= MAX_FIELDS && Array.isArray(state) && state.length === fields.length);
    fields = prepareSchema(Object.fromEntries(fields.map(([field,kind,cap]) => [field,kind === 'list' ? {list:cap} : kind])));
    const data = state.map((v,i) => {
      const [,kind,cap] = fields[i];
      if (kind === 'value') return v;
      check(Array.isArray(v) && (kind !== 'list' || v.length <= cap));
      if (kind === 'list') return v.slice();
      for (const row of v) check(Array.isArray(row) && row.length === 2 && validId(row[0]) && record(row[1]));
      return new Map(v);
    });
    check(agrees(data,sum));
    const old = names.get(name);
    if (old && numbers.get(old.number) === old) numbers.delete(old.number);
    const target = {name,number,epoch,seq,fields,data,stale:false,read:reader(fields,data)};
    numbers.set(number,target);
    names.set(name,target);
    counters.snapshots++;
    changed(name);
  }
  function change(target,from,seq,ops,sum) {
    if (target.stale) return;
    if (from !== target.seq || !natural(seq) || seq < from) return again(target);
    // A removal in a merged change may name a row this copy never had.
    try { checkOps(target.fields,target.data,ops); } catch { return again(target); }
    if (sum === undefined) applyOps(target.fields,target.data,ops);
    else {
      // Stage checked frames only. Rows are immutable, but list and map
      // containers are mutated in place. Keep the reader's original array.
      const next = target.data.slice();
      for (const [f] of ops) {
        if (next[f] !== target.data[f]) continue;
        const kind = target.fields[f][1];
        if (kind === 'map') next[f] = new Map(next[f]);
        if (kind === 'list') next[f] = next[f].slice();
      }
      applyOps(target.fields,next,ops);
      if (!agrees(next,sum)) return again(target);
      for (let i = 0; i < next.length; i++) target.data[i] = next[i];
    }
    target.seq = seq;
    if (ops.length) changed(target.name);
  }
  function read(text) {
    let m;
    try {
      check(typeof text === 'string' && text.length <= 8*LIMIT);
      m = copy(JSON.parse(text),8*LIMIT);
      check(Array.isArray(m));
      counters.frames++;
      const target = numbers.get(m[1]);
      switch (m[0]) {
        case 's': snapshot(m); return true;
        case 'c': if (!target) return false; change(target,m[2]-1,m[2],m[3],m[4]); return !target.stale;
        case 'u': if (!target) return false; change(target,m[2],m[3],m[4],m[5]); return !target.stale;
        case 'x': if (!target) return false; numbers.delete(m[1]); names.delete(target.name); changed(target.name); return true;
        case 'v':
          check(typeof m[1] === 'string' && record(m[2]));
          shown = {hash:m[1],bind:m[2]};
          if (views.has(m[1])) changed(null); else later.push(() => send(JSON.stringify(['V',m[1]])));
          return true;
        case 'V': {
          const value = checkView(m[2]);
          check(viewHash(value) === m[1]);
          views.set(m[1],value);
          if (shown?.hash === m[1]) changed(null);
          return true;
        }
      }
    } catch { /* A bad frame leaves everything as it was. */ }
    return false;
  }
  // Callbacks run after the frame is settled. Their errors belong to the host.
  function receive(text) {
    const ok = read(text), run = later;
    later = [];
    for (const effect of run) effect();
    return ok;
  }
  return Object.freeze({
    receive,
    get: name => names.get(name)?.read,
    stale: name => names.get(name)?.stale ?? true,
    seq: name => names.get(name)?.seq,
    /** What to send first on a new connection, one request per scope. */
    resume: () => [...names.values()].map(t => JSON.stringify(t.stale ? ['o',t.name] : ['o',t.name,t.epoch,t.seq,t.number])),
    /** The view to draw and a lookup from its aliases to state, once both are here. */
    get view() {
      const value = shown && views.get(shown.hash);
      return value ? {value,read:alias => own(shown.bind,alias) ? names.get(shown.bind[alias])?.read : undefined} : undefined;
    },
    get counters() { return {...counters}; },
  });
}

export {checkView, drawStoreView, viewHash} from './view.js';
export {frameStore, storeFrames} from './wire.js';
export {createStoreActions, createStoreSelector, createStorePrediction} from './actions.js';

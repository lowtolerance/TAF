import {copy} from './game-data.js';

// Transport-independent replication for an authenticated player or spectator.
// Only the host chooses what a recipient may observe.
const valid=n=>Number.isSafeInteger(n) && n>=0;
const positive=n=>valid(n) && n>0;
const maxEntities=4096;
const snapshotLimit=1024*1024;
const text=new TextEncoder();
let nextStream=0;

function check(ok) {
  if (!ok) throw TypeError('Invalid game replication data');
}
function bound(capacity,limit) {
  if (!positive(capacity) || capacity>limit) throw RangeError('Invalid game replication capacity');
}

function fields(record,keys) {
  check(record && typeof record==='object' && !Array.isArray(record) &&
    Object.keys(record).every(k=>keys.includes(k)));
}
function entity(e) {
  check(positive(e.id) && Number.isFinite(e.x) && Number.isFinite(e.y) &&
    (e.z===undefined || Number.isFinite(e.z)));
}
function same(a,b) {
  if (a===b) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object' ||
    Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && same(a[k],b[k]));
}
function sameAttributes(a,b) {
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) &&
    (k==='x' || k==='y' || k==='z' || same(a[k],b[k])));
}
function index(entities,include) {
  check(Array.isArray(entities) && entities.length<=maxEntities);
  const map=new Map(),seen=new Set();
  for (const row of entities) {
    entity(row);
    check(!seen.has(row.id));
    seen.add(row.id);
    const visible=include ? include(row) : true;
    check(typeof visible==='boolean');
    if (visible) map.set(row.id,row);
  }
  return map;
}
function keep(history,revision,map,capacity) {
  history.set(revision,map);
  if (history.size>capacity) history.delete(history.keys().next().value);
}
function validStream(id) {
  return typeof id==='string' && id.length>=1 && id.length<=128;
}

const maxShared=16;
function changes(current,previous,cache) {
  // Equal revision numbers on two links can refer to different visible sets
  // or different ticks. Compare both actual projections by identity.
  const hit=cache?.find(entry=>entry.current===current && entry.previous===previous);
  if (hit) return hit.patch;
  const entities=[],moves=[],removed=[];
  for (const [id,row] of current) {
    const old=previous?.get(id);
    if (!old || !sameAttributes(row,old)) entities.push(row);
    else if (old.x!==row.x || old.y!==row.y || old.z!==row.z)
      moves.push(Object.freeze(row.z===undefined ? [id,row.x,row.y] : [id,row.x,row.y,row.z]));
  }
  if (previous) for (const id of previous.keys()) if (!current.has(id)) removed.push(id);
  const patch=Object.freeze({entities:Object.freeze(entities),moves:Object.freeze(moves),removed:Object.freeze(removed)});
  if (cache) {
    if (cache.length===maxShared) cache.shift();
    cache.push({current,previous,patch});
  }
  return patch;
}

// Publish from the last ACK that is still in the window. A missing ACK
// never turns an unconfirmed packet into a dependency of its successor.
function sender({capacity=16,streamId='game-'+(++nextStream)},project) {
  bound(capacity,64);
  check(validStream(streamId));
  const history=new Map();
  let revision=0,accepted=0,tick=0,publishing=false;

  function publish(snapshot,include) {
    check(!publishing && (include===undefined || typeof include==='function'));
    check(positive(revision+1));
    publishing=true;
    try {
      const view=project(snapshot,include,tick);
      const previous=history.get(accepted);
      const patch=changes(view.current,previous,view.cache);
      tick=view.tick;
      keep(history,++revision,view.current,capacity);
      return Object.freeze({streamId,revision,tick,base:previous ? accepted : 0,...patch,meta:view.meta});
    } finally { publishing=false; }
  }

  function ack(number) {
    if (publishing || !positive(number) || number<=accepted || !history.has(number)) return false;
    accepted=number;
    return true;
  }
  function reset() {
    check(!publishing);
    history.clear();
    accepted=0;
  }
  return Object.freeze({streamId,publish,ack,reset,get revision(){return revision;}});
}

export function createGameStream(options={}) {
  return sender(options,(snapshot,include,tick)=>{
    const view=copy(snapshot);
    fields(view,['tick','entities','meta']);
    check(valid(view.tick) && view.tick>=tick);
    const current=index(view.entities,include);
    // An omitted metadata field becomes an explicit null on the wire.
    if (view.meta===undefined) check(text.encode(JSON.stringify({...view,meta:null})).length<=snapshotLimit);
    return {tick:view.tick,current,meta:view.meta??null};
  });
}

// Internal to createGameServer. Only the room's validated, deeply frozen
// timeline can lend rows to the cache. Custom streams always copy their input.
export function createRoomStreams(include,describe) {
  const frames=new Map();
  function project(state,viewer) {
    let frame=frames.get(state);
    if (!frame) {
      // Replacing null in the full snapshot leaves this many UTF-8 bytes
      // for the viewer's metadata, before any interest filtering.
      const limit=describe ? snapshotLimit+4-text.encode(JSON.stringify({...state,meta:null})).length : 0;
      frame={views:new Map(),patches:[],limit};
      frames.set(state,frame);
    }
    const meta=describe ? copy(describe(viewer,state),frame.limit,31) : state.meta;
    // Policies can change even between reads of the same tick. The exact
    // ordered IDs identify a projection only within this immutable snapshot.
    const rows=include ? state.entities.filter(row=>include(viewer,row,state)===true) : state.entities;
    const key=include ? rows.map(row=>row.id).join(',') : '';
    let current=frame.views.get(key);
    if (!current) {
      current=new Map();
      for (const row of rows) current.set(row.id,row);
      keep(frame.views,key,current,maxShared);
    }
    return {tick:state.tick,current,meta,cache:frame.patches};
  }
  return {
    open:viewer=>sender({},state=>project(state,viewer)),
    clear:()=>frames.clear(),
  };
}

function applyChanges(base,{entities,moves,removed}) {
  const rows=index(entities);
  check(Array.isArray(moves) && moves.length+rows.size<=maxEntities &&
    Array.isArray(removed) && removed.length<=maxEntities);
  const result=new Map(base);
  for (const id of removed) check(positive(id) && !rows.has(id) && result.delete(id));
  for (const move of moves) {
    check(Array.isArray(move) && (move.length===3 || move.length===4));
    const [id,x,y,z]=move, old=result.get(id);
    check(old && !rows.has(id) && (old.z===undefined)===(z===undefined));
    const row=z===undefined ? {...old,x,y} : {...old,x,y,z};
    entity(row);
    rows.set(id,row);
  }
  for (const [id,row] of rows) result.set(id,row);
  check(result.size<=maxEntities);
  return [...result.values()].sort((a,b)=>a.id-b.id);
}

export function createGameReplica({capacity=16,streamId}={}) {
  bound(capacity,64);
  check(streamId===undefined || validStream(streamId));
  const history=new Map();
  let revision=0, state=null, previous;
  function apply(value) {
    try {
      const p=copy(value,snapshotLimit+128*1024);
      fields(p,['streamId','revision','tick','base','entities','moves','removed','meta']);
      check(validStream(p.streamId) && (streamId===undefined || streamId===p.streamId) &&
        positive(p.revision) && p.revision>revision && valid(p.tick) && p.tick>=(state?.tick??0) &&
        valid(p.base) && p.base<p.revision && (!p.base || history.has(p.base)));
      const entities=applyChanges(history.get(p.base),p);
      // Bound the reconstructed state as well as the patch. Many individually
      // small additions must never build a snapshot larger than a keyframe.
      const snapshot=copy({tick:p.tick,entities,meta:p.meta});
      const rows=new Map(snapshot.entities.map(e=>[e.id,e]));
      previous=history.get(revision);
      state=snapshot;
      streamId=p.streamId;
      revision=p.revision;
      keep(history,revision,rows,capacity);
      return true;
    } catch { return false; }
  }
  function interpolate(alpha) {
    check(Number.isFinite(alpha) && alpha>=0 && alpha<=1);
    if (!previous || alpha===1) return state;
    const blend=(a,b)=>a*(1-alpha)+b*alpha;
    const entities=state.entities.map(row=>{
      const old=previous.get(row.id);
      if (!old) return row;
      const next={...row,x:blend(old.x,row.x),y:blend(old.y,row.y)};
      if (old.z!==undefined && row.z!==undefined) next.z=blend(old.z,row.z);
      return Object.freeze(next);
    });
    return Object.freeze({...state,entities:Object.freeze(entities)});
  }
  // Keep the high-water mark and stream binding so delayed packets cannot
  // replace a newer frame after a reconnect.
  function reset() { history.clear(); previous=undefined; state=null; }
  return Object.freeze({apply,interpolate,reset,get state(){return state;},get revision(){return revision;}});
}

// A deterministic local reducer can run several times for one command.
// Reconciliation commits only after the complete unconfirmed tail succeeds.
export function createPredictor({initial,step,capacity=64,sequence=0}) {
  bound(capacity,1024);
  check(valid(sequence) && typeof step==='function');
  let state=copy(initial),ack=sequence,tail=[],busy=false;
  function advance(from,entry) {
    busy=true;
    try { return copy(step(from,entry.input,entry.sequence)); }
    finally { busy=false; }
  }
  function predict(number,input) {
    if (busy || !positive(number) || number<=sequence || tail.length>=capacity) return false;
    const entry={sequence:number,input:copy(input,4096)};
    state=advance(state,entry);
    tail.push(entry);
    sequence=number;
    return true;
  }
  function reconcile(number,authoritative) {
    if (busy || !valid(number) || number<ack || number>sequence ||
        (number!==ack && !tail.some(entry=>entry.sequence===number))) return false;
    const pending=tail.filter(entry=>entry.sequence>number);
    const next=pending.reduce(advance,copy(authoritative));
    ack=number;
    tail=pending;
    state=next;
    return true;
  }
  return Object.freeze({predict,reconcile,get state(){return state;},get pending(){return tail.length;}});
}

// Bidirectional lanes have independent counters. Reliable frames retransmit
// the entire outstanding prefix. Disposable frames are consumed by flush().
export function createGameChannel({capacity=32}={}) {
  bound(capacity,64);
  let reliable=[],disposable=[];
  let sequence=0,transient=0,flushed=0,ack=0,seen=0;

  function send(value,{reliable:ordered=true}={}) {
    check(typeof ordered==='boolean');
    if (ordered && reliable.length>=capacity) return 0;
    const payload=copy(value,4096);
    const number=(ordered ? sequence : transient)+1;
    check(positive(number));
    const entry=Object.freeze({sequence:number,payload});
    if (ordered) {
      sequence=number;
      reliable.push(entry);
    } else {
      transient=number;
      if (disposable.length===capacity) disposable.shift();
      disposable.push(entry);
    }
    return number;
  }
  function flush() {
    const packet=Object.freeze({ack,reliable:Object.freeze(reliable.slice()),disposable:Object.freeze(disposable)});
    flushed=sequence;
    disposable=[];
    return packet;
  }
  function receive(value) {
    try {
      const packet=copy(value,2*capacity*4160+128,35);
      fields(packet,['ack','reliable','disposable']);
      check(valid(packet.ack) && packet.ack<=flushed);
      const delivered=[];
      function consume(entries,watermark,ordered) {
        check(Array.isArray(entries) && entries.length<=capacity);
        let last=0;
        for (const entry of entries) {
          fields(entry,['sequence','payload']);
          const n=entry.sequence;
          check(positive(n) && n>last && (last===0 || !ordered || n===last+1));
          last=n;
          const payload=copy(entry.payload,4096);
          if (n<=watermark) continue;
          check(!ordered || n===watermark+1);
          delivered.push(payload);
          watermark=n;
        }
        return watermark;
      }
      const accepted=consume(packet.reliable,ack,true);
      const latest=consume(packet.disposable,seen,false);
      reliable=reliable.filter(entry=>entry.sequence>packet.ack);
      ack=accepted;
      seen=latest;
      return Object.freeze(delivered);
    } catch { return null; }
  }
  return Object.freeze({send,flush,receive,get pending(){return reliable.length;}});
}

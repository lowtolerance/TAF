import {randomUUID} from 'node:crypto';
import {readPhysicsSnapshot, diffPhysicsSnapshots, applyPhysicsDelta} from './snapshot.js';

// Copy JSON data without invoking toJSON or retaining application references.
// Bound nested metadata separately from the number of retained simulation ticks.
function copyMeta(value, depth = 0) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (Number.isFinite(value)) return value || 0;
  if (depth < 64 && typeof value === 'object') {
    if (Array.isArray(value)) return Object.freeze(Array.from(value, item => copyMeta(item,depth+1)));
    const proto = Object.getPrototypeOf(value);
    if (proto === null || proto === Object.prototype) {
      // Avoid two temporary arrays and a pair per property per viewer.
      const copy = {};
      for (const key of Object.keys(value)) {
        const item = copyMeta(value[key],depth+1);
        if (key==='__proto__') Object.defineProperty(copy,key,{value:item,enumerable:true});
        else copy[key]=item;
      }
      return Object.freeze(copy);
    }
  }
  throw TypeError('Expected JSON physics metadata with at most 64 levels');
}

const validSequence = n => Number.isSafeInteger(n) && n >= 0;
// Most viewers acknowledge one of the same few captures. Bound the temporary
// deltas independently of replay capacity, even if every viewer has a different ACK.
const maxDeltas = 16;
export function createPhysicsStream({capacity = 240} = {}) {
  if (!validSequence(capacity) || capacity < 1 || capacity > 4096)
    throw RangeError('Expected physics stream capacity from 1 to 4096');
  const streamId = randomUUID(), history = new Map();
  const deltas = new Map();
  let latest = null, full = null;
  function push(snapshot, meta = null) {
    const sequence = (latest?.sequence ?? 0) + 1;
    const frame = Object.freeze({sequence,snapshot:readPhysicsSnapshot(snapshot),meta:copyMeta(meta)});
    // Invalidate only on a successful push, including a paused edit or world swap.
    deltas.clear();
    full = null;
    latest = frame;
    history.set(sequence,frame);
    history.delete(sequence-capacity);
    return frame;
  }
  function packet(afterSequence = 0) {
    if (!validSequence(afterSequence)) throw RangeError('Invalid physics sequence');
    if (!latest || afterSequence >= latest.sequence) return null;
    const cached = deltas.get(afterSequence);
    if (cached) return cached;
    const {sequence,snapshot,meta} = latest;
    const base = history.get(afterSequence)?.snapshot;
    // Acknowledgements are independent per recipient. The last sent frame
    // may have been dropped or rejected, so never assume it was applied.
    if (base && base.worldId === snapshot.worldId && snapshot.revision > base.revision) {
      const delta = diffPhysicsSnapshots(base,snapshot);
      const packet = Object.freeze({kind:'delta',streamId,sequence,meta,baseSequence:afterSequence,delta});
      if (deltas.size === maxDeltas) deltas.delete(deltas.keys().next().value);
      deltas.set(afterSequence,packet);
      return packet;
    }
    return full ??= Object.freeze({kind:'full',streamId,sequence,meta,snapshot});
  }
  return Object.freeze({push,packet,frames:() => Object.freeze([...history.values()])});
}

export function createPhysicsReplica() {
  let streamId, current = null;
  function receive(packet) {
    if (!packet) return false;
    try {
      const {kind,streamId:source,sequence,baseSequence} = packet;
      if (!validSequence(sequence) || sequence <= (current?.sequence ?? 0) ||
        typeof source !== 'string' || !source || source.length > 128 || (current && source !== streamId)) return false;
      let snapshot;
      if (kind === 'full') snapshot = readPhysicsSnapshot(packet.snapshot);
      else if (kind === 'delta' && current && baseSequence === current.sequence)
        snapshot = applyPhysicsDelta(current.snapshot,packet.delta);
      else return false;
      // Commit only after all fields pass validation. Rejection leaves the
      // previous frame intact, including its acknowledgement and metadata.
      current = Object.freeze({sequence,snapshot,meta:copyMeta(packet.meta)});
      streamId = source;
      return true;
    } catch {
      return false;
    }
  }
  return Object.freeze({receive,get current(){return current;},get sequence(){return current?.sequence ?? 0;}});
}

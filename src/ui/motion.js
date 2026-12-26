import { createTimeline } from './timeline.js';
import { isTransition } from './transition-kind.js';
import { applyMotion } from './motion-layout.js';

function checkMode(mode) {
  if (!['full','reduced','off'].includes(mode)) throw RangeError('Invalid motion mode');
  return mode;
}

// One registry for both JSX and play(). Only the owning view can schedule
// a redraw. Players never read input, retain screen buffers or start timers.
export function viewMotion({mode = 'full', fps = 20, maxTracks = 64, maxCompositeCells = 262144} = {}, clock, wake, output) {
  checkMode(mode);
  if (output?.plain) mode = 'off';
  if (!Number.isInteger(fps) || fps < 1 || fps > 60 ||
      !Number.isInteger(maxTracks) || maxTracks < 1 || maxTracks > 64 ||
      !Number.isInteger(maxCompositeCells) || maxCompositeCells < 0 || maxCompositeCells > 262144)
    throw RangeError('Invalid motion budget');
  let entries = new Map(), disposed = false, deadline = Infinity;
  let frameTime, suspended, elapsed = 0, pending = [];
  const budget = {cells:0,cuts:0};
  const cadence = () => Math.min(fps,output?.fps() ?? fps);
  const now = () => frameTime ?? (suspended ?? clock.time()) - elapsed;

  function request() {
    if (!disposed && frameTime === undefined) {
      deadline = -Infinity;
      wake?.();
    }
  }

  function make(spec, props, declared) {
    if (props.onMarker != null && typeof props.onMarker !== 'function')
      throw TypeError('Expected a synchronous marker callback');
    if (props.revision !== undefined && typeof props.revision !== 'string' &&
        !Number.isFinite(props.revision)) throw TypeError('Invalid timeline revision');
    const entry = {id:spec.id, revision:props.revision, declared, onMarker:props.onMarker, pausedMs:0};
    entry.player = createTimeline(spec, {
      now:() => (entry.hiddenAt ?? now()) - entry.pausedMs,
      onChange:() => { if (entries.get(entry.id) === entry) request(); },
      onMarker:name => {
        if (entry.onMarker && pending.length < 16) pending.push({entry,name});
      },
    });
    entry.count = spec.tracks.length;
    entry.targets = [...new Set(spec.tracks.map(t => t.target))];
    entry.channels = new Set(spec.tracks.map(t => JSON.stringify([t.target,t.property ?? 'transition'])));
    if (mode !== 'full') {
      entry.static = true;
      entry.player.finish();
    }
    return entry;
  }

  // Validate the complete replacement before retiring any live owner.
  function commit(next) {
    let count = 0;
    const channels = new Set();
    for (const entry of next.values()) {
      if ((count += entry.count) > maxTracks) throw RangeError('Motion track budget exceeded');
      if (entry.player.status === 'cancelled') continue;
      for (const channel of entry.channels) {
        if (channels.has(channel)) throw RangeError('Conflicting timeline targets');
        channels.add(channel);
      }
    }
    const old = entries;
    entries = next;
    for (const [id, entry] of old) {
      const replacement = next.get(id);
      if (replacement === entry) continue;
      // Several requests can arrive before one coalesced draw. An undrawn
      // replacement must forward the original blend, never a pending scene.
      if (replacement && entry.player.status !== 'cancelled') {
        const previous = entry.sampled ? entry.last : entry.previous;
        if (previous) for (const id of previous.keys())
          if (!replacement.targets.includes(id)) previous.delete(id);
        replacement.previous = previous;
      }
      entry.previous = entry.last = entry.onMarker = undefined;
      entry.player.cancel();
    }
  }

  function reconcile(declarations, mounted) {
    const next = new Map();
    for (const [id,entry] of entries) {
      if (!entry.declared && entry.player.status !== 'cancelled' &&
          entry.targets.every(target => mounted.has(target))) next.set(id,entry);
    }
    let count = 0;
    for (const entry of next.values()) count += entry.count;
    for (const {props, ids} of declarations) {
      const {spec, revision} = props;
      if (next.has(spec.id)) throw RangeError('Duplicate timeline: '+spec.id);
      if ((count += spec.tracks.length) > maxTracks) throw RangeError('Motion track budget exceeded');
      const previous = entries.get(spec.id);
      const entry = previous?.declared && previous.revision === revision
        ? previous : make(spec,props,true);
      for (const target of entry.targets) {
        if (!ids.has(target)) throw RangeError('Missing timeline target in subtree: '+target);
      }
      if (props.onMarker != null && typeof props.onMarker !== 'function')
        throw TypeError('Expected a synchronous marker callback');
      entry.onMarker = props.onMarker;
      next.set(spec.id,entry);
    }
    commit(next);
  }

  function sample(frame, declarations, mounted, focused) {
    deadline = Infinity;
    budget.cells = budget.cuts = 0;
    if (disposed || (!declarations.length && !entries.size)) return;
    frameTime = now();
    try {
      reconcile(declarations,mounted);
      if (mode !== 'full') return;
      const effects = new Map();
      const {left,right,top,bottom} = frame.root;
      const limit = Math.min(maxCompositeCells,Math.max(0,right-left)*Math.max(0,bottom-top));
      let held = 0;
      for (const entry of entries.values()) {
        if (entry.static) continue;
        entry.sampled = true;
        entry.last = undefined;
        // Bound carry-over even across staggered interruptions and resizes.
        if (entry.previous) for (const [key,snapshot] of entry.previous) {
          if (!mounted.get(key)?.props.continueTransition) {
            entry.previous.delete(key);
            continue;
          }
          const size = snapshot.cols*snapshot.rows;
          if (held+size > limit) {
            entry.previous.delete(key);
            (entry.cuts ??= new Set()).add(key);
          } else held += size;
        }
        if (!entry.targets.some(id => mounted.get(id)?.visible)) {
          entry.hiddenAt ??= frameTime;
          continue;
        }
        if (entry.hiddenAt !== undefined) {
          entry.pausedMs += frameTime - entry.hiddenAt;
          entry.hiddenAt = undefined;
        }
        for (const {target,property,value} of entry.player.sample(frameTime-entry.pausedMs)) {
          if (!effects.has(target)) effects.set(target,{});
          const effect = effects.get(target);
          effect[property] = value;
          if (isTransition(property)) {
            effect.owner = entry;
            effect.transition = property;
          }
        }
        if (['finished','cancelled'].includes(entry.player.status)) entry.previous = undefined;
        const delay = entry.player.nextUpdateIn(cadence());
        if (delay !== undefined) deadline = Math.min(deadline,frameTime+delay);
      }
      if (effects.size) applyMotion(frame,effects,focused,budget,limit);
    } finally { frameTime = undefined; }
  }

  function notify() {
    if (!pending.length) return;
    const batch = pending;
    pending = [];
    for (const {entry,name} of batch) {
      if (mode !== 'full' || entries.get(entry.id) !== entry || entry.player.status === 'cancelled') continue;
      const result = entry.onMarker?.(name);
      if (typeof result?.then === 'function') {
        Promise.resolve(result).catch(() => {});
        throw TypeError('Timeline marker callbacks must be synchronous');
      }
    }
  }

  function nextUpdateIn() {
    if (disposed || suspended !== undefined || deadline === Infinity) return;
    if (deadline === -Infinity) return 1;
    return Math.min(0x7fffffff,Math.max(1,Math.ceil(deadline-now()+clock.remaining())));
  }

  function suspend() { suspended ??= clock.time(); }
  function resume() {
    if (suspended === undefined) return;
    elapsed += clock.time()-suspended;
    suspended = undefined;
    request();
  }

  const api = Object.freeze({
    stats() { return {...budget}; },
    get mode() { return mode; },
    get fps() { return cadence(); },
    get(id) { return entries.get(id)?.player; },
    play(spec, options = {}) {
      if (disposed) throw Error('Motion controller disposed');
      const old = entries.get(spec.id);
      if (old?.declared) throw RangeError('Timeline is owned by JSX: '+spec.id);
      const entry = make(spec,options,false);
      commit(new Map(entries).set(spec.id,entry));
      request();
      return entry.player;
    },
    remove(id) {
      const entry = entries.get(id);
      if (!entry || entry.declared) return false;
      entries.delete(id);
      entry.previous = entry.last = entry.onMarker = undefined;
      entry.player.cancel();
      request();
      return true;
    },
    setMode(value) {
      if (disposed || mode === checkMode(value) || output?.plain) return;
      mode = value;
      if (mode !== 'full') {
        pending = [];
        for (const entry of entries.values()) {
          entry.last = entry.previous = undefined;
          entry.static = true;
          entry.player.finish();
        }
      }
      request();
    },
    dispose() {
      disposed = true;
      pending = [];
      commit(new Map());
    },
  });
  return {api,sample,notify,nextUpdateIn,suspend,resume};
}

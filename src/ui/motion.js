import { createTimeline } from './timeline.js';
import { isTransition } from './transition-kind.js';
import { cueBinding } from './motion-audio.js';
import { applyMotion } from './motion-layout.js';

function checkMode(mode) {
  if (!['full','reduced','off'].includes(mode)) throw RangeError('Invalid motion mode');
  return mode;
}

// One registry for both JSX and play(). Only the owning view can schedule
// a redraw. Players never read input, retain screen buffers or start timers.
export function viewMotion({mode = 'full', fps = 20, profile = false, maxTracks = 64, maxCompositeCells = 262144} = {}, clock, wake, output) {
  checkMode(mode);
  const profiling = profile === true || !!output?.onInspect;
  if (output?.plain) mode = 'off';
  if (output?.reduced && mode === 'full') mode = 'reduced';
  if (!Number.isInteger(fps) || fps < 1 || fps > 60 ||
      !Number.isInteger(maxTracks) || maxTracks < 1 || maxTracks > 64 ||
      !Number.isInteger(maxCompositeCells) || maxCompositeCells < 0 || maxCompositeCells > 262144)
    throw RangeError('Invalid motion budget');
  let entries = new Map(), disposed = false, deadline = Infinity;
  let frameTime, suspended, elapsed = 0, pending = [], transitioning = false;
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
    if (props.revision !== undefined && typeof props.revision !== 'string' &&
        !Number.isFinite(props.revision)) throw TypeError('Invalid timeline revision');
    const entry = {id:spec.id, revision:props.revision, declared, onMarker:props.onMarker,
      onCue:props.onCue, pausedMs:0, skipped:0, overflow:0, costs:[], cueRevision:0,
      sound:cueBinding(props.cues,props.audio)};
    entry.player = createTimeline(spec, {
      now:() => (entry.hiddenAt ?? now()) - entry.pausedMs,
      onChange:() => { if (entries.get(entry.id) === entry) request(); },
      onCue:cue => {
        if (!entry.onMarker && !entry.onCue && !entry.sound?.has(cue.name)) return;
        if (pending.length < 16) pending.push({entry,cue,revision:entry.cueRevision,epoch:entry.sound?.generation});
        else entry.overflow++;
      },
      onControl:command => {
        entry.lastTime = undefined;
        if (command !== 'resume') {
          entry.cueRevision++;
          entry.sound?.stop();
        }
      },
      onSampleCost:profiling ? (index,ms) => { entry.costs[index] = ms; } : undefined,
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

  function retire(entry) {
    entry.sound?.stop();
    entry.previous = entry.last = entry.onMarker = entry.onCue = entry.sound = undefined;
    entry.player.cancel();
  }

  function checkHooks(props) {
    for (const hook of [props.onMarker,props.onCue]) {
      if (hook != null && typeof hook !== 'function') throw TypeError('Expected a synchronous marker callback');
    }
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
      retire(entry);
    }
  }

  function validateTargets(entry, ids) {
    for (const target of entry.targets) {
      if (!ids.has(target)) throw RangeError('Missing timeline target in subtree: '+target);
    }
  }

  function bind(entry, props) {
    entry.onMarker = props.onMarker;
    entry.onCue = props.onCue;
    entry.sound?.bind(props.audio);
  }

  function reconcile(declarations, mounted) {
    // A single unchanged JSX owner has no new channels to arbitrate or
    // old players to retire. Validate the new subtree before rebinding.
    if (entries.size === 1 && declarations.length === 1) {
      const {props, ids} = declarations[0];
      const entry = entries.get(props.spec.id);
      if (entry?.declared && entry.revision === props.revision) {
        checkHooks(props);
        if (props.spec.tracks.length > maxTracks) throw RangeError('Motion track budget exceeded');
        validateTargets(entry, ids);
        bind(entry, props);
        return;
      }
    }
    const next = new Map();
    for (const [id,entry] of entries) {
      if (!entry.declared && entry.player.status !== 'cancelled' &&
          entry.targets.every(target => mounted.has(target))) next.set(id,entry);
    }
    let count = 0;
    for (const entry of next.values()) count += entry.count;
    for (const {props, ids} of declarations) {
      checkHooks(props);
      const {spec, revision} = props;
      if (next.has(spec.id)) throw RangeError('Duplicate timeline: '+spec.id);
      if ((count += spec.tracks.length) > maxTracks) throw RangeError('Motion track budget exceeded');
      const previous = entries.get(spec.id);
      const entry = previous?.declared && previous.revision === revision
        ? previous : make(spec,props,true);
      validateTargets(entry, ids);
      next.set(spec.id,entry);
    }
    commit(next);
    // Update live callbacks only after the entire new tree was accepted.
    for (const {props} of declarations) bind(entries.get(props.spec.id), props);
  }

  function sample(frame, declarations, mounted, focused) {
    deadline = Infinity;
    budget.cells = budget.cuts = 0;
    transitioning = false;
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
          if (entry.hiddenAt === undefined) entry.sound?.stop();
          entry.lastTime = undefined;
          entry.hiddenAt ??= frameTime;
          continue;
        }
        if (entry.hiddenAt !== undefined) {
          entry.pausedMs += frameTime - entry.hiddenAt;
          entry.hiddenAt = undefined;
        }
        const playing = entry.player.status === 'playing';
        const samples = entry.player.sample(frameTime-entry.pausedMs);
        if (playing && entry.lastTime !== undefined)
          entry.skipped += Math.max(0,Math.floor((frameTime-entry.lastTime)*cadence()/1000)-1);
        entry.lastTime = playing ? frameTime : undefined;
        if (playing && entry.player.status === 'finished') {
          // Retire sustained sounds. An on-time final accent may still be
          // dispatched below, after paint, and stays owned until unmount.
          entry.sound?.stop(false);
        }
        for (const {target,property,value,seed} of samples) {
          if (!effects.has(target)) effects.set(target,{});
          const effect = effects.get(target);
          effect[property] = value;
          if (isTransition(property)) {
            // Other channels can continue long after a reveal is complete.
            if (output?.preview && value < 1 && mounted.get(target)?.visible &&
                ['playing','paused'].includes(entry.player.status)) transitioning = true;
            effect.owner = entry;
            effect.seed = seed;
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
    for (const {entry,cue,revision,epoch} of batch) {
      if (mode !== 'full' || entries.get(entry.id) !== entry || entry.player.status === 'cancelled') continue;
      entry.sound?.deliver(cue,epoch,output?.blocked());
      call(entry.onMarker,cue.name);
      if (entries.get(entry.id) === entry && entry.player.status !== 'cancelled' &&
          entry.cueRevision === revision && mode === 'full') call(entry.onCue,cue);
    }
    function call(fn,arg) {
      const result = fn?.(arg);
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

  function suspend() {
    suspended ??= clock.time();
    for (const entry of entries.values()) entry.sound?.stop();
  }
  function resume() {
    if (suspended === undefined) return;
    elapsed += clock.time()-suspended;
    suspended = undefined;
    request();
  }

  const api = Object.freeze({
    stats() { return {...budget}; },
    inspect() {
      return Array.from(entries.values(), ({player:p, count, skipped, costs, overflow, sound, hiddenAt}) => ({
        status:p.status, tracks:count, positionMs:p.positionMs, durationMs:p.durationMs,
        hidden:hiddenAt !== undefined, skippedFrames:skipped, skippedMarkers:p.skippedMarkers+overflow,
        channelMs:costs.slice(), audio:sound?.stats(),
      }));
    },
    get mode() { return mode; },
    get fps() { return cadence(); },
    get(id) { return entries.get(id)?.player; },
    play(spec, options = {}) {
      if (disposed) throw Error('Motion controller disposed');
      checkHooks(options);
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
      retire(entry);
      request();
      return true;
    },
    setMode(value) {
      if (output?.reduced && value === 'full') value = 'reduced';
      if (disposed || mode === checkMode(value) || output?.plain) return;
      mode = value;
      if (mode !== 'full') {
        pending = [];
        for (const entry of entries.values()) {
          entry.last = entry.previous = undefined;
          entry.sound?.stop();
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
  // Private loopback preview bridge. Neither app ids nor handles cross
  // the worker boundary. A stale command cannot address a new owner.
  function controls() {
    return Array.from(entries.values(), entry => ({
      player:entry.player,
      command(action,ms) {
        const p = entry.player;
        if (mode !== 'full' || suspended !== undefined || entry.hiddenAt !== undefined ||
            entries.get(entry.id) !== entry || !['playing','paused'].includes(p.status)) return;
        if (action === 'play') return p.resume();
        if (action === 'pause') return p.pause();
        p.pause();
        const current = p.positionMs === p.totalMs ? p.totalMs-p.durationMs : p.positionMs;
        const pass = Math.max(0,Math.floor(current/p.durationMs)*p.durationMs);
        const to = action === 'seek' ? pass+Math.min(ms,p.durationMs)
          : p.positionMs+(action === 'back' ? -1 : 1)*1000/cadence();
        p.seek(Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,p.totalMs,to)));
      },
    }));
  }
  return {api,sample,notify,nextUpdateIn,suspend,resume,controls,
    get transitioning() { return transitioning || suspended !== undefined; }};
}

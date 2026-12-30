import { isRGB, lerpColor } from '../term/screen.js';
import { checkStyle } from './theme.js';
import { checkSeed, isTransition } from './transition-kind.js';

const easings = new Map([
  ['linear', t => t],
  ['easeIn', t => t*t],
  ['easeOut', t => t*(2-t)],
  ['easeInOut', t => t < 0.5 ? 2*t*t : 1-2*(1-t)**2],
  ['easeInCubic', t => t*t*t],
  ['easeOutCubic', t => 1-(1-t)**3],
  ['easeInOutCubic', t => t < 0.5 ? 4*t*t*t : 1-4*(1-t)**3],
  ['easeInOutSine', t => 0.5+Math.sin(Math.PI*(t-0.5))/2],
  ['hold', t => t < 1 ? 0 : 1],
]);

export function ease(name, progress) {
  const fn = easings.get(name);
  if (!fn || !Number.isFinite(progress) || progress < 0 || progress > 1)
    throw RangeError('Expected a known easing and progress in [0,1]');
  return fn(progress);
}

function validTime(ms) {
  return Number.isInteger(ms) && ms >= 0 && ms <= 0x7fffffff;
}

function validName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 256;
}

function tween(property, a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (property === 'fg' || property === 'bg')
    return isRGB(a) && isRGB(b) ? lerpColor(a,b,t) : a;
  if (property === 'frame')
    return a + Math.sign(b-a)*Math.floor((Math.abs(b-a)+1)*t);
  return Math.round(a+(b-a)*t) || 0;
}

function compileTrack({target, atMs=0, durationMs, easing='linear', property, transition, seed, from, to, keyframes}) {
  const end = atMs + durationMs, ease = easings.get(easing);
  if (!validName(target) || !validTime(atMs) || !validTime(durationMs) || !validTime(end) || !ease)
    throw RangeError('Invalid timeline track');
  if (seed !== undefined) {
    if (transition !== 'dissolve') throw TypeError('Only dissolve supports seed');
    checkSeed(seed);
  }
  if (transition !== undefined) {
    if (!isTransition(transition) || [property,from,to,keyframes].some(v=>v !== undefined))
      throw TypeError('Invalid transition');
    return {target, atMs, end, property:transition, channel:'transition', seed,
      value:ms => ms < atMs ? 0 : ms >= end || transition === 'cut' ? 1 : ease((ms-atMs)/durationMs)};
  }
  if (!['x','y','fg','bg','frame'].includes(property)) throw TypeError('Invalid animation property');
  if (keyframes !== undefined && (from !== undefined || to !== undefined || !Array.isArray(keyframes) ||
      keyframes.length < 2 || keyframes.length > 128)) throw TypeError('Invalid keyframes');
  const points = keyframes ?? [{atMs:0,value:from},{atMs:durationMs,value:to}];
  const keys = [];
  for (const {atMs:time, value, easing:segment=easing} of points) {
    if (!validTime(time) || (keyframes && keys.length && time <= keys.at(-1).time))
      throw RangeError('Expected increasing keyframe times');
    if (property === 'fg' || property === 'bg') checkStyle(value, -1, 0);
    else if (!Number.isSafeInteger(value) || Math.abs(value) > 0x7fffffff || (property === 'frame' && value < 0))
      throw RangeError('Invalid animation value');
    const interpolate = easings.get(segment);
    if (!interpolate) throw RangeError('Invalid keyframe easing');
    keys.push({time,value,interpolate});
  }
  if (keys[0].time !== 0 || keys.at(-1).time !== durationMs)
    throw RangeError('Keyframes must cover the track duration');
  return {target, atMs, end, property, channel:property, value(ms) {
    if (ms < atMs) return keys[0].value;
    if (ms >= end) return keys.at(-1).value;
    const t = ms-atMs;
    const index = keys.findIndex(k => k.time > t);
    const a = keys[index-1], b = keys[index];
    return tween(property, a.value, b.value, a.interpolate((t-a.time)/(b.time-a.time)));
  }};
}

// Compile once. Each target channel holds its nearest endpoint between tracks.
// All transition types use the same channel so two reveals cannot race.
function compile({id,tracks,repeat=0,loop=false,markers=[]}) {
  if (!validName(id) || !Array.isArray(tracks) || !tracks.length || tracks.length > 64 ||
      !Array.isArray(markers) || markers.length > 256 || typeof loop !== 'boolean' ||
      !Number.isInteger(repeat) || repeat < 0 || repeat > 65535 || (repeat && loop))
    throw RangeError('Invalid timeline specification');
  let duration = 0;
  const channels = new Map();
  for (const spec of tracks) {
    const track = compileTrack(spec);
    const key = JSON.stringify([track.target,track.channel]);
    if (!channels.has(key)) channels.set(key,[]);
    channels.get(key).push(track);
    duration = Math.max(duration,track.end);
  }
  for (const group of channels.values()) {
    group.sort((a,b) => a.atMs-b.atMs);
    for (let i=1; i<group.length; i++) {
      if (group[i].atMs < group[i-1].end || group[i].atMs === group[i-1].atMs)
        throw RangeError('Overlapping timeline tracks');
    }
  }
  if (duration === 0 && (repeat || loop)) throw RangeError('Cannot repeat an instant timeline');
  const cues = [];
  for (const {name,atMs} of markers) {
    if (!validName(name) || !validTime(atMs) || !atMs || atMs > duration)
      throw RangeError('Invalid timeline marker');
    cues.push({name,atMs});
  }
  cues.sort((a,b) => a.atMs-b.atMs);
  return {groups:[...channels.values()], cues, duration, total:loop ? Infinity : duration*(1+repeat)};
}

// Flatten groups once. Only the root owns a player, so nested clips share
// seek, pause, cancellation, cue ordering and the 64-track view budget.
export function composeTimeline(root) {
  const tracks = [], markers = [], path = new Set();
  let groups = 0, labelCount = 0;

  function visit(group, origin) {
    if (path.has(group)) throw RangeError('Cyclic timeline group');
    if (++groups > 64 || path.size >= 8) throw RangeError('Timeline group budget exceeded');
    if (path.size && (group.loop || group.repeat))
      throw RangeError('Only the root timeline may repeat');
    path.add(group);
    const {children = group.tracks, labels = {}, staggerMs = 0, markers:local = []} = group;
    if (!Array.isArray(children) || !children.length || children.length > 64 ||
        (group.children !== undefined && group.tracks !== undefined) ||
        !validTime(staggerMs) || !Array.isArray(local) || markers.length+local.length > 256 ||
        !labels || typeof labels !== 'object' || Array.isArray(labels))
      throw RangeError('Invalid timeline group');
    for (const name in labels) {
      if (!Object.hasOwn(labels,name)) continue;
      if (++labelCount > 256 || !validName(name) || !validTime(labels[name]) ||
          !validTime(origin+labels[name])) throw RangeError('Invalid timeline label');
    }
    function start({label,atMs=0}, delay=0) {
      if (label !== undefined && (!validName(label) || !Object.hasOwn(labels,label)))
        throw RangeError('Unknown timeline label');
      if (!Number.isInteger(atMs)) throw RangeError('Invalid timeline offset');
      const offset = delay + (label === undefined ? 0 : labels[label]) + atMs;
      if (!validTime(offset) || !validTime(origin+offset)) throw RangeError('Invalid timeline offset');
      return origin+offset;
    }
    for (const cue of local) markers.push({name:cue.name,atMs:start(cue)});
    for (let i=0; i<children.length; i++) {
      const part = children[i], atMs = start(part,i*staggerMs);
      if (part.children !== undefined || part.tracks !== undefined) {
        visit(part,atMs);
      } else {
        if (tracks.length === 64) throw RangeError('Timeline track budget exceeded');
        const {label, ...track} = part;
        track.atMs = atMs;
        tracks.push(track);
      }
    }
    path.delete(group);
  }

  visit(root,0);
  const spec = {id:root.id,tracks,markers};
  if (root.repeat !== undefined) spec.repeat = root.repeat;
  if (root.loop !== undefined) spec.loop = root.loop;
  // Use the player's exact channel, keyframe and marker checks, even when
  // overlapping tracks originate in different groups.
  compile(spec);
  return spec;
}

/** A timer-free player. Changes of rate and direction re-anchor the playhead. */
export function createTimeline(spec, {
  now=()=>performance.now(), onMarker, onChange, onCue, onControl, onSampleCost,
}={}) {
  const {groups, cues, duration, total} = compile(spec);
  if (typeof now !== 'function' || [onMarker,onChange,onCue,onControl,onSampleCost]
    .some(fn => fn !== undefined && typeof fn !== 'function')) throw TypeError('Invalid timeline hooks');
  const completion = Promise.withResolvers();
  let status = 'playing', position = 0, anchor = 0, rate = 1;
  let crossed = 0, skipped = 0, generation = 0;

  function time(at = now()) {
    if (!Number.isFinite(at)) throw RangeError('Invalid timeline clock');
    return at;
  }
  let epoch = time(), sampled = epoch;
  function settle(result) {
    status = result;
    completion.resolve(result);
    // A retained handle must not keep the owning view or its callbacks alive.
    now = onMarker = onChange = onCue = onControl = onSampleCost = undefined;
    if (result === 'cancelled') groups.length = 0;
  }
  function active() { return status === 'playing' || status === 'paused'; }
  if (duration === 0) settle('finished');

  // Count full passes arithmetically. A large time jump costs at most one
  // partial pass and 16 deliveries. Seeking and reverse travel never replay cues.
  function markerCount() {
    if (!cues.length || position <= 0) return 0;
    const phase = position % duration;
    let count = Math.floor(position/duration)*cues.length;
    for (const cue of cues) {
      if (cue.atMs > phase) break;
      count++;
    }
    return count;
  }

  function advance(at, silent=false) {
    sampled = Math.max(sampled,at);
    const next = anchor + rate*(sampled-epoch);
    const emit = onMarker, stamp = onCue;
    if (total === Infinity) {
      if (Math.abs(next) > Number.MAX_SAFE_INTEGER) throw RangeError('Timeline clock overflow');
      position = next;
    } else {
      position = Math.max(0, Math.min(total,next));
      if (rate > 0 ? position >= total : position <= 0) settle('finished');
    }
    const start = crossed;
    crossed = Math.max(crossed, markerCount());
    if (silent) return;
    const count = Math.min(crossed-start,16);
    skipped += crossed-start-count;
    if (emit || stamp) {
      const before = status, current = generation;
      for (let i=0; i<count; i++) {
        const ordinal = start+i, cue = cues[ordinal%cues.length];
        if (stamp) {
          const atMs = Math.floor(ordinal/cues.length)*duration+cue.atMs;
          // Preserve overshoot so a late final cue cannot appear on time
          // just because the visible playhead stopped at its endpoint.
          stamp({name:cue.name,atMs,positionMs:next});
          if (status !== before || generation !== current) break;
        }
        emit?.(cue.name);
        if (status !== before || generation !== current) break;
      }
    }
  }

  function sample(at) {
    const report = onSampleCost;
    if (status === 'playing') advance(time(at));
    if (status === 'cancelled') return [];
    let phase = position % duration;
    if (phase < 0) phase += duration;
    if (position === total || (status === 'finished' && rate > 0)) phase = duration;
    return groups.map((group, index) => {
      const start = report && performance.now();
      const track = group.findLast(t => t.atMs <= phase) ?? group[0];
      const result = {target:track.target, property:track.property, value:track.value(phase)};
      if (track.seed !== undefined) result.seed = track.seed;
      if (report) report(index,performance.now()-start);
      return result;
    });
  }

  function change(command, action) {
    if (!active()) return;
    const silent = command === 'seek';
    const at = Math.max(sampled,time()), notify = onChange, control = onControl;
    if (status === 'playing') advance(at,silent);
    if (active()) {
      generation++;
      action();
    }
    epoch = sampled = at;
    anchor = position;
    if (silent) crossed = Math.max(crossed, markerCount());
    // Crossing the endpoint while applying a command also invalidates cues
    // owned by the previous epoch, even though advance has detached hooks.
    try { control?.(command); }
    finally { notify?.(); }
  }

  return {
    get status() { return status; },
    get positionMs() { return position; },
    get skippedMarkers() { return skipped; },
    durationMs:duration, totalMs:total, finished:completion.promise, sample,
    nextUpdateIn(fps=20) {
      if (status !== 'playing') return;
      if (!Number.isFinite(fps) || fps <= 0 || fps > 1000) throw RangeError('Invalid timeline frame rate');
      const remaining = rate > 0 || total === Infinity ? total-position : position;
      const wait = Math.min(1000/fps, remaining/Math.abs(rate));
      return Math.max(1, Math.ceil(wait-Math.max(0,time()-sampled)));
    },
    pause() { if (status === 'playing') change('pause',()=>{ status = 'paused'; }); },
    resume() { if (status === 'paused') change('resume',()=>{ status = 'playing'; }); },
    reverse() { change('reverse',()=>{ rate = -rate; }); },
    setRate(speed) {
      if (!Number.isFinite(speed) || speed <= 0 || speed > 1000) throw RangeError('Invalid timeline rate');
      change('setRate',()=>{ rate = Math.sign(rate)*speed; });
    },
    seek(ms) {
      if (!Number.isFinite(ms) || ms < 0 || ms > Math.min(total,Number.MAX_SAFE_INTEGER))
        throw RangeError('Invalid timeline position');
      change('seek',()=>{ position = ms; });
    },
    finish() {
      if (!active()) return;
      const notify = onChange, control = onControl;
      position = rate < 0 ? 0 : Number.isFinite(total) ? total : (Math.floor(position/duration)+1)*duration;
      settle('finished');
      try { control?.('finish'); }
      finally { notify?.(); }
    },
    cancel() {
      if (!active()) return;
      const notify = onChange, control = onControl;
      settle('cancelled');
      try { control?.('cancel'); }
      finally { notify?.(); }
    },
  };
}

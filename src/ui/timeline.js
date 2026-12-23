import { isRGB, lerpColor } from '../term/screen.js';
import { checkStyle } from './theme.js';
import { isTransition } from './transition-kind.js';

const easings = new Map([
  ['linear', t => t],
  ['easeIn', t => t*t],
  ['easeOut', t => t*(2-t)],
  ['easeInOut', t => t < 0.5 ? 2*t*t : 1-2*(1-t)**2],
]);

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

function compileTrack({target, atMs=0, durationMs, easing='linear', property, transition, from, to, keyframes}) {
  const end = atMs + durationMs, ease = easings.get(easing);
  if (!validName(target) || !validTime(atMs) || !validTime(durationMs) || !validTime(end) || !ease)
    throw RangeError('Invalid timeline track');
  if (transition !== undefined) {
    if (!isTransition(transition) || [property,from,to,keyframes].some(v=>v !== undefined))
      throw TypeError('Invalid transition');
    return {target, atMs, end, property:transition, channel:'transition',
      value:ms => ms < atMs ? 0 : ms >= end || transition === 'cut' ? 1 : ease((ms-atMs)/durationMs)};
  }
  if (!['x','y','fg','bg','frame'].includes(property)) throw TypeError('Invalid animation property');
  if (keyframes !== undefined && (from !== undefined || to !== undefined || !Array.isArray(keyframes) ||
      keyframes.length < 2 || keyframes.length > 128)) throw TypeError('Invalid keyframes');
  const points = keyframes ?? [{atMs:0,value:from},{atMs:durationMs,value:to}];
  const keys = [];
  for (const {atMs:time, value} of points) {
    if (!validTime(time) || (keyframes && keys.length && time <= keys.at(-1).time))
      throw RangeError('Expected increasing keyframe times');
    if (property === 'fg' || property === 'bg') checkStyle(value, -1, 0);
    else if (!Number.isSafeInteger(value) || Math.abs(value) > 0x7fffffff || (property === 'frame' && value < 0))
      throw RangeError('Invalid animation value');
    keys.push({time,value});
  }
  if (keys[0].time !== 0 || keys.at(-1).time !== durationMs)
    throw RangeError('Keyframes must cover the track duration');
  return {target, atMs, end, property, channel:property, value(ms) {
    if (ms < atMs) return keys[0].value;
    if (ms >= end) return keys.at(-1).value;
    const t = ms-atMs;
    const index = keys.findIndex(k => k.time > t);
    const a = keys[index-1], b = keys[index];
    return tween(property, a.value, b.value, ease((t-a.time)/(b.time-a.time)));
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

/** A timer-free player. Changes of rate and direction re-anchor the playhead. */
export function createTimeline(spec, {now=()=>performance.now(), onMarker, onChange}={}) {
  const {groups, cues, duration, total} = compile(spec);
  if (typeof now !== 'function' || (onMarker !== undefined && typeof onMarker !== 'function') ||
      (onChange !== undefined && typeof onChange !== 'function')) throw TypeError('Invalid timeline hooks');
  const completion = Promise.withResolvers();
  let status = 'playing', position = 0, anchor = 0, rate = 1;
  let crossed = 0, skipped = 0;

  function time(at = now()) {
    if (!Number.isFinite(at)) throw RangeError('Invalid timeline clock');
    return at;
  }
  let epoch = time(), sampled = epoch;
  function settle(result) {
    status = result;
    completion.resolve(result);
    // A retained handle must not keep the owning view or its callbacks alive.
    now = onMarker = onChange = undefined;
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
    const emit = onMarker;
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
    if (emit) {
      const before = status;
      for (let i=0; i<count; i++) {
        emit(cues[(start+i)%cues.length].name);
        if (status !== before) break;
      }
    }
  }

  function sample(at) {
    if (status === 'playing') advance(time(at));
    if (status === 'cancelled') return [];
    let phase = position % duration;
    if (phase < 0) phase += duration;
    if (position === total || (status === 'finished' && rate > 0)) phase = duration;
    return groups.map(group => {
      const track = group.findLast(t => t.atMs <= phase) ?? group[0];
      return {target:track.target, property:track.property, value:track.value(phase)};
    });
  }

  function change(action, silent=false) {
    if (!active()) return;
    const at = Math.max(sampled,time()), notify = onChange;
    if (status === 'playing') advance(at,silent);
    if (active()) action();
    epoch = sampled = at;
    anchor = position;
    if (silent) crossed = Math.max(crossed, markerCount());
    notify?.();
  }

  return {
    get status() { return status; },
    get positionMs() { return position; },
    get skippedMarkers() { return skipped; },
    durationMs:duration, finished:completion.promise, sample,
    nextUpdateIn(fps=20) {
      if (status !== 'playing') return;
      if (!Number.isFinite(fps) || fps <= 0 || fps > 1000) throw RangeError('Invalid timeline frame rate');
      const remaining = rate > 0 || total === Infinity ? total-position : position;
      const wait = Math.min(1000/fps, remaining/Math.abs(rate));
      return Math.max(1, Math.ceil(wait-Math.max(0,time()-sampled)));
    },
    pause() { if (status === 'playing') change(()=>{ status = 'paused'; }); },
    resume() { if (status === 'paused') change(()=>{ status = 'playing'; }); },
    reverse() { change(()=>{ rate = -rate; }); },
    setRate(speed) {
      if (!Number.isFinite(speed) || speed <= 0 || speed > 1000) throw RangeError('Invalid timeline rate');
      change(()=>{ rate = Math.sign(rate)*speed; });
    },
    seek(ms) {
      if (!Number.isFinite(ms) || ms < 0 || ms > Math.min(total,Number.MAX_SAFE_INTEGER))
        throw RangeError('Invalid timeline position');
      change(()=>{ position = ms; }, true);
    },
    finish() {
      if (!active()) return;
      const notify = onChange;
      position = rate < 0 ? 0 : Number.isFinite(total) ? total : (Math.floor(position/duration)+1)*duration;
      settle('finished');
      notify?.();
    },
    cancel() {
      if (!active()) return;
      const notify = onChange;
      settle('cancelled');
      notify?.();
    },
  };
}

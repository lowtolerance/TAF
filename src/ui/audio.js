import {createAudio} from '../services/audio.js';
import {createContext, useContext, useEffect, useMemo, useReducer} from './components.js';
import {FocusScope} from './focus.js';
import {createElement as h} from './node.js';

const scope = createContext(undefined);
export const AudioProvider = scope.Provider;

export function useAudio() {
  const service = useContext(scope);
  // Even a silent service has mutable mute state. Never share it across callers.
  return useMemo(() => service ?? createAudio(),[service]);
}

function checkState(state) {
  if (state !== 'playing' && state !== 'paused' && state !== 'stopped')
    throw TypeError('Expected playing, paused or stopped');
}

function useOwnedCue(asset, {state = 'playing', channel, revision, delayMs = 0}, invalidate) {
  checkState(state);
  const audio = useAudio();
  // A new owner has no stale handle during render. A rejected layout leaves
  // the committed owner alone. Stop the old cue before a replacement starts.
  const owner = useMemo(() => ({}),[audio,asset,channel,revision,delayMs,state === 'stopped']);
  useEffect(() => () => owner.cue?.stop(),[owner]);
  useEffect(() => {
    if (state === 'stopped') return;
    if (state === 'paused') {
      if (!owner.cue) return; // Mounting paused must make no sound.
      owner.cue.pause();
    } else if (owner.cue) owner.cue.resume();
    else owner.cue = audio.play(asset,delayMs === 0 ? {channel} : {channel,delayMs});
    invalidate?.();
  },[owner,state]);
  return owner.cue;
}

export function useCue(asset, options = {}) {
  const [,invalidate] = useReducer(n => n+1,0);
  return useOwnedCue(asset,options,invalidate);
}

export function AudioCue({asset, ...options}) {
  useOwnedCue(asset,options);
  return null;
}

// The app owns playback state. Keyboard and pointer actions remain usable
// with no engine, while muted, and before a browser grants consent.
export function AudioControls({id, state, onChange, labels = {}, autoFocus, ...props}) {
  checkState(state);
  const toggle = state === 'playing' ? 'pause' : state === 'paused' ? 'resume' : 'play';
  const label = labels[toggle] ?? {play:'Play',pause:'Pause',resume:'Resume'}[toggle];
  return h(FocusScope,{h:1,gap:1,...props,id,as:'row',arrows:'horizontal'},
    h('button',{id:id+'-play',autoFocus,
      onActivate:() => onChange(state === 'playing' ? 'paused' : 'playing')},label),
    h('button',{id:id+'-stop',disabled:state === 'stopped',onActivate:() => onChange('stopped')},
      labels.stop ?? 'Stop'));
}

const digits = n => String(n).padStart(2,'0');
function trackerLine({order,pattern,row}) {
  return 'Order '+digits(order)+'  Pattern '+digits(pattern)+'  Row '+digits(row);
}

export function TrackerPosition({position, fallback = 'No position', format = trackerLine, ...props}) {
  // Passive text keeps row changes out of live announcements.
  const label = position == null ? fallback : format(position);
  return h('text',{h:1,accessibleLabel:label,...props},label);
}

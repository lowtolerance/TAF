import { isTransition } from './transition-kind.js';
import { checkStyle } from './theme.js';

// Immutable timeline descriptions can be shared. Each view still owns its
// player, interruption snapshots, cancellation and scheduling.
function effect(id, targets, track) {
  const valid = value => typeof value === 'string' && value.length>0 && value.length<=256;
  if (!valid(id) || !Array.isArray(targets) || !targets.length || targets.length>64 ||
      new Set(targets).size!==targets.length || !Array.from(targets).every(valid))
    throw RangeError('Invalid effect id or targets');
  const tracks = Object.freeze(targets.map(target=>Object.freeze({target,...track})));
  return Object.freeze({id,tracks});
}

function cadence(ms,{mode='full',fps=20}={}) {
  if (!Number.isInteger(ms) || ms<0 || ms>0x7fffffff || !Number.isFinite(fps) || fps<=0 || fps>60 ||
      !['full','reduced','off'].includes(mode)) throw RangeError('Invalid effect timing or profile');
  // Avoid delaying content when there is no scheduled intermediate sample.
  return mode==='full' && ms>Math.ceil(1000/fps) ? fps : 0;
}

export function createReveal({id,targets,transition='slide',durationMs=240},profile) {
  if (!isTransition(transition)) throw RangeError('Invalid reveal transition');
  const fps = cadence(durationMs,profile);
  if (!fps) transition='cut';
  else if (fps<=5) {
    if (transition==='slide') transition='wipe';
    if (transition==='slideDown') transition='wipeDown';
  }
  return effect(id,targets,{transition,durationMs:transition==='cut' ? 0 : durationMs});
}

export function createPulse({id,targets,property='fg',base,accent,durationMs=400},profile) {
  if (property!=='fg' && property!=='bg') throw RangeError('Invalid pulse property');
  checkStyle(base,accent,0);
  if (!cadence(durationMs,profile))
    return effect(id,targets,{property,from:base,to:base,durationMs:0});
  const keyframes = Object.freeze([
    Object.freeze({atMs:0,value:base}),
    Object.freeze({atMs:Math.floor(durationMs/2),value:accent}),
    Object.freeze({atMs:durationMs,value:base}),
  ]);
  return effect(id,targets,{property,keyframes,durationMs});
}

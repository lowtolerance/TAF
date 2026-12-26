import {createElement as h, Timeline} from './node.js';
import {FocusScope} from './focus.js';
import {frameTrack} from './frames.js';
import {composeTimeline} from './timeline.js';

// These wrappers are transparent to layout. They also work with stateless
// draw(), which paints just the children or the designated still.
export function Animate({id, steps, labels, markers, staggerMs, loop, repeat, ...props}) {
  const spec = composeTimeline({id, children:steps, labels, markers, staggerMs, loop, repeat});
  return h(Timeline,{...props,spec});
}

export function Sprite({id, sequence, still=0, autoplay=true, loop=true,
  timelineId='sprite:'+id, revision, ...props}) {
  if (typeof id !== 'string' || !id || !Number.isInteger(still) || !sequence?.frames?.[still])
    throw RangeError('Expected a sprite id and a valid still frame');
  const surface = h('surface',{...props,id,frames:sequence.frames,frame:sequence.frames[still]});
  if (!autoplay || sequence.frames.length === 1) return surface;
  return h(Timeline,{spec:{id:timelineId,tracks:[frameTrack(id,sequence)],loop},revision},surface);
}

// Resolve the player at activation time. JSX may have replaced its owner
// since render, and on the first render there is no committed player yet.
export function TimelineControls({motion, timeline, id, labels={}, ...props}) {
  const player = motion.get(timeline);
  const paused = player?.status === 'paused';
  const disabled = motion.mode !== 'full' || ['finished','cancelled'].includes(player?.status);
  function step(direction) {
    const current = motion.get(timeline);
    if (!current) return;
    current.pause();
    current.seek(Math.max(0,Math.min(current.totalMs,current.positionMs+direction*1000/motion.fps)));
  }
  function toggle() {
    const current = motion.get(timeline);
    if (current?.status === 'paused') current.resume();
    else current?.pause();
  }
  return h(FocusScope,{h:1,gap:1,...props,id,as:'row',arrows:'horizontal'},
    h('button',{id:id+'-back',disabled,onActivate:()=>step(-1)},labels.back ?? 'Back'),
    h('button',{id:id+'-play',disabled,onActivate:toggle},
      paused ? labels.play ?? 'Play' : labels.pause ?? 'Pause'),
    h('button',{id:id+'-next',disabled,onActivate:()=>step(1)},labels.next ?? 'Next'));
}

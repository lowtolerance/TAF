import {cueBinding, validDelay} from '../ui/motion-audio.js';

// No second clock or delayed playback queue. Mark requests at update time,
// then price the whole catch-up burst once the clock knows the dropped debt.
export function tickAudio({cues,audio,maxVoices=4}, {tickRate,timers,plain,blocked,now,currentTick}) {
  if (!Number.isInteger(maxVoices) || maxVoices<1 || maxVoices>16)
    throw RangeError('maxVoices must be an integer between 1 and 16');
  const binding=cueBinding(cues,plain ? undefined : audio,{limit:maxVoices,transient:true});
  if (!binding) return;

  let pending=[], muted=false, skipped=0;
  function reset() {
    skipped+=pending.length;
    pending=[];
    binding.stop();
  }
  const unsubscribe=timers.onPause?.(reset);
  const controls=Object.freeze({
    get muted(){return muted;},
    cue(name,{delayMs}={}) {
      const tick=currentTick();
      if (!tick || !binding.has(name)) return false;
      if (muted || timers.stepping || (delayMs!==undefined && !validDelay(delayMs))) { skipped++; return false; }
      // Prefer the most recent events when a single wake crosses many ticks.
      if (pending.length===maxVoices) { pending.shift(); skipped++; }
      pending.push({name,tick,delayMs});
      return true;
    },
    mute(value=true) {
      muted=Boolean(value);
      if (muted) reset();
    },
    reset,
    stats() {
      const stats=binding.stats();
      stats.dropped+=skipped;
      return stats;
    },
  });
  function flush(frame,time) {
    if (!pending.length) return;
    const batch=pending, epoch=binding.generation;
    pending=[];
    for (const {name,tick,delayMs} of batch) {
      const lag=(frame.tick-tick+frame.dropped+frame.alpha)*1000/tickRate + Math.max(0,now()-time);
      binding.deliver({name,delayMs,atMs:0,positionMs:lag},epoch,blocked?.());
    }
  }
  return {controls,flush,reset,close(){unsubscribe?.();reset();}};
}

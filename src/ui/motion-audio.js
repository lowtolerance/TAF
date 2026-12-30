export const validDelay = ms => Number.isFinite(ms) && ms >= 0 && ms <= 1000;

// Marker delivery is bounded by the view. A binding only owns the voices
// it started, even when several views use the same host audio grant.
export function cueBinding(cues, audio, {limit=16,transient=false}={}) {
  if (cues === undefined) return;
  if (!Array.isArray(cues) || cues.length > 256) throw RangeError('Invalid timeline audio cues');
  const bank = new Map(), voices = new Set();
  for (const {name,asset,channel='effects',delayMs=0,maxLateMs=120} of cues) {
    if (typeof name !== 'string' || !name || name.length > 256 || bank.has(name) ||
        typeof asset !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(asset) ||
        !['effects','ambience','music'].includes(channel) ||
        !validDelay(delayMs) || !Number.isInteger(maxLateMs) || maxLateMs < 0 || maxLateMs > 1000)
      throw RangeError('Invalid timeline audio cue');
    bank.set(name,{asset,channel,delayMs,maxLateMs});
  }

  let generation = 0, started = 0, dropped = 0, maxLagMs = 0;
  function stop(invalidate=true) {
    if (invalidate) generation++;
    for (const voice of voices) {
      try { voice.stop(); } catch { /* A failed backend cannot hold the view open. */ }
    }
    voices.clear();
  }
  return {
    get generation() { return generation; },
    has:name => bank.has(name),
    bind(next) {
      if (next === audio) return;
      stop();
      audio = next;
    },
    stop,
    deliver({name,atMs,positionMs,delayMs}, epoch, blocked) {
      const cue = bank.get(name);
      if (!cue) return;
      if (audio && epoch === generation && !blocked) {
        try {
          const latency = transient ? audio.latencyMs ?? 0 : 0;
          const age = positionMs-atMs, delay = delayMs ?? cue.delayMs;
          // Time already spent catching up consumes lead, then lateness.
          const lag = Math.max(0,age-delay)+latency;
          const ready = !transient || (audio.supported !== false && !audio.muted && !audio.blocked);
          if (ready && Number.isFinite(latency) && latency >= 0 && age >= 0 && lag <= cue.maxLateMs) {
            for (const voice of voices) if (!voice.active) voices.delete(voice);
            if (voices.size < limit) {
              const options = {channel:cue.channel};
              if (transient) options.transient = true;
              if (delay > 0) {
                options.delayMs = Math.max(0,delay-age);
                options.maxLateMs = cue.maxLateMs-lag;
              }
              const voice = audio.play(cue.asset,options);
              if (voice?.active && epoch === generation) {
                voices.add(voice);
                started++;
                maxLagMs = Math.max(maxLagMs,lag);
                return;
              }
              if (transient) voice?.stop();
            }
          }
        } catch { /* Keep the animation independent of optional services. */ }
      }
      dropped++;
    },
    stats:() => ({started,dropped,maxLagMs}),
  };
}

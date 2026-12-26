// Marker delivery is bounded by the view. A binding only owns the voices
// it started, even when several views use the same host audio grant.
export function cueBinding(cues, audio) {
  if (cues === undefined) return;
  if (!Array.isArray(cues) || cues.length > 256) throw RangeError('Invalid timeline audio cues');
  const bank = new Map(), voices = new Set();
  for (const {name,asset,channel='effects',maxLateMs=120} of cues) {
    if (typeof name !== 'string' || !name || name.length > 256 || bank.has(name) ||
        typeof asset !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(asset) ||
        !['effects','ambience','music'].includes(channel) ||
        !Number.isInteger(maxLateMs) || maxLateMs < 0 || maxLateMs > 1000)
      throw RangeError('Invalid timeline audio cue');
    bank.set(name,{asset,channel,maxLateMs});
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
    deliver({name,atMs,positionMs}, epoch, blocked) {
      const cue = bank.get(name);
      if (!cue) return;
      const lag = positionMs-atMs;
      if (audio && epoch === generation && !blocked && lag >= 0 && lag <= cue.maxLateMs) {
        try {
          for (const voice of voices) if (!voice.active) voices.delete(voice);
          if (voices.size < 16) {
            const voice = audio.play(cue.asset,{channel:cue.channel});
            if (voice?.active) {
              voices.add(voice);
              started++;
              maxLagMs = Math.max(maxLagMs,lag);
              return;
            }
          }
        } catch { /* Keep the animation independent of optional services. */ }
      }
      dropped++;
    },
    stats:() => ({started,dropped,maxLagMs}),
  };
}

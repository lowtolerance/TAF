// ADR-10. The host provides a session-local, synchronous cue adapter.
export function createAudio({granted=false, consent=false, effects=false,
  adapter, assets=[], limit=4, signal}={}) {
  if (!Number.isInteger(limit) || limit<1 || limit>16) throw RangeError('Invalid voice limit');
  const allowed = new Set(assets), voices = new Set();
  let muted = false, closed = false;
  let supported = granted === true && consent === true && effects === true &&
    typeof adapter?.start === 'function' && typeof adapter?.stop === 'function';
  let stopping = false;
  function invoke(result) {
    // Reject accidentally async adapters and contain their rejections.
    if (typeof result?.then === 'function') {
      Promise.resolve(result).catch(()=>{});
      throw TypeError('Expected a synchronous cue adapter');
    }
  }
  function stopAll() {
    if (stopping) return;
    stopping = true;
    for (const voice of [...voices]) voice.stop();
    stopping = false;
  }
  function dispose() {
    closed = true;
    signal?.removeEventListener('abort',dispose);
    stopAll();
  }
  if (signal?.aborted) dispose();
  else signal?.addEventListener('abort',dispose,{once:true});
  const silent = Object.freeze({active:false,stop(){}});
  return Object.freeze({
    get supported() { return supported && !closed; },
    get muted() { return muted; },
    mute(value=true) {
      muted = Boolean(value);
      if (muted) stopAll();
    },
    play(id) {
      if (!supported || closed || stopping || muted || voices.size>=limit ||
          typeof id !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(id) || !allowed.has(id)) return silent;
      const token = Symbol(id);
      const voice = Object.freeze({
        get active() { return voices.has(voice); },
        stop() {
          if (!voices.delete(voice)) return;
          try { invoke(adapter.stop(token)); }
          catch { supported = false; stopAll(); }
        },
      });
      voices.add(voice);
      try {
        invoke(adapter.start(token,id,()=>{ voices.delete(voice); }));
      } catch {
        supported = false;
        stopAll();
      }
      return voice;
    },
    stopAll, dispose,
  });
}

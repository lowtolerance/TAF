import { observeService } from './observation.js';

// Host-negotiated channels. A single bounded pool covers every channel.
const silent = Object.freeze({active:false,paused:false,stop(){},pause(){},resume(){}});
export function createAudio({granted=false, consent=false, effects=false, music=false, ambience=false,
  adapter, assets=[], limit=4, signal}={}) {
  if (!Number.isInteger(limit) || limit<1 || limit>16) throw RangeError('Invalid voice limit');
  const channels = new Map(Object.entries({effects,music,ambience}).filter(([,v])=>v===true)
    .map(([key])=>[key,1]));
  const allowed = new Set(assets), voices = new Set();
  let muted = false, closed = false, stopping = false;
  let supported = granted === true && consent === true && channels.size>0 &&
    typeof adapter?.start === 'function' && typeof adapter?.stop === 'function';

  function invoke(method,...args) {
    try {
      const result = adapter[method](...args);
      if (typeof result?.then !== 'function') return true;
      Promise.resolve(result).catch(()=>{});
    } catch { /* The visual interaction must survive loss of a backend. */ }
    supported = false;
    stopAll();
    return false;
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
  const supports = channel => supported && !closed && channels.has(channel);
  const note = phase=>observeService(service,'audio',phase);
  const service = Object.freeze({
    get supported() { return supported && !closed; },
    supports,
    get latencyMs() { return adapter?.latencyMs ?? 0; },
    get blocked() { return adapter?.blocked === true; },
    get muted() { return muted; },
    mute(value=true) {
      muted = Boolean(value);
      note(muted ? 'mute' : 'unmute');
      if (muted) stopAll();
    },
    setLevel(channel,level) {
      if (!Number.isFinite(level) || level<0 || level>1) throw RangeError('Invalid volume');
      if (!supports(channel)) return false;
      if (level!==0 && level!==1 && typeof adapter.setLevel!=='function') return false;
      channels.set(channel,level);
      for (const voice of [...voices]) if (voice.channel===channel && voice.active) {
        if (!level) voice.stop();
        else if (adapter.setLevel) invoke('setLevel',voice.token,level);
      }
      return supports(channel);
    },
    play(id,{channel='effects'}={}) {
      if (!supports(channel) || !channels.get(channel) || stopping || muted || voices.size>=limit ||
          typeof id !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(id) || !allowed.has(id)) {
        note('drop');
        return silent;
      }
      const token = Symbol(id);
      let paused = false;
      const voice = {
        channel,token,
        get active() { return voices.has(voice); },
        get paused() { return paused && voice.active; },
        pause() {
          if (!voice.active || paused) return;
          if (typeof adapter.pause!=='function' || typeof adapter.resume!=='function') return voice.stop();
          paused = true;
          note('pause');
          invoke('pause',token);
        },
        resume() {
          if (!voice.paused) return;
          paused = false;
          note('resume');
          invoke('resume',token);
        },
        stop() {
          if (!voices.delete(voice)) return;
          note('stop');
          invoke('stop',token);
        },
      };
      voices.add(voice);
      const options = Object.freeze({channel,level:channels.get(channel)});
      note('start');
      invoke('start',token,id,()=>{ if (voices.delete(voice)) note('end'); },options);
      return Object.freeze({
        get active() { return voice.active; },
        get paused() { return voice.paused; },
        stop:voice.stop, pause:voice.pause, resume:voice.resume,
      });
    },
    stopAll, dispose,
  });
  return service;
}

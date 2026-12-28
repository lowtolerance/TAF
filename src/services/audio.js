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
        else if (voice.started && adapter.setLevel) invoke('setLevel',voice.token,level);
      }
      return supports(channel);
    },
    play(id,{channel='effects',delayMs=0,maxLateMs}={}) {
      if (!Number.isFinite(delayMs) || delayMs<0 || delayMs>1000 ||
          (maxLateMs!==undefined && (!Number.isFinite(maxLateMs) || maxLateMs<0 || maxLateMs>1000)) ||
          !supports(channel) || !channels.get(channel) || stopping || muted || voices.size>=limit ||
          typeof id !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(id) || !allowed.has(id)) {
        note('drop');
        return silent;
      }
      const token = Symbol(id);
      let paused = false, timer, due;
      // Legacy adapters only see actual starts. A pending cue holds one slot
      // and uses the same cancellation and ownership paths as a live voice.
      let remaining = adapter.scheduled === true ? 0 : delayMs;
      function start() {
        if (!voice.active || paused) return;
        if (remaining && (adapter.blocked || performance.now()-due > (maxLateMs ?? Infinity))) {
          voices.delete(voice);
          note('drop');
          return;
        }
        voice.started = true;
        const options = {channel,level:channels.get(channel)};
        if (adapter.scheduled === true && (delayMs || maxLateMs!==undefined)) {
          options.delayMs = delayMs;
          if (maxLateMs!==undefined) options.maxLateMs = maxLateMs;
        }
        invoke('start',token,id,()=>{ if (voices.delete(voice)) note('end'); },Object.freeze(options));
      }
      function schedule() {
        if (remaining<=0) return start();
        due = performance.now()+remaining;
        timer = setTimeout(start,Math.ceil(remaining));
        timer.unref?.();
      }
      const voice = {
        channel,token,started:false,
        get active() { return voices.has(voice); },
        get paused() { return paused && voice.active; },
        pause() {
          if (!voice.active || paused) return;
          if (voice.started && (typeof adapter.pause!=='function' || typeof adapter.resume!=='function')) return voice.stop();
          paused = true;
          note('pause');
          if (voice.started) invoke('pause',token);
          else { clearTimeout(timer); remaining = Math.max(0,due-performance.now()); }
        },
        resume() {
          if (!voice.paused) return;
          paused = false;
          note('resume');
          if (voice.started) invoke('resume',token);
          else schedule();
        },
        stop() {
          if (!voices.delete(voice)) return;
          note('stop');
          if (voice.started) invoke('stop',token);
          else clearTimeout(timer);
        },
      };
      voices.add(voice);
      note('start');
      schedule();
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

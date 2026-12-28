// One caller's audio service. TAF's own createAudio still decides what may
// play. This adds what an engine needs: timing, pan, voice stealing, and music
// that is remembered while sound is off so it joins in when it comes on.
import { createAudio } from '@lowtolerance/taf/audio';
import { channels } from './mixer.js';

const within = (value, low, high, fallback) => Number.isFinite(value) ? Math.max(low,Math.min(high,value)) : fallback;

const none = Object.freeze({get(){}, position:() => null, describe:() => [], ids:[], assets:new Map()});

export function createSession({bank = none, sink, limit = 12, allow = channels, now = () => performance.now()/1000}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 16) throw RangeError('Invalid voice limit');
  if (!Array.isArray(allow) || !allow.every(name => channels.includes(name))) throw TypeError('Invalid audio channels');
  allow = [...allow];
  let inner = createAudio(), granted = false, muted = false, disposed = false, serial = 0, asking = null;
  const levels = Object.fromEntries(channels.map(name => [name,1])), voices = new Map(), cues = new Set(), streams = new Map();

  // Loss of a device revokes its grant across both cues and live inputs.
  // Delayed errors from an earlier grant must not disable a new session.
  function send(method,...args) {
    const owner = inner;
    function failed() {
      if (granted && owner === inner) { granted = false; open(); }
    }
    try {
      const result = sink[method](...args);
      if (result?.then) Promise.resolve(result).catch(failed);
    } catch { failed(); }
  }
  const adapter = {
    start(token, id, ended, {channel, level}) {
      const cue = asking, voice = {id:++serial,cue,ended,timer:0};
      voices.set(token,voice);
      const offset = cue.begin();
      const options = {channel,level,...cue.options};
      if (offset < 0) options.delayMs = -offset*1000;
      if (offset > 0) options.at = offset;
      send('start',voice.id,id,options);
      this.arm(token);
    },
    // Playback ends on this clock. A backend never decides anything for an app.
    arm(token) {
      const voice = voices.get(token);
      if (!voice || voice.cue.asset.loop) return;
      const {cue} = voice;
      voice.timer = setTimeout(() => {
        voices.delete(token);
        cue.finish();
        voice.ended();
        if (sink.ended) send('ended',voice.id);
      },Math.ceil(Math.max(0,cue.seconds-cue.offset)*1000));
      voice.timer.unref?.();
    },
    stop(token) {
      const v = voices.get(token);
      if (!v) return;
      clearTimeout(v.timer);
      voices.delete(token);
      v.cue.rest();
      if (!v.cue.kept) { v.cue.done = true; v.cue.paused = false; cues.delete(v.cue); }
      if (levels[v.cue.channel]) send('stop',v.id);
      else send('stop',v.id,true);
    },
    pause(token) { const v = voices.get(token); clearTimeout(v.timer); v.cue.rest(); send('pause',v.id); },
    resume(token) { const v = voices.get(token); v.cue.begin(); this.arm(token); send('resume',v.id); },
    adjust(cue) { for (const v of voices.values()) if (sink.adjust && v.cue === cue) send('adjust',v.id,cue.options); },
    setLevel(token, level) { const v = voices.get(token); if (v) send('level',v.id,level); },
  };

  function open() {
    const wasActive = inner.supported;
    inner.dispose();
    inner = granted && !disposed ? createAudio({granted:true,consent:true,adapter,limit,assets:bank.ids,...Object.fromEntries(allow.map(name => [name,true]))}) : createAudio();
    if (muted) inner.mute(true);
    for (const name of channels) inner.setLevel(name,levels[name]);
    route();
    if (wasActive && !granted && sink.clear) send('clear');
    revive();
  }
  // Music and loops keep their place in silence. Pick up where they would be.
  function revive() { for (const cue of [...cues]) if (cue.kept && !cue.active && !cue.paused) cue.sound(); }

  // A stream has nothing to remember. It is heard while its channel may sound.
  const audible = channel => granted && !disposed && !muted && inner.supports(channel) ? levels[channel] : 0;
  function route() {
    for (const [id,s] of streams) {
      const level = audible(s.channel);
      const wasOpen = s.open;
      s.open = level > 0;
      if (level && !wasOpen) send('open',id,{channel:s.channel,level,gain:s.gain});
      else if (!level && wasOpen) send('stop',id,true);
      else if (wasOpen) send('level',id,level);
    }
  }

  class Cue {
    constructor(asset, channel, options, transient, delayMs) {
      this.asset = asset; this.channel = channel; this.options = options;
      this.kept = !transient && (asset.loop || channel !== 'effects');
      this.seconds = asset.seconds/(options.speed ?? 1);
      this.before = -delayMs/1000; this.since = null; this.handle = null; this.paused = false; this.done = false; this.born = serial;
      if (this.kept) this.begin();
    }
    // Negative offsets represent a reserved voice before its first sample.
    get offset() { return this.before+(this.since === null ? 0 : now()-this.since); }
    get elapsed() {
      const seconds = Math.max(0,this.offset);
      return this.asset.loop ? seconds : Math.min(seconds,this.seconds);
    }
    get active() { return Boolean(this.handle?.active); }
    begin() {
      if (this.since !== null) return this.offset;
      this.since = now();
      return this.before;
    }
    rest() { if (!this.kept || this.paused) { this.before = this.offset; this.since = null; } }
    finish() { this.done = true; this.before = this.seconds; this.since = null; cues.delete(this); }
    sound() {
      if (this.done) return;
      if (!this.asset.loop && this.elapsed >= this.seconds) return this.finish();
      asking = this;
      this.handle = inner.play(this.asset.id,{channel:this.channel});
      asking = null;
    }
    stop() { if (this.done) return; this.done = true; this.paused = false; cues.delete(this); this.handle?.stop(); this.before = this.elapsed; this.since = null; }
    adjust({gain, pan} = {}) {
      if (gain !== undefined) this.options.gain = within(gain,0,4,1);
      if (pan !== undefined) this.options.pan = within(pan,-1,1,0);
      if (!this.done) adapter.adjust(this);
    }
    pause() { if (this.done || this.paused || !(this.active || this.kept)) return; this.paused = true; if (this.active) this.handle.pause(); else this.rest(); }
    resume() {
      if (this.done || !this.paused) return;
      this.paused = false;
      if (this.handle?.paused) this.handle.resume(); else { if (this.kept) this.begin(); this.sound(); }
    }
  }
  const quiet = Object.freeze({active:false,paused:false,elapsed:0,position:null,stop(){},pause(){},resume(){},adjust(){}});

  const service = Object.freeze({
    get supported() { return inner.supported; },
    get latencyMs() { return sink.latencyMs ?? 0; },
    get blocked() { return sink.blocked === true; },
    get muted() { return muted; },
    supports:channel => inner.supports(channel),
    mute(value = true) {
      if (muted === Boolean(value)) return;
      muted = Boolean(value);
      inner.mute(muted);
      route();
      if (muted && granted && sink.clear) send('clear');
      if (!muted) revive();
    },
    setLevel(channel, level) {
      if (!Number.isFinite(level) || level < 0 || level > 1) throw new RangeError('Invalid volume');
      if (!allow.includes(channel)) return false;
      levels[channel] = level;
      const changed = inner.setLevel(channel,level);
      route();
      if (level) revive();
      return changed;
    },
    level:channel => allow.includes(channel) ? levels[channel] : 0,
    play(id, {channel, gain, pan, speed, transient = false, delayMs = 0, maxLateMs} = {}) {
      const asset = typeof id === 'string' ? bank.get(id) : undefined;
      if (disposed || !asset || !Number.isFinite(delayMs) || delayMs<0 || delayMs>1000 ||
          (maxLateMs!==undefined && (!Number.isFinite(maxLateMs) || maxLateMs<0 || maxLateMs>1000))) return quiet;
      channel ??= asset.channel;
      if (!allow.includes(channel)) return quiet;
      const options = transient ? {transient:true} : {};
      if (maxLateMs!==undefined) options.maxLateMs = maxLateMs;
      if (gain !== undefined) options.gain = within(gain,0,4,1);
      if (pan !== undefined) options.pan = within(pan,-1,1,0);
      if (speed !== undefined) options.speed = within(speed,.25,4,1);
      const cue = new Cue(asset,channel,options,transient,delayMs);
      if (cue.kept) {
        // A track may finish before the first grant, without a voice timer.
        for (const old of cues)
          if (!old.active && !old.asset.loop && old.elapsed >= old.seconds) old.finish();
        if ([...cues].filter(c => c.kept).length >= limit) return quiet;
      }
      // At the limit, a new sound takes the place of the oldest effect that
      // matters no more than it does. Music is never taken.
      if (!transient && inner.supports(channel) && !muted && levels[channel] && voices.size >= limit) {
        const spare = [...cues].filter(c => c.active && c.channel === 'effects' && !c.asset.loop && c.asset.priority <= asset.priority)
          .sort((a,b) => a.asset.priority-b.asset.priority || a.born-b.born)[0];
        spare?.stop();
      }
      cues.add(cue);
      cue.sound();
      if (!cue.kept && !cue.active) { cues.delete(cue); return quiet; }
      return Object.freeze({
        get active() { return cue.active; }, get paused() { return cue.paused; }, get elapsed() { return cue.elapsed; },
        get position() {
          return cue.done || cue.offset<0 || (!cue.asset.loop && cue.elapsed >= cue.seconds)
            ? null : bank.position(id,cue.elapsed*(options.speed ?? 1));
        },
        stop:() => cue.stop(), pause:() => cue.pause(), resume:() => cue.resume(),
        adjust:change => cue.adjust(change),
      });
    },
    /** Sound the app makes itself, a piece at a time. Silent where it cannot be carried. */
    stream({channel = 'music', gain} = {}) {
      if (!channels.includes(channel)) throw new TypeError('Unknown channel '+channel);
      const id = ++serial, s = {channel,gain:within(gain,0,4,1),open:false};
      let ended = disposed || !allow.includes(channel) || !sink.open || !sink.push || streams.size >= 2;
      if (!ended) { streams.set(id,s); route(); }
      return Object.freeze({
        get active() { return !ended && s.open; },
        push(samples, rate) {
          if (ended || !s.open || !(samples instanceof Int16Array) || !samples.length || samples.length%2 ||
              !Number.isInteger(rate) || rate < 4000 || rate > 192000) return;
          // At most half a second of interleaved stereo can fit in the mixer.
          send('push',id,samples.subarray(-2*Math.floor(rate/2)),rate);
        },
        stop() { if (ended) return; ended = true; streams.delete(id); if (s.open) send('stop',id); s.open = false; },
      });
    },
    stopAll() { for (const cue of [...cues]) cue.stop(); for (const [id,s] of streams) { if (s.open) send('stop',id); s.open = false; } streams.clear(); },
    dispose() { if (disposed) return; disposed = true; granted = false; service.stopAll(); open(); },
  });
  return {
    service,
    /** Only the host calls this, after its own consent step. */
    grant(value) { if (!disposed && granted !== (value === true)) { granted = value === true; open(); } },
    get granted() { return granted; }, get disposed() { return disposed; },
  };
}

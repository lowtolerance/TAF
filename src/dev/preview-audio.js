import { observeService } from '../services/observation.js';
import { createAudio } from '../services/audio.js';
import { cues, voiceLimit } from './web/percussion.js';

// The app keeps one handle. Only the preview host can change the grant.
// Keep a single batch in flight and coalesce changes to the live voices
// while the HTTP response is blocked. Expired hits never join a backlog.
export function previewAudio(send) {
  let audio = createAudio(), nonce = 0, serial = 0, closed = false;
  let pending = false, ready = false, queued = false, disposed = false, level = 1;
  const live = new Map(), sent = new Map();
  function flush() {
    queued = false;
    if (pending || closed) return;
    const messages = [];
    if (ready) messages.push({op:disposed ? 'revoked' : 'ready'});
    ready = false;
    for (const [token,voice] of sent) if (!live.has(token)) {
      messages.push({op:'stop',voice:voice.id});
      sent.delete(token);
    }
    for (const [token,voice] of live) {
      const previous = sent.get(token);
      if (previous?.level === voice.level) continue;
      messages.push({op:previous ? 'level' : 'start',voice:voice.id,asset:voice.asset,level:voice.level});
      sent.set(token,{id:voice.id,level:voice.level});
    }
    if (messages.length) {
      pending = true;
      send({type:'audioBatch',nonce,messages});
    }
  }
  function schedule() {
    if (queued || pending || closed) return;
    queued = true;
    queueMicrotask(flush);
  }
  const note = phase => observeService(service,'audio',phase);
  const adapter = {
    start(token,asset,ended,{level}) {
      const timer = setTimeout(() => {
        live.delete(token);
        sent.delete(token);
        note('end');
        ended();
      },cues[asset]);
      note('start');
      live.set(token,{id:++serial,asset,level,timer});
      schedule();
    },
    stop(token) {
      note('stop');
      clearTimeout(live.get(token)?.timer);
      live.delete(token);
      schedule();
    },
    setLevel(token,level) {
      live.get(token).level = level;
      schedule();
    },
  };
  function dispose() {
    closed = true;
    audio.dispose();
    sent.clear();
  }
  const service = Object.freeze({
    get supported() { return audio.supported; },
    get blocked() { return pending; },
    get muted() { return audio.muted; },
    supports:channel => audio.supports(channel),
    play:(...args) => audio.play(...args),
    setLevel(channel,value) {
      if (!audio.setLevel(channel,value)) return false;
      level = value;
      return true;
    },
    mute(value) {
      audio.mute(value);
      note(audio.muted ? 'mute' : 'unmute');
    },
    stopAll:() => audio.stopAll(),
    dispose() {
      if (disposed || closed) return;
      ready = audio.supported;
      disposed = true;
      audio.dispose();
      sent.clear();
      schedule();
    },
  });
  return {
    service, dispose,
    configure(message) {
      if (closed || message.nonce <= nonce) return;
      nonce = message.nonce;
      const muted = audio.muted;
      audio.dispose();
      sent.clear();
      ready = message.enabled;
      audio = ready && !disposed ? createAudio({granted:true,consent:true,effects:true,adapter,
        assets:Object.keys(cues),limit:voiceLimit}) : createAudio();
      audio.mute(muted);
      note(audio.supported ? 'ready' : 'disabled');
      if (audio.supported) audio.setLevel('effects',level);
      schedule();
    },
    drain() { pending = false; schedule(); },
  };
}

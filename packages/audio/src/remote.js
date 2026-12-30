// The server's half of a browser session. It sends small events, never audio.
// One batch is in flight at a time, and changes made meanwhile are merged, so a
// slow connection gets the latest state instead of a backlog.
import { createSession } from './session.js';

export function createRemoteAudio({bank, send, limit, allow, now = () => performance.now()/1000}) {
  let nonce = 0, pending = false, queued = false, closed = false, announce = null;
  const live = new Map(), sent = new Map();
  let clear = false;
  const sink = {
    get blocked() { return pending; },
    start(id, asset, options) { live.set(id,{asset,options,level:options.level,paused:false,born:now()}); schedule(); },
    stop(id, immediate) {
      live.delete(id);
      if (immediate && sent.has(id)) sent.get(id).immediate = true;
      schedule();
    },
    ended(id) { live.delete(id); schedule(); },
    clear() { if (session.granted) { clear = true; schedule(); } },
    pause(id) { const v = live.get(id); v.stood = now(); v.paused = true; schedule(); },
    resume(id) { const v = live.get(id); v.born += now()-v.stood; v.paused = false; schedule(); },
    adjust(id, options) { const v = live.get(id); if (v) { v.options = {...v.options,...options}; schedule(); } },
    level(id, level) { const v = live.get(id); if (v) { v.level = level; schedule(); } },
  };
  const session = createSession({bank,sink,limit,allow,now});

  function flush() {
    queued = false;
    if (pending || closed) return;
    const messages = [];
    if (announce) messages.push(announce);
    announce = null;
    if (clear) { clear = false; messages.push({op:'clear'}); sent.clear(); }
    for (const [id,v] of sent) if (!live.has(id)) {
      messages.push({op:'stop',voice:id,...v.immediate && {immediate:true}});
      sent.delete(id);
    }
    for (const [id,v] of live) {
      const old = sent.get(id);
      if (!old) {
        if (v.paused) continue;                 // it starts when it resumes
        const wait = Math.max(0,now()-v.born);
        const message = {op:'start',voice:id,asset:v.asset,...v.options,level:v.level};
        if (message.delayMs || message.maxLateMs !== undefined) {
          // Consume known queue time once. A receiver sets its own audio
          // clock origin on arrival, without comparing unrelated clocks.
          const remaining = (message.delayMs ?? 0)-wait*1000;
          if (remaining < -(message.maxLateMs ?? Infinity)) { live.delete(id); continue; }
          message.delayMs = Math.max(0,remaining);
          if (message.maxLateMs !== undefined) message.maxLateMs += Math.min(0,remaining);
          if (remaining < -50) message.at = (message.at ?? 0)-remaining/1000;
        } else if (wait > .05) message.at = (message.at ?? 0)+wait;
        messages.push(message);
      } else {
        const {gain, pan} = v.options;
        if (old.gain !== gain || old.pan !== pan) messages.push({op:'adjust',voice:id,gain:gain ?? 1,pan:pan ?? 0});
        if (old.level !== v.level) messages.push({op:'level',voice:id,level:v.level});
        if (old.paused !== v.paused) messages.push({op:v.paused ? 'pause' : 'resume',voice:id});
      }
      sent.set(id,{level:v.level,paused:v.paused,gain:v.options.gain,pan:v.options.pan});
    }
    if (!messages.length) return;
    pending = true;
    try {
      const result = send({type:'audioBatch',nonce,messages});
      if (result?.then) Promise.resolve(result).catch(dispose);
    } catch { dispose(); }
  }
  function schedule() {
    if (queued || pending || closed) return;
    queued = true;
    queueMicrotask(flush);
  }
  function dispose() {
    closed = true;
    session.service.dispose();
    sent.clear();
    live.clear();
    announce = null;
  }
  const service = Object.freeze(Object.defineProperties({},{...Object.getOwnPropertyDescriptors(session.service),
    dispose:{enumerable:true,value() { if (session.disposed) return; const told = session.granted; session.service.dispose(); if (told) { announce = {op:'revoked'}; schedule(); } }}}));
  return {
    service,
    /** The caller pressed the button. A grant older than the last one is ignored. */
    configure(message) {
      const {enabled, nonce:next} = message ?? {};
      if (closed || typeof enabled !== 'boolean' || !Number.isSafeInteger(next) || next <= nonce) return;
      nonce = next;
      session.grant(false);
      // Invalidate any queued handshake or voice from the previous grant.
      sent.clear();
      live.clear();
      announce = null;
      clear = false;
      if (!enabled) return;
      if (session.disposed || !bank) announce = {op:'revoked'};
      else { announce = {op:'ready',sounds:bank.describe()}; session.grant(true); }
      schedule();
    },
    /** The transport has taken the last batch. */
    drain() { pending = false; schedule(); },
    dispose,
  };
}

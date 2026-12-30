// A voice handle belongs to a single invocation. Providers own their
// devices. No discovery, retained audio, background listening or auto-play.
function failure(code) {
  return Object.assign(new Error(code),{code});
}

function validate(text,max) {
  if (typeof text!=='string' || text.length>max || !text.trim() ||
      /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text))
    throw failure('VOICE_TEXT');
  return text.trim();
}

export function createVoice(options={}) {
  const {identity,enabled,grant} = options;
  const on = enabled===true;
  if (on && (!(identity?.signal instanceof AbortSignal) ||
      ![identity.tenant,identity.app,identity.user].every(s=>typeof s==='string' &&
        /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(s)) ||
      !Number.isSafeInteger(identity.generation) || identity.generation<1))
    throw failure('VOICE_IDENTITY');
  const {recognize,speak,timeoutMs=30000} = on ? options : {};
  if (![recognize,speak].every(fn=>fn===undefined || typeof fn==='function') ||
      (grant!==undefined && !(grant instanceof AbortSignal)) ||
      !Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>2147483647)
    throw failure('VOICE_CONFIG');

  const signal = identity?.signal ?? new AbortController().signal;
  const access = grant ? AbortSignal.any([signal,grant]) : signal;
  let busy = false;

  async function perform(capture,text,cancel) {
    if (!(capture ? recognize : speak)) throw failure('VOICE_OFF');
    access.throwIfAborted();
    cancel?.throwIfAborted();
    if (busy) throw failure('VOICE_BUSY');
    if (!capture) text = validate(text,8192);
    const timer = new AbortController();
    const active = AbortSignal.any(cancel ? [access,timer.signal,cancel] : [access,timer.signal]);
    const deadline = setTimeout(()=>timer.abort(new DOMException('Voice timeout','TimeoutError')),timeoutMs);
    let stop;
    const stopped = new Promise(resolve=>{ stop=resolve; });
    active.addEventListener('abort',stop,{once:true});
    busy = true;
    try {
      // Start synchronously so a browser can associate a call with its gesture.
      let result;
      try {
        const pending = capture ? recognize({signal:active}) : speak(text,{signal:active});
        result = await Promise.race([pending,stopped]);
      } catch {
        active.throwIfAborted();
        throw failure('VOICE_UNAVAILABLE');
      }
      active.throwIfAborted();
      if (capture) return validate(result,512);
    } finally {
      clearTimeout(deadline);
      active.removeEventListener('abort',stop);
      timer.abort();
      busy = false;
    }
  }

  return Object.freeze({
    signal, access,
    get canListen() { return !access.aborted && !!recognize; },
    get canSpeak() { return !access.aborted && !!speak; },
    listen:(opts={})=>perform(true,undefined,opts.signal),
    speak:(text,opts={})=>perform(false,text,opts.signal)
  });
}

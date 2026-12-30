// Finite local one-shots, in milliseconds. The wire carries IDs only,
// never URLs, user samples, device commands or executable audio code.
export const cues = Object.freeze({kick:250,snare:180,hat:75,clap:170});
export const voiceLimit = 8;

function synthesize(context,asset) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1,Math.ceil(rate*cues[asset]/1000),rate);
  const samples = buffer.getChannelData(0);
  let seed = 47, previous = 0;
  for (let i=0; i<samples.length; i++) {
    const t = i/rate;
    seed = (Math.imul(1664525,seed)+1013904223) >>> 0;
    const noise = seed/2147483648-1;
    const high = (noise-previous)/2;
    previous = noise;
    switch (asset) {
      case 'kick':
        samples[i] = Math.sin(2*Math.PI*(52*t+3*(1-Math.exp(-40*t))))*Math.exp(-21*t);
        break;
      case 'snare':
        samples[i] = (0.7*noise+0.3*Math.sin(2*Math.PI*185*t))*Math.exp(-29*t);
        break;
      case 'hat':
        samples[i] = high*Math.exp(-72*t);
        break;
      case 'clap':
        samples[i] = high*(t<0.03 ? Math.exp(-160*(t%0.015)) : Math.exp(-38*(t-0.03)));
        break;
    }
  }
  return buffer;
}

export function bindSound(button,input,focus,Context=globalThis.AudioContext) {
  let context, nonce = 0, enabled = false, timeout, granted = false;
  const buffers = new Map(), voices = new Map();
  function display(on, title) {
    enabled = on;
    button.setAttribute('aria-pressed',String(on));
    button.title = title;
  }
  function stop(id,ended=false) {
    const voice = voices.get(id);
    if (!voice) return;
    voices.delete(id);
    voice.source.onended = null;
    if (!ended) try { voice.source.stop(); } catch { /* Already stopped. */ }
    try { voice.source.disconnect(); voice.gain.disconnect(); } catch { /* Device lost. */ }
  }
  function mute(notify=true) {
    clearTimeout(timeout);
    display(false,Context ? 'Enable sound' : 'Web Audio unavailable');
    const old = context;
    context = undefined;
    if (granted && notify) input({type:'audio',enabled:false,nonce:++nonce});
    granted = false;
    if (!old) return;
    old.onstatechange = null;
    for (const id of voices.keys()) stop(id);
    buffers.clear();
    try { Promise.resolve(old.close()).catch(()=>{}); } catch { /* Already closed. */ }
  }
  function failed() {
    mute();
    button.title = 'Sound unavailable. Click to retry';
  }
  button.onclick = async event => {
    if (!event.isTrusted || button.disabled) return;
    focus();
    if (context) return mute();
    let current;
    try {
      // Both calls must happen during the user's gesture. A restart can
      // invalidate this particular context while resume() is pending.
      current = context = new Context();
      button.title = 'Starting sound. Click to cancel';
      timeout = setTimeout(failed,5000);
      await current.resume();
      if (current !== context) return;
      if (current.state !== 'running') return failed();
      current.onstatechange = () => {
        if (context === current && current.state !== 'running') failed();
      };
      granted = true;
      input({type:'audio',enabled:true,nonce:++nonce});
    } catch { if (current === context) failed(); }
  };
  function reset(available=false) {
    mute(false);
    button.disabled = !available || !Context;
  }
  function receive({op,nonce:epoch,voice,asset,level,delayMs=0,maxLateMs}) {
    if (!context || !granted || epoch !== nonce) return;
    if (op === 'revoked') return reset();
    if (op === 'ready') {
      clearTimeout(timeout);
      display(true,'Mute sound');
      return;
    }
    if (!enabled || !Number.isSafeInteger(voice) || voice < 1) return;
    if (op === 'stop') return stop(voice);
    if (!Number.isFinite(level) || level<0 || level>1) return;
    try {
      if (op === 'level') {
        const active = voices.get(voice);
        if (active) active.gain.gain.value = level/voiceLimit;
        return;
      }
      if (op !== 'start' || typeof asset !== 'string' || !Object.hasOwn(cues,asset) ||
          voices.has(voice) || voices.size >= voiceLimit ||
          !Number.isFinite(delayMs) || delayMs<0 || delayMs>1000 ||
          (maxLateMs!==undefined && (!Number.isFinite(maxLateMs) || maxLateMs<0 || maxLateMs>1000))) return;
      // Anchor before creating a cold buffer. Only the local audio clock
      // defines the start instant, never a timestamp from the server.
      const when = context.currentTime+delayMs/1000;
      if (!buffers.has(asset)) buffers.set(asset,synthesize(context,asset));
      if (maxLateMs!==undefined && context.currentTime > when+maxLateMs/1000) return;
      const source = context.createBufferSource(), gain = context.createGain();
      voices.set(voice,{source,gain});
      source.buffer = buffers.get(asset);
      gain.gain.value = level/voiceLimit;
      source.connect(gain);
      gain.connect(context.destination);
      source.onended = () => { if (voices.get(voice)?.source === source) stop(voice,true); };
      if (delayMs) source.start(when);
      else source.start();
    } catch { failed(); }
  }
  return {mute, receive, reset};
}

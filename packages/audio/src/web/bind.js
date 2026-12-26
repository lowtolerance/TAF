// The Sound button of a browser terminal. Same shape as the preview's own
// percussion module, so either one can sit behind the button.
import { createPlayer } from './player.js';

export function bindSound(button, input, focus, {load, open = createPlayer} = {}) {
  let player, attempt, timer, nonce = 0, ready = false;
  const supported = Boolean(globalThis.AudioContext);
  const display = (on,title) => { button.setAttribute('aria-pressed',String(on)); button.title = title; };
  function mute(notify = true, title = supported ? 'Enable sound' : 'Web Audio unavailable') {
    const old = player;
    clearTimeout(timer);
    ready = false;
    player = undefined;
    attempt?.abort();
    attempt = undefined;
    old?.close();
    display(false,title);
    if (old && notify) input({type:'audio',enabled:false,nonce:++nonce});
  }
  button.onclick = async event => {
    if (!event.isTrusted || button.disabled || globalThis.document?.hidden) return;
    focus();
    if (attempt) return mute();
    const controller = attempt = new AbortController();
    const lost = () => { if (controller === attempt) mute(true,'Sound unavailable. Click to retry'); };
    button.title = 'Starting sound. Click to cancel';
    timer = setTimeout(lost,5000);
    try {
      const next = await open({load,onlost:lost,signal:controller.signal});
      if (controller !== attempt) return next.close();
      player = next;
      input({type:'audio',enabled:true,nonce:++nonce});
    } catch { lost(); }
  };
  return {
    mute,
    reset(available = false) { mute(false); button.disabled = !available || !supported; },
    receive(message) {
      if (!player || message?.nonce !== nonce) return;
      if (message.op === 'revoked') { mute(false); button.disabled = true; return; }
      if (message.op === 'ready') {
        if (ready || !Array.isArray(message.sounds)) return;
        clearTimeout(timer);
        ready = true;
        display(true,'Mute sound');
      }
      // Raw streams are local to an in-page host. A remote session only
      // controls declared assets through the current handshake.
      if (ready && message.op !== 'open' && message.op !== 'push') player.receive(message);
    },
    get player() { return player; },
  };
}

// The Sound button of a browser terminal. Same shape as the preview's own
// percussion module, so either one can sit behind the button.
import { createPlayer } from './player.js';

export function bindSound(button, input, focus, {load, open = createPlayer} = {}) {
  let player, opening = 0, nonce = 0, granted = false;
  const supported = Boolean(globalThis.AudioContext && globalThis.AudioWorkletNode);
  const display = (on,title) => { button.setAttribute('aria-pressed',String(on)); button.title = title; };
  function mute(notify = true, title = supported ? 'Enable sound' : 'Sound needs HTTPS or localhost') {
    opening++;
    display(false,title);
    if (granted && notify) input({type:'audio',enabled:false,nonce:++nonce});
    granted = false;
    player?.close();
    player = undefined;
  }
  button.onclick = async event => {
    if (!event.isTrusted || button.disabled) return;
    focus();
    if (player || granted) return mute();
    const turn = ++opening;
    button.title = 'Starting sound';
    try {
      const next = await open({load,onlost:() => { if (player === next) mute(true,'Sound unavailable. Click to retry'); }});
      if (turn !== opening) return next.close();
      player = next;
      granted = true;
      input({type:'audio',enabled:true,nonce:++nonce});
    } catch (error) { if (turn === opening) mute(true,(error.message || 'Sound unavailable')+'. Click to retry'); }
  };
  return {
    mute,
    reset(available = false) { mute(false); button.disabled = !available || !supported; },
    receive(message) {
      if (!player || message.nonce !== nonce) return;
      if (message.op === 'revoked') { mute(false); button.disabled = true; return; }
      if (message.op === 'ready') display(true,'Mute sound');
      player.receive(message);
    },
    get player() { return player; },
  };
}

// For an app that runs in the page itself, with no server behind it. The same
// service as everywhere else, joined straight to a player.
import { createSession } from '../session.js';
import { createPlayer } from './player.js';
import { createUnlock } from './unlock.js';

export function createPageAudio({bank, limit, allow, worklet, playbackSession} = {}) {
  const unlock = createUnlock(playbackSession===true);
  let player, opening, attempt;
  const send = message => player?.receive(message);
  const session = createSession({bank,limit,allow,sink:{
    get latencyMs() {
      const context = player?.context;
      return 1000*((context?.baseLatency ?? 0)+(context?.outputLatency ?? 0));
    },
    get blocked() { return player?.blocked; },
    start:(voice,asset,options) => send({op:'start',voice,asset,...options}),
    clear:() => send({op:'clear'}), ended:voice => send({op:'ended',voice}),
    stop:(voice,immediate) => send({op:'stop',voice,immediate}), pause:voice => send({op:'pause',voice}), resume:voice => send({op:'resume',voice}),
    level:(voice,level) => send({op:'level',voice,level}), adjust:(voice,{gain = 1,pan = 0}) => send({op:'adjust',voice,gain,pan}),
    open:(voice,options) => send({op:'open',voice,...options}), push:(voice,samples,rate) => send({op:'push',voice,samples,rate}),
  }});
  function lost() {
    attempt?.abort();
    unlock.release();
    attempt = player = opening = undefined;
    session.grant(false);
  }
  function close() { lost(); session.service.dispose(); }
  const service = Object.freeze(Object.defineProperties({},{...Object.getOwnPropertyDescriptors(session.service),
    dispose:{enumerable:true,value:close}}));
  return {
    service,
    get running() { return Boolean(player); },
    /** Call this from every tap, click and key press. A phone can ignore the first, and another is needed after losing sound. */
    start() {
      if (session.disposed || globalThis.document?.hidden) return Promise.resolve(false);
      unlock.ask();
      if (player || opening) return opening ?? Promise.resolve(true);
      const controller = attempt = new AbortController(), {signal} = controller;
      const onlost = () => { if (attempt === controller) lost(); };
      globalThis.document?.addEventListener('visibilitychange',() => {
        if (document.hidden) onlost();
      },{signal});
      globalThis.window?.addEventListener('pagehide',onlost,{signal});
      opening = createPlayer({load:id => bank.get(id).data,worklet,onlost,signal,resume:unlock.open}).then(next => {
        if (signal.aborted) { next.close(); return false; }
        opening = undefined;
        player = next;
        if (bank) player.receive({op:'ready',sounds:bank.describe()});
        session.grant(true);
        return true;
      },() => { onlost(); return false; });
      return opening;
    },
    close,
  };
}

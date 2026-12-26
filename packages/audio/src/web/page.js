// For an app that runs in the page itself, with no server behind it. The same
// service as everywhere else, joined straight to a player.
import { createSession } from '../session.js';
import { createPlayer } from './player.js';

export function createPageAudio({bank, limit, allow} = {}) {
  let player, opening;
  const send = message => player?.receive(message);
  const session = createSession({bank,limit,allow,sink:{
    start:(voice,asset,options) => send({op:'start',voice,asset,...options}),
    stop:voice => send({op:'stop',voice}), pause:voice => send({op:'pause',voice}), resume:voice => send({op:'resume',voice}),
    level:(voice,level) => send({op:'level',voice,level}), adjust:(voice,{gain = 1,pan = 0}) => send({op:'adjust',voice,gain,pan}),
    open:(voice,options) => send({op:'open',voice,...options}), push:(voice,samples,rate) => send({op:'push',voice,samples,rate}),
  }});
  function lost() { player = undefined; session.grant(false); }
  return {
    service:session.service,
    get running() { return Boolean(player); },
    /** Call this from a click or a key press. Call it again after sound was lost. */
    start() {
      return player ? Promise.resolve(true) : opening ??= createPlayer({load:id => bank.get(id).data,onlost:lost}).then(next => {
        opening = undefined;
        if (session.disposed) { next.close(); return false; }
        player = next;
        if (bank) player.receive({op:'ready',sounds:bank.describe()});
        session.grant(true);
        return true;
      },() => { opening = undefined; return false; });
    },
    close() { session.service.dispose(); player?.close(); player = undefined; },
  };
}

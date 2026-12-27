import { effectPacket, effectCells } from './effects.js';
import { presentation } from '../session/presentation.js';
import { audioState } from '../services/audio-state.js';
import { createAudio } from '../services/audio.js';
import { graphicsMode } from './bitmap.js';

// The trusted host selects exactly one route. No automatic playback on the
// server and no escalation from a failed adapter to a terminal protocol.
export async function negotiateMedia(session,{
  granted=false,consent=false,cacheConsent=false,sounds={},timeout=750,
  host,graphics='text',effects=false,reducedMotion=false,
}={}) {
  const output = presentation.get(session);
  if (!output || typeof session.tryBitmap !== 'function' || session.closed || session.transferring)
    throw TypeError('Expected an idle terminal session');
  if (!Number.isInteger(timeout) || timeout<1 || timeout>2000)
    throw RangeError('Invalid media timeout');
  const report = output.clientReport;
  const permitted = !output.plain && granted===true && consent===true;
  let audio, route='silent';
  if (permitted && host) {
    audio=createAudio({...host,granted:true,consent:true,signal:session.signal});
    route='host';
  } else if (permitted && !output.cells && report?.status==='complete' &&
      report.client.source==='cterm' && Object.keys(sounds ?? {}).length) {
    const {createSyncTermAudio}=await import('../transport/syncterm-audio.js');
    audio=await createSyncTermAudio(session,{sounds,granted:true,consent:true,timeout,cache:cacheConsent===true});
    route='syncterm';
  } else audio=createAudio();

  function snapshot() {
    const state=audioState(audio);
    return Object.freeze({
      route:state.supported ? route : 'silent',
      audio:state,
      graphics:session.closed || session.transferring ? 'text' : graphicsMode(output.graphics(),graphics),
      cacheAllowed:state.supported && route==='syncterm' && cacheConsent===true,
    });
  }
  let disposed=false;
  function effect(spec) {
    const packet=effectPacket(spec,session.cols,session.rows);
    const idle=()=>!disposed && !session.closed && !session.transferring &&
      session.cols===packet.cols && session.rows===packet.rows;
    const quiet=()=>!idle() || output.plain || output.reduced || reducedMotion ||
      output.quality()==='slow' || output.blocked() || output.bitmapBudget()<96;
    let route='static',bytes=0;
    if (permitted && effects===true && !quiet()) {
      const wire=output.sendEffect && Buffer.from(JSON.stringify(packet));
      if (wire && output.sendEffect(wire)) {
        route='client';
        bytes=wire.length;
      } else if (!quiet() && (!wire || wire.length<=output.bitmapBudget())) route='server';
    }
    // Sample from the existing draw loop. Never start another server timer.
    return Object.freeze({route,bytes,packet,
      sample:elapsed=>route==='server' && !quiet() ? effectCells(packet,elapsed) : [],
    });
  }
  return Object.freeze({audio,snapshot,effect,dispose(){disposed=true;audio.dispose();}});
}

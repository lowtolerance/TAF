// Browsers start sound from a gesture, and phones are particular about which.
// Safari ignores a request made as a finger lands and may never settle it, so
// every later gesture asks again for the same context.
const rate = 8000;
function silence() {
  const view = new DataView(new ArrayBuffer(44+rate*2));
  const text = (at,value) => [...value].forEach((ch,i) => view.setUint8(at+i,ch.charCodeAt(0)));
  text(0,'RIFF'); view.setUint32(4,36+rate*2,true); text(8,'WAVEfmt ');
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
  view.setUint32(24,rate,true); view.setUint32(28,rate*2,true);
  view.setUint16(32,2,true); view.setUint16(34,16,true);
  text(36,'data'); view.setUint32(40,rate*2,true);
  return new Blob([view.buffer],{type:'audio/wav'});
}

// Multiple explicitly enabled players may share one page.
let sessions=0, previous;
export function createUnlock(playbackSession=false) {
  let context, settle, quiet, address, owns=false;
  // In Silent mode an iPhone mutes Web Audio but not a media element. Ask for
  // the playback category, and hold it with a silent loop where that is ignored.
  function hold() {
    if (!playbackSession) return;
    if (!owns) {
      owns=true;
      if (sessions++===0) try {
        previous=globalThis.navigator?.audioSession?.type;
        if (previous!==undefined) navigator.audioSession.type='playback';
      } catch { /* Not allowed in this frame. */ }
    }
    if (typeof globalThis.Audio !== 'function') return;
    try {
      if (!quiet) {
        address = URL.createObjectURL(silence());
        quiet = new Audio(address);
        quiet.loop = true;
      }
      if (quiet.paused) quiet.play()?.catch(() => {});
    } catch { /* Web Audio can still play. */ }
  }
  return {
    /** Call from every gesture. */
    ask() {
      hold();
      if (context?.state === 'suspended') context.resume().then(settle,() => {});
    },
    /** Resolves once any request is granted. Rejects if the first is refused outright. */
    open(next) {
      context = next;
      return new Promise((resolve,reject) => {
        settle = resolve;
        next.resume().then(resolve,reject);
      });
    },
    /** Let a waiting player see that it was cancelled, and drop the media element. */
    release() {
      if (owns) {
        owns=false;
        if (--sessions===0) try {
          if (previous!==undefined && navigator.audioSession?.type==='playback')
            navigator.audioSession.type=previous;
        } catch { /* The page lost access to the audio session. */ }
      }
      settle?.();
      context = settle = undefined;
      quiet?.pause();
      if (address) URL.revokeObjectURL(address);
      quiet = address = undefined;
    },
  };
}

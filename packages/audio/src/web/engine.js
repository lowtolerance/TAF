// The messages of a player, acted on by a mixer. The worklet uses this, and so
// does the page itself where a worklet is not allowed.
import { Mixer } from '../mixer.js';
import { sampleOf } from '../sample.js';
import { songOf } from '../fm/player.js';
import { moduleOf } from '../tracker/player.js';

export function createEngine(rate) {
  const assets = new Map(), mixer = new Mixer(assets,rate);
  return {mixer, receive(m,frame = 0) {
    if (m.op === 'asset') {
      assets.set(m.asset.id,m.asset);
      // Decode now, not in the middle of the first note.
      ({sample:sampleOf,module:moduleOf,fm:songOf})[m.asset.kind]?.(m.asset);
    } else if (m.op === 'start') {
      if (m.startFrame !== undefined) {
        const remaining = (m.startFrame-frame)*1000/rate;
        if (remaining < -(m.maxLateMs ?? Infinity)) return;
        mixer.start(m.voice,m.asset,{...m,delayMs:Math.max(0,remaining)});
      } else mixer.start(m.voice,m.asset,m);
    } else if (m.op === 'level') mixer.setLevel(m.voice,m.level);
    else if (m.op === 'adjust') mixer.adjust(m.voice,m);
    else if (m.op === 'open') mixer.open(m.voice,m);
    else if (m.op === 'push') mixer.push(m.voice,m.samples,m.rate);
    else if (m.op === 'clear') mixer.clear();
    else if (m.op === 'stop' && m.immediate) mixer.voices.delete(m.voice);
    else if (m.op === 'stop' || m.op === 'pause' || m.op === 'resume') mixer[m.op](m.voice);
  }};
}

import { Mixer } from '../mixer.js';
import { sampleOf } from '../sample.js';
import { songOf } from '../fm/player.js';
import { moduleOf } from '../tracker/player.js';

class Engine extends AudioWorkletProcessor {
  constructor() {
    super();
    this.assets = new Map();
    this.mixer = new Mixer(this.assets,sampleRate);
    this.port.onmessage = ({data:m}) => {
      try {
        if (m.op === 'asset') {
          this.assets.set(m.asset.id,m.asset);
          // Decode now, not in the middle of the first note.
          if (m.asset.kind === 'sample') sampleOf(m.asset); else if (m.asset.kind === 'module') moduleOf(m.asset); else if (m.asset.kind === 'fm') songOf(m.asset);
        } else if (m.op === 'start') this.mixer.start(m.voice,m.asset,m);
        else if (m.op === 'stop') this.mixer.stop(m.voice);
        else if (m.op === 'pause') this.mixer.pause(m.voice);
        else if (m.op === 'resume') this.mixer.resume(m.voice);
        else if (m.op === 'level') this.mixer.setLevel(m.voice,m.level);
        else if (m.op === 'close') this.closed = true;
      } catch (error) { this.port.postMessage({op:'error',message:String(error?.message)}); }
    };
  }
  process(_, [out]) {
    if (this.closed) return false;
    this.mixer.render(out[0],out[1] ?? new Float32Array(out[0].length),out[0].length);
    return true;
  }
}
registerProcessor('taf-audio',Engine);

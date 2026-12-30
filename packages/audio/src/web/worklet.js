import { createEngine } from './engine.js';

class Engine extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = createEngine(sampleRate);
    this.port.onmessage = ({data:m}) => {
      if (m.op === 'close') { this.closed = true; return; }
      try {
        this.engine.receive(m,currentFrame);
        if (m.op === 'push') this.port.postMessage({op:'drain'});
      } catch (error) { this.port.postMessage({op:'error',message:String(error?.message)}); }
    };
  }
  process(_, [out]) {
    if (this.closed) return false;
    this.engine.mixer.render(out[0],out[1] ?? new Float32Array(out[0].length),out[0].length);
    return true;
  }
}
registerProcessor('taf-audio',Engine);

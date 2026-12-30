// WAV files and raw PCM. Reads 8, 16, 24 and 32-bit integers and 32-bit floats.
export function decodeWav(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const tag = at => String.fromCharCode(...bytes.subarray(at,at+4));
  if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let format, loop, pcm;
  for (let at = 12; at+8 <= bytes.length;) {
    const id = tag(at), size = Math.min(view.getUint32(at+4,true),bytes.length-at-8), body = at+8;
    if (id === 'fmt ' && size >= 16) {
      format = {code:view.getUint16(body,true),channels:view.getUint16(body+2,true),rate:view.getUint32(body+4,true),bits:view.getUint16(body+14,true)};
      if (format.code === 0xfffe && size >= 40) format.code = view.getUint16(body+24,true);
    } else if (id === 'smpl' && size >= 60 && view.getUint32(body+28,true)) loop = [view.getUint32(body+44,true),view.getUint32(body+48,true)+1];
    else if (id === 'data' && !pcm) pcm = {body,size};
    at = body+size+(size&1);
  }
  if (!format || !pcm) throw new Error('WAV file has no audio');
  const {code, channels, rate, bits} = format, width = bits/8;
  if (!((code === 1 && [8,16,24,32].includes(bits)) || (code === 3 && bits === 32))) throw new Error('Unsupported WAV encoding. Use PCM or 32-bit float');
  if (channels < 1 || channels > 2) throw new Error('Use a mono or stereo WAV');
  if (rate < 1000 || rate > 192000) throw new Error('Unsupported WAV sample rate');
  const frames = Math.floor(pcm.size/(width*channels));
  const data = Array.from({length:channels},() => new Float32Array(frames));
  for (let i = 0, at = pcm.body; i < frames; i++) for (let c = 0; c < channels; c++, at += width)
    data[c][i] = code === 3 ? floatSample(view.getFloat32(at,true)) : bits === 8 ? (bytes[at]-128)/128 : bits === 16 ? view.getInt16(at,true)/32768
      : bits === 24 ? (view.getUint16(at,true)|view.getInt8(at+2)<<16)/8388608 : view.getInt32(at,true)/2147483648;
  return {rate,data,loop};
}

function floatSample(value) {
  if (!Number.isFinite(value)) throw new Error('Invalid floating-point sample');
  return Math.max(-1,Math.min(1,value));
}

export function encodeWav(left, right, rate) {
  const bytes = new Uint8Array(44+left.length*4), view = new DataView(bytes.buffer);
  const text = (at,s) => { for (let i = 0; i < 4; i++) bytes[at+i] = s.charCodeAt(i); };
  text(0,'RIFF'); view.setUint32(4,bytes.length-8,true); text(8,'WAVE'); text(12,'fmt ');
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,2,true); view.setUint32(24,rate,true);
  view.setUint32(28,rate*4,true); view.setUint16(32,4,true); view.setUint16(34,16,true); text(36,'data'); view.setUint32(40,left.length*4,true);
  toPcm16(left,right,bytes.subarray(44));
  return bytes;
}
export function toPcm16(left, right, bytes, n = left.length) {
  const view = new DataView(bytes.buffer,bytes.byteOffset);
  for (let i = 0; i < n; i++) {
    view.setInt16(i*4,Math.round(Math.max(-1,Math.min(1,left[i]))*32767),true);
    view.setInt16(i*4+2,Math.round(Math.max(-1,Math.min(1,right[i]))*32767),true);
  }
}

/** Decode once per bank entry, wherever the bank ended up. */
const decoded = new WeakMap();
export function sampleOf(asset) {
  let sample = decoded.get(asset);
  if (!sample) {
    const raw = asset.raw;
    sample = raw ? {rate:raw.rate,data:[raw.bits === 8 ? Float32Array.from(asset.data,b => (b-128)/128)
      : Float32Array.from({length:asset.data.length>>1},(_,i) => ((asset.data[i*2]|asset.data[i*2+1]<<8)<<16>>16)/32768)]} : decodeWav(asset.data);
    decoded.set(asset,sample);
  }
  return sample;
}

export class SampleVoice {
  constructor(asset, rate, {speed = 1} = {}) {
    const {data, rate:own, loop} = sampleOf(asset);
    this.data = data; this.length = data[0].length; this.at = 0;
    this.step = own/rate*speed; this.rate = rate;
    this.loop = asset.loop ? loop && loop[0] < loop[1] && loop[1] <= this.length ? loop : [0,this.length] : null;
  }
  skip(seconds) {
    this.at = seconds*this.rate*this.step;
    if (this.loop && this.at >= this.loop[1]) this.at = this.loop[0]+(this.at-this.loop[0])%(this.loop[1]-this.loop[0]);
  }
  render(left, right, n) {
    const {data, loop, length} = this, end = loop ? loop[1] : length;
    const read = (d,i) => {
      if (loop && i >= end) i = loop[0]+(i-end)%(end-loop[0]);
      return i < 0 || i >= length ? 0 : d[i];
    };
    for (let i = 0; i < n; i++) {
      if (this.at >= end) {
        if (!loop) return false;
        this.at = loop[0]+(this.at-loop[0])%(end-loop[0]);
      }
      const at = Math.floor(this.at), t = this.at-at;
      for (let c = 0; c < 2; c++) {
        const d = data[c] ?? data[0];
        if (c && data.length === 1) { right[i] = left[i]; break; }
        (c ? right : left)[i] = hermite(read(d,at-1),read(d,at),read(d,at+1),read(d,at+2),t);
      }
      this.at += this.step;
    }
    return true;
  }
}
export function hermite(a, b, c, d, t) {
  const m = (c-a)*.5, v = b-c, w = m+v, x = w+v+(d-b)*.5;
  return ((x*t-(w+x))*t+m)*t+b;
}

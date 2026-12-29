// Independent lossless PCM packets. Keep the original [0, ...PCM] form
// whenever packing would expand it. [3, framesLE16, ...blocks] encodes
// 32 stereo frames per block, left followed by right-minus-left. All
// arithmetic wraps at 16 bits. No history, buffering or resampling.
import {validPCM} from './web-audio.js';

const blockSize=32;
const maskFlag=32;

function raw(bytes) {
  const packet=new Uint8Array(bytes.length+1);
  packet.set(bytes,1);
  return packet;
}

export function encodePCM(bytes) {
  if(!validPCM(bytes)) throw RangeError('Invalid PCM');
  if(bytes.length===4) return raw(bytes);
  const samples=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const frames=bytes.length/4;
  const out=new Uint8Array(bytes.length);
  out[0]=3;
  out[1]=frames;
  out[2]=frames>>8;
  const values=new Uint16Array(blockSize);
  const previous=[0,0];
  let pos=3;
  for(let start=0;start<frames;start+=blockSize) {
    const count=Math.min(blockSize,frames-start);
    for(let lane=0;lane<2;lane++) {
      // Zigzag signed deltas. A presence mask saves space on repeated
      // samples or a stable stereo difference, including centered effects.
      let mask=0, nonzero=0, used=0;
      for(let i=0,offset=start*4;i<count;i++,offset+=4) {
        const left=samples.getInt16(offset,true);
        const sample=lane?samples.getInt16(offset+2,true)-left:left;
        const delta=(sample-previous[lane])<<16>>16;
        previous[lane]=sample;
        const value=(delta<<1)^(delta>>15);
        values[i]=value;
        used|=value;
        if(value) {mask|=1<<i;nonzero++;}
      }
      const bits=32-Math.clz32(used);
      const sparse=(count-nonzero)*bits>32;
      const length=1+(sparse?4:0)+Math.ceil((sparse?nonzero:count)*bits/8);
      if(pos+length>out.length) return raw(bytes);
      out[pos++]=bits|(sparse?maskFlag:0);
      if(!bits) continue;
      if(sparse) for(let b=0;b<4;b++) out[pos++]=mask>>>(8*b);
      let word=0, available=0;
      for(let i=0;i<count;i++) {
        if(sparse&&!values[i]) continue;
        word|=values[i]<<available;
        available+=bits;
        while(available>=8) {
          out[pos++]=word;
          word>>>=8;
          available-=8;
        }
      }
      if(available) out[pos++]=word;
    }
  }
  return out.subarray(0,pos);
}

export function decodePCM(packet) {
  if(!(packet instanceof Uint8Array)) throw RangeError('Invalid audio packet');
  if(packet[0]===0 && validPCM(packet.subarray(1))) return packet.subarray(1);
  const frames=packet[1]|packet[2]<<8;
  if(packet[0]!==3 || frames<1 || frames>11025 || packet.length>frames*4)
    throw RangeError('Invalid compressed audio');
  const bytes=new Uint8Array(frames*4);
  const samples=new DataView(bytes.buffer);
  const previous=[0,0];
  let pos=3;
  for(let start=0;start<frames;start+=blockSize) {
    const count=Math.min(blockSize,frames-start);
    for(let lane=0;lane<2;lane++) {
      if(pos>=packet.length) throw RangeError('Missing PCM block');
      const header=packet[pos++], bits=header&~maskFlag;
      const sparse=header&maskFlag;
      if(bits>16 || (sparse&&!bits)) throw RangeError('Invalid PCM width');
      let mask=-1;
      if(sparse) {
        if(pos+4>packet.length) throw RangeError('Missing PCM mask');
        mask=0;
        for(let b=0;b<4;b++) mask|=packet[pos++]<<(8*b);
        if(count<32 && mask>>>count) throw RangeError('Invalid PCM mask');
      }
      let word=0, available=0;
      for(let i=0,offset=start*4;i<count;i++,offset+=4) {
        if(mask&(1<<i)) {
          while(available<bits) {
            if(pos>=packet.length) throw RangeError('Truncated PCM');
            word|=packet[pos++]<<available;
            available+=8;
          }
          const value=word&((1<<bits)-1);
          word>>>=bits;
          available-=bits;
          previous[lane]+=(value>>>1)^-(value&1);
        }
        const sample=previous[lane]+(lane?samples.getInt16(offset,true):0);
        samples.setInt16(offset+2*lane,sample,true);
      }
      if(word) throw RangeError('Invalid PCM padding');
    }
  }
  if(pos!==packet.length) throw RangeError('Unexpected PCM bytes');
  return bytes;
}

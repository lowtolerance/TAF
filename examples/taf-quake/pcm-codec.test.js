import test from 'node:test';
import assert from 'node:assert/strict';
import {encodePCM,decodePCM} from './pcm-codec.js';

function stereo(frames,sample) {
  // An unaligned view also exercises Buffer/typed array offset handling.
  const bytes=new Uint8Array(frames*4+2).subarray(1,-1);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  for(let i=0;i<frames;i++) {
    const [left,right]=sample(i);
    view.setInt16(4*i,left,true);
    view.setInt16(4*i+2,right,true);
  }
  return bytes;
}

function roundtrip(bytes) {
  const original=Uint8Array.from(bytes);
  const packet=encodePCM(bytes);
  assert.deepEqual(Uint8Array.from(bytes),original);
  assert.ok(packet.length<=bytes.length+1);
  assert.deepEqual(decodePCM(packet),original);
  return packet;
}

test('lossless PCM keeps stereo, wraparound, repeated values and the last partial block',()=>{
  const left=[-32768,32767,-1,0,1,16384,-16384];
  for(const count of [1,2,3,7,15,31,32,33,63,64,65,735,11025]) {
    roundtrip(stereo(count,i=>[left[i%7],left[(i+3)%7]]));
    roundtrip(stereo(count,i=>[i*32767,-i*32768]));
    const sparse=roundtrip(stereo(count,i=>i%32===31?[32767,-32768]:[1,0]));
    if(count>=32) assert.equal(sparse[0],3);
  }
});

test('compressed silence, one-sided audio and identical channels decode without packet history',()=>{
  const quiet=roundtrip(new Uint8Array(735*4));
  assert.equal(quiet[0],3);
  assert.ok(quiet.length<60);
  const left=stereo(735,i=>[i*13,0]);
  const center=stereo(735,i=>[i*13,i*13]);
  const first=roundtrip(left);
  roundtrip(stereo(735,i=>[0,i*103]));
  const last=roundtrip(center);
  assert.ok(first.length<left.length/2 && last.length<center.length/3);
  assert.deepEqual(decodePCM(last),center);
  assert.deepEqual(decodePCM(first),left);
});

test('incompressible and tiny audio fall back to original byte framing',()=>{
  assert.deepEqual(roundtrip(Buffer.of(1,2,3,4)),Uint8Array.of(0,1,2,3,4));
  let state=39;
  const next=()=> (state=(Math.imul(1664525,state)+1013904223)>>>0)>>>16;
  for(let width=1;width<=16;width++) {
    const data=stereo(739,()=>[next()>>(16-width),next()>>(16-width)]);
    const packet=roundtrip(data);
    if(width===16) assert.equal(packet[0],0);
  }
});

test('PCM validates sizes and rejects malformed widths, masks, truncation and trailing bytes',()=>{
  for(const input of [null,[],new Uint8Array(),new Uint8Array(5),new Uint8Array(44104)])
    assert.throws(()=>encodePCM(input),RangeError);
  for(const invalid of [
    [],[0],[0,1,2],[9,1,2,3,4],[3,255,255],[3,0,0],
    [3,32,0,17],[3,32,0,32],[3,32,0,33],[3,10,0,33,0,16,0,0,0],
    [3,32,0,0,0,0],[3,2,0,1,128,0],
  ]) assert.throws(()=>decodePCM(Uint8Array.from(invalid)),RangeError);
  const packed=encodePCM(stereo(65,i=>[i*3,0]));
  assert.equal(packed[0],3);
  for(let n=0;n<packed.length;n++) assert.throws(()=>decodePCM(packed.subarray(0,n)),RangeError);
});

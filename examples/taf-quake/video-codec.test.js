import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {pixelEncoder} from './video-codec.js';
import {pixelDecoder} from './web-pixels.js';
import {vectorBytes} from './motion.js';

function picture(seed,width=320,height=200) {
  const indexed=Buffer.alloc(768+width*height);
  for(let i=0;i<indexed.length;i++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    indexed[i]=seed>>>24;
  }
  return {width,height,indexed};
}

async function packet(encoder,frame) {
  let bytes;
  assert.equal(await encoder.send(frame,value=>{bytes=value;}),true);
  return bytes;
}

async function verify(decode,bytes,frame) {
  const decoded=await decode(bytes);
  assert.equal(decoded.width,frame.width);
  assert.equal(decoded.height,frame.height);
  assert.ok(frame.indexed.equals(decoded.indexed));
}

test('lossless motion and palette changes include partial tiles, all indices and resizes',async()=>{
  const encoder=pixelEncoder({deltaPixels:true}),decode=pixelDecoder();
  for(const [width,height] of [[320,200],[328,209],[640,480]]) {
    const frame=picture(44,width,height);
    const key=await packet(encoder,frame);
    assert.equal(key[0],1);
    await verify(decode,key,frame);
    const repeat=await packet(encoder,frame);
    assert.deepEqual([...repeat],[2,1,0]);
    await verify(decode,repeat,frame);
    const tint=picture(44,width,height);
    tint.indexed[767]^=255;
    const colors=await packet(encoder,tint);
    assert.equal(colors[2],3);
    await verify(decode,colors,tint);
    const pan={width,height,indexed:Buffer.from(tint.indexed)};
    tint.indexed.copy(pan.indexed,768,768+width*2+5);
    pan.indexed[pan.indexed.length-1]^=1;
    const delta=await packet(encoder,pan);
    assert.equal(delta[2],1);
    assert.ok(delta.length<key.length/4);
    await verify(decode,delta,pan);
    const cut=picture(66,width,height);
    const next=await packet(encoder,cut);
    assert.equal(next[2],2);
    await verify(decode,next,cut);
  }
});

test('blocked writes never become references and a missing frame requires resync',async()=>{
  let revision=0;
  const encoder=pixelEncoder({deltaPixels:true,refresh:()=>revision}),decode=pixelDecoder();
  const a=picture(1),b=picture(2),c=picture(3);
  await verify(decode,await packet(encoder,a),a);
  assert.equal(await encoder.send(b,()=>false),false);
  const repeat=await packet(encoder,a);
  assert.deepEqual([...repeat],[2,1,0]);
  await verify(decode,repeat,a);
  await packet(encoder,b);
  await assert.rejects(decode(await packet(encoder,c)),/Missing reference/);
  revision++;
  const key=await packet(encoder,c);
  assert.equal(key[0],1);
  await verify(decode,key,c);
  encoder.reset();
  assert.equal((await packet(encoder,c))[0],1);
});

test('refresh is periodic and opt-out viewers always receive independent frames',async()=>{
  const a=picture(123);
  const fast=pixelEncoder({deltaPixels:true});
  const legacy=pixelEncoder();
  for(let i=0;i<91;i++) {
    const bytes=await packet(fast,a);
    assert.equal(bytes[0],i%90===0?1:2);
  }
  for(let i=0;i<2;i++) await verify(pixelDecoder(),await packet(legacy,a),a);
});

test('reject out-of-bounds references, overlong repeats and truncated payloads',async()=>{
  const {width,height}=picture(42);
  const raw=Buffer.alloc(width*height+vectorBytes(width,height));
  raw.writeInt16LE(-1);
  const decode=pixelDecoder();
  await decode(await packet(pixelEncoder(),picture(99)));
  await assert.rejects(decode(Buffer.concat([Buffer.of(2,1,1),deflateSync(raw)])),/vector/);
  await assert.rejects(decode(Buffer.of(2,1,0,1)),/repeat/);
  await assert.rejects(decode(Buffer.of(2,1,3)),/repeat/);
  await assert.rejects(decode(Buffer.of(2,1,9)),/Unknown/);
  await assert.rejects(decode(Buffer.of(2,1,2,255,255)));
});

test('packed palette expansion matches RGBA byte order for every index',async()=>{
  const {expand}=await import('./web-pixels.js');
  const frame=Uint8Array.from({length:1024},(_,i)=>(i*19+17)&255);
  const packed=new Uint8ClampedArray(1024);
  const bytes=new Uint8ClampedArray(1025).subarray(1);
  expand(frame,packed);
  expand(frame,bytes);
  assert.deepEqual(packed,bytes);
});

test('viewer reuse preserves the entire pending draw queue across ring wraps',async()=>{
  const {readyLimit}=await import('./web-pixels.js');
  const encode=pixelEncoder({deltaPixels:true}),decode=pixelDecoder({viewer:true});
  const pending=[];
  for(let i=0;i<50;i++){
    const frame=picture(17,i<31?320:328);
    frame.indexed[850]=Math.floor(i/2);
    frame.indexed[7]^=Math.floor(i/5);
    const result=await decode(await packet(encode,frame));
    pending.push([frame.indexed,result.indexed]);
    for(const [expected,actual] of pending)assert.ok(expected.equals(actual));
    if(pending.length>readyLimit)pending.shift();
  }
});

test('eight worker encoders preserve exact wire bytes across refusals and palette changes',async t=>{
  const {compressors}=await import('./compression.js');
  const pool=compressors();
  t.after(()=>pool.close());
  await Promise.all(Array.from({length:8},async(_,i)=>{
    const a=pixelEncoder({deltaPixels:true}),b=pixelEncoder({deltaPixels:true,compressDelta:pool.encode});
    const first=picture(31+i);
    for(let j=0;j<6;j++){
      const frame=picture(100*i+j);
      if(j%2===0)first.indexed.copy(frame.indexed,0,0,768);
      if(j===3){
        for(const encoder of [a,b])assert.equal(await encoder.send(frame,()=>false),false);
      }else assert.deepEqual(await packet(b,frame),await packet(a,frame));
    }
  }));
});

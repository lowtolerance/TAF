import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {pixelEncoder} from './video-codec.js';
import {readyLimit} from './web-pixels.js';

test('transferred viewer buffers preserve reference frames and survive resync',async t=>{
  const url=new URL('./pixel-worker.js',import.meta.url);
  const worker=new Worker(`
    const {parentPort}=require('node:worker_threads');
    self=globalThis;
    self.postMessage=(data,move)=>parentPort.postMessage(data,move);
    import(${JSON.stringify(url.href)}).then(()=>{
      parentPort.on('message',data=>self.onmessage({data}));
    });
  `,{eval:true});
  t.after(()=>worker.terminate());
  async function decode(bytes,spare){
    const result=once(worker,'message');
    worker.postMessage({bytes,spare},spare?[spare.buffer]:[]);
    return (await result)[0];
  }
  let encoder=pixelEncoder({deltaPixels:true});
  const queue=[];
  for(let i=0;i<60;i++){
    if(i===30){
      assert.equal(await decode(Uint8Array.of(2,99,0)),null);
      encoder=pixelEncoder({deltaPixels:true});
    }
    const width=i<40?320:328, height=200;
    const indexed=Buffer.alloc(width*height+768);
    indexed.fill(i>>2,0,768);
    indexed[800+i%10]=i;
    let bytes;
    await encoder.send({indexed,width,height},b=>{bytes=b;return true;});
    const spare=queue.length>readyLimit?queue.shift().frame.indexed:undefined;
    const frame=await decode(bytes,spare);
    assert.equal(frame.width,width);
    queue.push({indexed,frame});
    for(const item of queue)assert.ok(item.indexed.equals(item.frame.indexed));
  }
});

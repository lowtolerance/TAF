// Capture one native sequence in memory, then compare the old and new
// encoders on exactly the same frames. Verification stays off the timed path.
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {launch} from './engine.js';
import {catalog,workspace} from './storage.js';
import {pixelEncoder} from './video-codec.js';
import {pixelDecoder,expand} from './web-pixels.js';
import {encodePCM,decodePCM} from './pcm-codec.js';

const [engine,dataDir,map='lq_e0m1']=process.argv.slice(2);
const disk=await workspace(await catalog(dataDir),tmpdir(),'comparison');
const width=320,height=200,frames=[],sounds=[];
let client;
try {
  client=launch(engine,disk.cwd,{mode:'solo',map,width,height,fps:30},{
    frame:f=>{if(frames.length<180) frames.push(f);},
    audio:s=>{if(frames.length<180) sounds.push(s);},
  });
  await client.started;
  for(let turn=1;turn<=120;turn++) {
    client.signal.throwIfAborted();
    client.look(turn%20<10?55:-55,0);
    client.press(200,turn%12===1);
    client.press(119,turn%8===0);
    await sleep(50);
  }
} finally {
  await client?.stop();
  await disk.remove();
}

assert.ok(frames.length>100 && sounds.length>100);
let oldVideo=0,newVideo=0,oldAudio=0,newAudio=0;
// Framing estimate for one HTTP/1.1 chunk per media message, excluding
// connection setup, control traffic and TCP/IP on both transports.
const headerBytes=n=>n<126?2:n<65536?4:10;
const streamBytes=n=>n+4+(n+4).toString(16).length+4;
let legacyWire=0,windowsWire=0;
const legacy=pixelEncoder(),optimized=pixelEncoder({deltaPixels:true});
const decode=pixelDecoder();
const before=Buffer.alloc(width*height*4),after=Buffer.alloc(before.length);
for(const frame of frames) {
  await legacy.send(frame,b=>{oldVideo+=b.length;legacyWire+=b.length+headerBytes(b.length);});
  let packet;
  await optimized.send(frame,b=>{packet=b;});
  newVideo+=packet.length;
  windowsWire+=streamBytes(packet.length);
  const result=await decode(packet);
  assert.ok(frame.indexed.equals(result.indexed),'Palette or index mismatch');
  expand(frame.indexed,before);
  expand(result.indexed,after);
  assert.ok(before.equals(after),'Pixel mismatch');
}
for(const bytes of sounds) {
  const packet=encodePCM(bytes);
  oldAudio+=bytes.length+1;
  legacyWire+=bytes.length+1+headerBytes(bytes.length+1);
  windowsWire+=streamBytes(packet.length);
  newAudio+=packet.length;
  assert.ok(bytes.equals(decodePCM(packet)),'Stereo sample mismatch');
}
console.log(JSON.stringify({frames:frames.length,pixels:width*height*frames.length,
  stereoPairs:(oldAudio-sounds.length)/4,oldVideo,newVideo,oldAudio,newAudio,
  legacyWire,windowsWire,windowsWireSavedPercent:+(100*(1-windowsWire/legacyWire)).toFixed(2),
  savedPercent:+(100*(1-(newVideo+newAudio)/(oldVideo+oldAudio))).toFixed(2)}));

// Measure sustained encoder throughput with no dropped frames. Eight
// independent references replay the same trace at staggered positions.
async function replay(deltaPixels) {
  const encoders=Array.from({length:8},()=>pixelEncoder({deltaPixels}));
  const elapsed=[];
  let delivered=0;
  const start=performance.now();
  for(let tick=0;tick<frames.length;tick++) {
    const begin=performance.now();
    await Promise.all(encoders.map((encoder,i)=>{
      const frame=frames[(tick+17*i)%frames.length];
      if(deltaPixels) encodePCM(sounds[(tick+17*i)%sounds.length]);
      return encoder.send(frame,()=>{delivered++;});
    }));
    elapsed.push(performance.now()-begin);
  }
  const duration=performance.now()-start;
  assert.equal(delivered,8*frames.length);
  console.log(JSON.stringify({deltaPixels,delivered,
    meanBatchMs:+(duration/frames.length).toFixed(2),
    p95BatchMs:+elapsed.sort((a,b)=>a-b)[Math.ceil(.95*elapsed.length)-1].toFixed(2)}));
}
await replay(false);
await replay(true);

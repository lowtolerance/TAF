// node test/vectors.mjs path/to/taf-indexed/index.mjs capture.pal8|synthetic out.vec [motion]
// Uses the TAF encoder to make IDX1 streams: u32 length, zlib payload, 64768 expected bytes.
import {openSync,readSync,writeSync,closeSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [lib,cap,out,motion]=process.argv.slice(2);
const {Encoder}=await import(pathToFileURL(resolve(lib)));
const e=new Encoder({id:1,cols:64,rows:24,...(motion?{motion:true}:{})}),i=cap==='synthetic'?0:openSync(cap),o=openSync(out,'w'),b=Buffer.alloc(64768);
// 70 generated frames: a pan, a moving block, palette-only steps and a scene cut.
let step=0;
function synthetic(){
  const k=step++;if(k===70)return 0;
  for(let j=0;j<768;j++)b[j]=(j*37+(k>40&&k<50?k*5:0))&255;
  for(let y=0,p=768;y<200;y++)for(let x=0;x<320;x++,p++){
    const X=x+(k<40?3*k:120),Y=y+(k>55?90:0);
    b[p]=x>=k*2&&x<k*2+24&&y>=80&&y<104?9:(Math.imul((X>>3)*73+(Y>>3)*151+1,2654435761)>>>24)+((X^Y)&3);
  }
  return b.length;
}
const next=()=>cap==='synthetic'?synthetic():readSync(i,b);
let n=0,delta=0,ms=0,key=0,keys=0,max=0;
while(next()===b.length){
  const t=performance.now(),c=e.prepare(b.subarray(0,768),b.subarray(768));c.commit();ms+=performance.now()-t;
  const z=Buffer.from([...c.wire.matchAll(/;([A-Za-z0-9+/=]+)\x1b/g)].map(m=>m[1]).join(''),'base64');
  const l=Buffer.alloc(4);l.writeUInt32LE(z.length);writeSync(o,l);writeSync(o,z);writeSync(o,b);
  if(n++){delta+=z.length;max=Math.max(max,z.length)}
}
closeSync(o);
console.log(JSON.stringify({frames:n,avg:Math.round(delta/(n-1)),max,enc_ms:+(ms/n).toFixed(2)}));

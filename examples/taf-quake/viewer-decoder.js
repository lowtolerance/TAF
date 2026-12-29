import {pixelDecoder,readyLimit} from './web-pixels.js';

// Serial API, just like pixelDecoder. Invalidation discards the caller's
// queue. Its next independent frame resets the worker's prediction base.
export function viewerDecoder(signal){
  let worker,active,fallback;
  const ring=[];
  let slot=0;
  function stop(){
    worker?.terminate();
    worker=null;
    ring.length=0;
    active?.reject(Error('Pixel worker unavailable'));
    active=null;
  }
  try{
    worker=new Worker('./pixel-worker.js',{type:'module'});
    worker.onerror=worker.onmessageerror=stop;
    worker.onmessage=({data})=>{
      const job=active;
      active=null;
      if(!job)return;
      if(!data)return job.reject(Error('Invalid frame'));
      ring[slot]=data.indexed;
      slot=(slot+1)%(readyLimit+1);
      job.resolve(data);
    };
    signal.addEventListener('abort',stop,{once:true});
  }catch{stop();}
  return bytes=>{
    if(signal.aborted)throw Error('Disconnected');
    if(!worker)return (fallback??=pixelDecoder({viewer:true}))(bytes);
    if(active)throw Error('Concurrent pixel decode');
    return new Promise((resolve,reject)=>{
      active={resolve,reject};
      // Only recycle a buffer once all draws using it have left the queue.
      const spare=ring[slot];
      try{worker.postMessage({bytes,spare},spare?[spare.buffer]:[]);}
      catch{stop();}
    });
  };
}

// Pictures decode on another thread. A hostile or enormous file can then only
// lose itself: the worker has a memory limit and is replaced if it stalls.
import {Worker} from 'node:worker_threads';
import {imageType} from './image.js';

export function createDecoder({timeoutMs = 8000} = {}) {
  let worker, serial = 0;
  const waiting = new Map();
  function fail(error) {
    const old = worker;
    worker = undefined;
    old?.terminate();
    for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(error); }
    waiting.clear();
  }
  function start() {
    worker = new Worker(new URL('./image-worker.js',import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:256},execArgv:[]});
    worker.unref();
    const mine = worker;
    worker.on('message',({id,image,error})=>{
      const w = waiting.get(id);
      if (!w) return;
      waiting.delete(id);
      clearTimeout(w.timer);
      if (error) w.reject(new Error(error)); else w.resolve(image);
    });
    worker.on('error',error=>{ if (worker === mine) fail(error); });
    worker.on('exit',()=>{ if (worker === mine) fail(new Error('Image decoder stopped')); });
  }
  return {
    decode(bytes,want) {
      if (!imageType(bytes)) return Promise.reject(new Error('Unsupported image'));
      if (!worker) start();
      return new Promise((resolve,reject)=>{
        const id = ++serial, copy = Uint8Array.from(bytes);
        const timer = setTimeout(()=>fail(new Error('Image took too long to decode')),timeoutMs);
        timer.unref();
        waiting.set(id,{resolve,reject,timer});
        worker.postMessage({id,bytes:copy,want},[copy.buffer]);
      });
    },
    close() { fail(new Error('Browser closed')); },
  };
}

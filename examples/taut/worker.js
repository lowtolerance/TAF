import {serve} from './loop.js';
if(globalThis.self && typeof self.postMessage==='function') {
  const receive=serve(self);
  self.onmessage=({data})=>receive(data);
} else {
  const {parentPort}=await import('node:worker_threads');
  parentPort.on('message',serve(parentPort));
}

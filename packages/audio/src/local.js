// The speakers of the machine that runs the app. Use this only for a session
// at that machine. A remote caller must never be given this service.
import { Worker } from 'node:worker_threads';
import { createSession } from './session.js';

export function createLocalAudio({bank, limit, allow, player, onerror = () => {}} = {}) {
  let worker, closed = false;
  const session = createSession({bank,limit,allow,sink:{
    start:(voice,asset,options) => post({op:'start',voice,asset,options}),
    stop:voice => post({op:'stop',voice}), pause:voice => post({op:'pause',voice}), resume:voice => post({op:'resume',voice}),
    level:(voice,level) => post({op:'level',voice,level}), adjust:(voice,{gain,pan}) => post({op:'adjust',voice,change:{gain,pan}}),
    open:(voice,options) => post({op:'open',voice,options}),
    push(voice,samples,rate) { const copy = Int16Array.from(samples); post({op:'push',voice,samples:copy,rate},[copy.buffer]); },
  }});
  function post(message, move) { try { worker?.postMessage(message,move); } catch { /* It has already gone. */ } }
  function lost(error) {
    if (closed) return;
    worker = undefined;
    session.grant(false);
    onerror(error);
  }
  // The mixer has its own thread, so a busy app cannot make the music stutter.
  const current = worker = new Worker(new URL('./local-worker.js',import.meta.url),{workerData:{assets:bank?.assets ?? new Map(),player},execArgv:[]});
  current.unref();
  current.on('message',m => { if (m.op === 'lost') lost(new Error(m.message)); });
  current.on('error',lost);
  session.grant(true);
  return {
    service:session.service,
    async close() {
      if (closed) return;
      session.service.dispose();
      closed = true;
      post({op:'close'});
      await Promise.race([new Promise(done => current.once('exit',done)),new Promise(done => setTimeout(done,600))]);
      await current.terminate();
    },
  };
}

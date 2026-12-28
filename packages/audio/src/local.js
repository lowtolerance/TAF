// The speakers of the machine that runs the app. Use this only for a session
// at that machine. A remote caller must never be given this service.
import { Worker } from 'node:worker_threads';
import { createSession } from './session.js';

export function createLocalAudio({bank, limit, allow, player, onerror = () => {}} = {}) {
  const latencyMs = 60; // Mixer lead, excluding the output device.
  let worker, closed = false, pending = 0;
  const session = createSession({bank,limit,allow,sink:{
    latencyMs, get blocked() { return pending >= 8; },
    start:(voice,asset,options) => post({op:'start',voice,asset,options,
      due:options.delayMs || options.maxLateMs!==undefined ? performance.now()+(options.delayMs ?? 0) : undefined}),
    stop:(voice,immediate) => post({op:'stop',voice,immediate}), clear:() => post({op:'clear'}),
    pause:voice => post({op:'pause',voice}), resume:voice => post({op:'resume',voice}),
    level:(voice,level) => post({op:'level',voice,level}), adjust:(voice,{gain,pan}) => post({op:'adjust',voice,change:{gain,pan}}),
    open:(voice,options) => post({op:'open',voice,options}),
    push(voice,samples,rate) {
      if (!worker || pending >= 8) return;
      const copy = Int16Array.from(samples);
      post({op:'push',voice,samples:copy,rate},[copy.buffer]);
    },
  }});
  function post(message, move) {
    if (!worker) return;
    // If the mixer has stopped draining commands, fail silent rather than
    // accumulating a queue that could play after the app has moved on.
    if (pending >= 256) return lost(new Error('Audio worker stalled'));
    try { worker.postMessage(message,move); pending++; }
    catch (error) { lost(error); }
  }
  function lost(error) {
    if (closed || !worker) return;
    const current = worker;
    worker = undefined;
    session.grant(false);
    current.terminate().catch(() => {});
    try { onerror(error); } catch { /* Diagnostics must not end the app. */ }
  }
  // The mixer has its own thread, so a busy app cannot make the music stutter.
  const current = worker = new Worker(new URL('./local-worker.js',import.meta.url),{workerData:{latencyMs,assets:bank?.assets ?? new Map(),player},execArgv:[]});
  current.on('message',m => {
    if (m.op === 'lost') lost(new Error(m.message));
    if (m.op === 'drain') pending--;
  });
  current.once('error',lost);
  const exited = new Promise(resolve => current.once('exit',() => {
    resolve();
    lost(new Error('Audio worker exited'));
  }));
  current.unref();
  session.grant(true);
  return {
    service:session.service,
    async close() {
      if (closed) return;
      closed = true;
      session.service.dispose();
      post({op:'close'});
      let timer;
      await Promise.race([exited,new Promise(done => { timer = setTimeout(done,600); })]);
      clearTimeout(timer);
      await current.terminate();
    },
  };
}

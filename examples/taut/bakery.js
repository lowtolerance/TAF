// Finished and half-finished notes, and the workers that compute them.
import {createLoop} from './loop.js';
import {RATE,SECONDS,SHAPE_EVERY,beadsFor} from './string.js';
import workerText from './worker-text.js';

const total=Math.round(SECONDS*RATE), keep=60;

async function openWorkers(onMessage,onFail) {
  const count=Math.max(1,Math.min(3,(globalThis.navigator?.hardwareConcurrency??4)-1));
  const list=[];
  if(workerText && typeof Worker==='function') {
    const url=URL.createObjectURL(new Blob([workerText],{type:'text/javascript'}));
    for(let i=0;i<count;i++) {
      const worker=new Worker(url), lane={jobs:0,post:data=>worker.postMessage(data),close:()=>worker.terminate()};
      worker.onmessage=({data})=>onMessage(data);
      worker.onerror=()=>onFail();
      list.push(lane);
    }
  } else if(!workerText && globalThis.process?.versions?.node) {
    const {Worker:Thread}=await import('node:worker_threads');
    for(let i=0;i<count;i++) {
      const worker=new Thread(new URL('./worker.js',import.meta.url));
      worker.unref();
      worker.on('message',onMessage); worker.on('error',onFail);
      list.push({jobs:0,post:data=>worker.postMessage(data),close:()=>worker.terminate()});
    }
  }
  return list;
}

export async function createBakery({workers=true}={}) {
  const notes=new Map(), byId=new Map(), queue=[];
  let serial=0, lanes=[], inline, clock=0, steps=0, closed=false;

  function receive(message) {
    const note=byId.get(message.id);
    if(!note) return;
    if(message.error) { console.warn('TAUT: '+message.error); note.failed=message.error; settle(note); return; }
    note.sound.set(message.sound,message.from);
    note.shapes.set(message.shapes,message.first*note.width);
    note.ready=message.from+message.sound.length;
    steps+=message.sound.length;
    if(message.done) settle(note);
  }
  function settle(note) {
    note.done=true;
    byId.delete(note.id);
    if(note.lane) note.lane.jobs--;
    note.lane=undefined;
    dispatch();
  }
  function fallBack() {
    // A page policy can refuse workers. Restart unfinished notes on this thread.
    if(inline || closed) return;
    for(const lane of lanes) lane.close();
    lanes=[];
    inline=createLoop(receive);
    for(const note of byId.values()) { note.lane=undefined; if(!queue.includes(note)) queue.unshift(note); }
    dispatch();
  }
  function start(note,lane) {
    const data={id:note.id,urgent:note.urgent,...note.options};
    note.started=true;
    if(lane) { note.lane=lane; lane.jobs++; lane.post(data); } else inline.add(data);
  }
  function dispatch() {
    if(closed) return;
    queue.sort((a,b)=>b.urgent-a.urgent);
    while(queue.length) {
      const note=queue[0];
      if(inline) { if(inline.busy && !note.urgent) return; queue.shift(); start(note); continue; }
      const lane=lanes.reduce((a,b)=>b.jobs<a.jobs?b:a);
      if(lane.jobs && !note.urgent) return;
      queue.shift(); start(note,lane);
    }
  }
  try { if(workers) lanes=await openWorkers(receive,fallBack); } catch { /* Use this thread. */ }
  if(!lanes.length) inline=createLoop(receive);

  return {
    /** Physics steps taken so far, across every worker. */
    get steps() { return steps; },
    get pending() { return byId.size; },
    get(options,urgent=false) {
      const key=JSON.stringify(options);
      let note=notes.get(key);
      if(note) {
        note.used=++clock;
        if(urgent && !note.started && !note.urgent) { note.urgent=true; dispatch(); }
        return note;
      }
      const n=beadsFor(options.hz), width=n+2;
      note={id:++serial,key,options,urgent,n,width,total,ready:0,done:false,started:false,used:++clock,
        sound:new Float32Array(total),shapes:new Int16Array(Math.ceil(total/SHAPE_EVERY)*width)};
      notes.set(key,note); byId.set(note.id,note); queue.push(note);
      if(notes.size>keep) {
        const old=[...notes.values()].filter(x=>x.done).sort((a,b)=>a.used-b.used)[0];
        if(old) notes.delete(old.key);
      }
      dispatch();
      return note;
    },
    /** Drop work nobody needs any more. */
    prune(wanted) {
      for(const note of [...byId.values()]) {
        if(note.urgent || wanted(note)) continue;
        notes.delete(note.key); byId.delete(note.id);
        const i=queue.indexOf(note);
        if(i>=0) queue.splice(i,1);
        else if(note.lane) { note.lane.post({cancel:note.id}); note.lane.jobs--; }
        else inline?.cancel(note.id);
      }
      dispatch();
    },
    /** Spare time for hosts without workers. */
    idle(ms=6) {
      if(!inline) return;
      const end=performance.now()+ms;
      while(performance.now()<end && inline.slice(64)) { /* keep going */ }
    },
    close() { closed=true; for(const lane of lanes) lane.close(); inline?.free(); byId.clear(); notes.clear(); },
  };
}

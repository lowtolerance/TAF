// Runs note jobs in small pieces, most urgent first. The same loop serves a
// worker and, where workers are unavailable, spare time on the app's thread.
import {createNote} from './string.js';

export function createLoop(send) {
  const jobs=new Map();
  return {
    get busy() { return jobs.size>0; },
    async add({id,urgent,...options}) {
      const job={id,urgent,note:undefined,cancelled:false};
      jobs.set(id,job);
      try {
        const note=await createNote(options);
        if(job.cancelled) note.free(); else job.note=note;
      } catch(error) { jobs.delete(id); send({id,error:String(error?.message??error)}); }
    },
    cancel(id) {
      const job=jobs.get(id);
      if(!job) return;
      job.cancelled=true; job.note?.free(); jobs.delete(id);
    },
    /** One bounded piece of work. False while jobs are still opening. */
    slice(steps=256) {
      let job;
      for(const next of jobs.values()) if(next.note && (!job || next.urgent && !job.urgent)) job=next;
      if(!job) return false;
      const {note}=job, part=note.run(steps), done=note.step>=note.total;
      if(done) { note.free(); jobs.delete(job.id); }
      send({id:job.id,...part,done},[part.sound.buffer,part.shapes.buffer]);
      return true;
    },
    free() { for(const id of [...jobs.keys()]) this.cancel(id); },
  };
}

/** Attach a loop to a worker's message port, yielding between pieces. */
export function serve(port) {
  const loop=createLoop((message,transfer)=>port.postMessage(message,transfer));
  const {port1,port2}=new MessageChannel();
  let waiting=false;
  const wake=()=>{ if(!waiting) { waiting=true; port2.postMessage(0); } };
  port1.onmessage=()=>{
    waiting=false;
    if(loop.slice()) wake();
    else if(loop.busy) setTimeout(wake,2);
  };
  return data=>{ if(data.cancel) loop.cancel(data.cancel); else { loop.add(data); wake(); } };
}

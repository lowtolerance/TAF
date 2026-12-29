import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {deflateSync} from 'node:zlib';
import {motionEncode} from './motion.js';

// Keep the original packet format. The parent alone advances a viewer's
// reference after the socket accepts a packet. Workers are stateless.
if(!isMainThread && workerData==='quake-compress'){
  const table=new Int32Array(32768);
  parentPort.on('message',({image,base,width,height,colors})=>{
    try{
      const delta=motionEncode(image,base,width,height,table);
      const bytes=deflateSync(colors?Buffer.concat([colors,delta]):delta,{level:1,chunkSize:65536});
      parentPort.postMessage({bytes},[bytes.buffer]);
    }catch(error){parentPort.postMessage({error:error.message});}
  });
}
export function compressors(count=2){
  const lanes=Array.from({length:count},()=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:'quake-compress',execArgv:[]});
    const jobs=[];
    let failed;
    const fail=error=>{
      failed=error;
      for(const job of jobs.splice(0))job.reject(error);
    };
    worker.on('error',fail);
    worker.once('exit',()=>fail(Error('Compression worker stopped')));
    worker.on('message',({bytes,error})=>{
      const job=jobs.shift();
      if(!job)return;
      if(error)job.reject(Error(error));
      else job.resolve(bytes);
    });
    return {worker,jobs,submit(data){
      return new Promise((resolve,reject)=>{
        if(failed)return reject(failed);
        worker.postMessage(data);
        jobs.push({resolve,reject});
      });
    }};
  });
  return {
    encode:data=>lanes.reduce((a,b)=>a.jobs.length<=b.jobs.length?a:b).submit(data),
    close:()=>Promise.all(lanes.map(lane=>lane.worker.terminate()))
  };
}

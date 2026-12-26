import {resolve} from 'node:path';
import {Worker} from 'node:worker_threads';
import {ProjectError} from './compiler.js';

// One compiler per preview project. A slow type check must never block
// input, network drains, or an active worker's scheduled paints.
export function createPreviewBuilder(directory) {
  const worker = new Worker(new URL('./build-worker.js',import.meta.url),{
    workerData:resolve(directory),execArgv:[],
  });
  const pending = new Set();
  let stopped, closing;
  function fail(message) {
    stopped ??= new ProjectError('TAF_COMPILER',message);
    for (const job of pending) job.reject(stopped);
    pending.clear();
  }
  worker.on('error',()=>fail('Preview compiler failed. Restart the development server.'));
  worker.on('exit',()=>fail('Preview compiler stopped.'));
  worker.on('message',({build,error})=>{
    // Worker requests and results are strictly ordered.
    const [job] = pending;
    if (!job) return;
    pending.delete(job);
    if (error) job.reject(new ProjectError(error.code,error.message,error.diagnostics));
    else job.resolve(build);
  });
  return {
    build() {
      if (stopped) return Promise.reject(stopped);
      const job = Promise.withResolvers();
      pending.add(job);
      worker.postMessage('build');
      return job.promise;
    },
    close() {
      fail('Preview compiler closed.');
      return closing ??= worker.terminate().then(()=>{});
    },
  };
}

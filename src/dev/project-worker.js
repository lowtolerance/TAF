import {Worker} from 'node:worker_threads';

// Keep the CLI's local project environment by default. The hosted preset
// reduces accidental exposure and requests V8 generation limits. Threads
// still share process privileges, cwd and memory outside the JS heap.
export function projectWorker(script,workerData,hosted,onOverflow) {
  const options = {workerData,execArgv:[],stdout:true,stderr:true};
  if (hosted) {
    options.env = process.platform==='win32' ? {SystemRoot:process.env.SystemRoot} : {};
    options.resourceLimits = {maxOldGenerationSizeMb:256,maxYoungGenerationSizeMb:32};
  }
  const worker = new Worker(script,options);
  // Combine both streams and discard the text. Enforce this in the host,
  // independently of the project's logger and before a quiet worker can
  // occupy the preview slot for the remainder of its lifetime.
  let remaining = 256*1024;
  function consume(chunk) {
    if (remaining<0) return;
    remaining -= chunk.byteLength;
    if (remaining<0) {
      onOverflow('Hosted preview output exceeded 256 KiB.');
      void worker.terminate();
    }
  }
  for (const stream of [worker.stdout,worker.stderr]) {
    if (hosted) stream.on('data',consume);
    else stream.resume();
  }
  return worker;
}

import {Worker} from 'node:worker_threads';

// Keep the CLI's local project environment by default. The hosted preset
// reduces accidental exposure and requests V8 generation limits. Threads
// still share process privileges, cwd and memory outside the JS heap.
export function projectWorker(script,workerData,hosted) {
  const options = {workerData,execArgv:[],stdout:true,stderr:true};
  if (hosted) {
    options.env = process.platform==='win32' ? {SystemRoot:process.env.SystemRoot} : {};
    options.resourceLimits = {maxOldGenerationSizeMb:256,maxYoungGenerationSizeMb:32};
  }
  const worker = new Worker(script,options);
  worker.stdout.resume();
  worker.stderr.resume();
  return worker;
}

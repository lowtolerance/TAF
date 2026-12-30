import {getHeapStatistics} from 'node:v8';
import {serveWorker} from '@lowtolerance/taf/runtime/process';

serveWorker(()=>input=>{
  if (input==='block') {
    // The parent should terminate this worker first. Bound the loop even if
    // the parent disappears or its deadline enforcement regresses.
    const stop = performance.now()+2000;
    while (performance.now()<stop) { /* simulate unresponsive trusted code */ }
  }
  return {heap:getHeapStatistics().heap_size_limit,flags:process.execArgv};
});

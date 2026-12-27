// Synthetic Studio step previews and inspectors in one process. Live workers,
// compilers and actual network or terminal latency are outside this workload.
import {parseArgs} from 'node:util';
import {studioBatch} from './studio-batch.mjs';

const {quick,diagnose} = parseArgs({options:{quick:{type:'boolean'},diagnose:{type:'boolean'}}}).values;
const {peak,active,elapsedMs,...result}=await studioBatch({callers:quick ? 4 : 200,diagnose});
global.gc?.();
const heapMiB = global.gc ? Math.round(process.memoryUsage().heapUsed/10485.76)/100 : undefined;
console.log(JSON.stringify({peak,active,elapsedMs,heapMiB,...result}));

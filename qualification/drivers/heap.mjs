// Loaded ahead of an app's own load tool with node --expose-gc --import. Reports live heap, changes nothing else.
import {appendFileSync} from 'node:fs';
import {isMainThread} from 'node:worker_threads';
const start = performance.now(), file = process.env.QUALIFY_HEAP;
// Worker threads load this too, and have heaps of their own.
if (file && globalThis.gc && isMainThread) setInterval(() => {
  gc(); gc();
  const {heapUsed:live,external,rss} = process.memoryUsage();
  appendFileSync(file,JSON.stringify({seconds:(performance.now()-start)/1000,live,external,rss})+'\n');
},30000).unref();

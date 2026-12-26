// Loaded ahead of an app's own load tool with node --expose-gc --import. Reports live heap, changes nothing else.
import {appendFileSync} from 'node:fs';
const start = performance.now(), file = process.env.QUALIFY_HEAP;
if (file && globalThis.gc) setInterval(() => {
  gc(); gc();
  appendFileSync(file,JSON.stringify({seconds:(performance.now()-start)/1000,live:process.memoryUsage().heapUsed})+'\n');
},30000).unref();

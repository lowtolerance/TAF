// Local CPU-path microbenchmark. Includes cell composition and diff encoding,
// excludes network delivery, client paint and input handling.
import { composeTransition } from '@lowtolerance/taf/ui/transition';
import { Screen } from '@lowtolerance/taf/term/screen';
import { encodeCP437 } from '@lowtolerance/taf/term/cp437';

for (const [cols,rows] of [[80,25],[132,43]]) {
  const a = new Screen(cols,rows), b = new Screen(cols,rows);
  for (let y = 0; y < rows; y++) {
    a.put(0,y,'Friends '.repeat(cols/8+1),{fg:14});
    b.put(0,y,'Reading '.repeat(cols/8+1),{fg:7});
  }
  for (const transition of ['wipe','slide']) {
    for (const encoding of ['utf8','cp437']) {
      const caps = {encoding,color:16}, sink = new Screen(cols,rows);
      const times = [];
      let bytes = 0;
      for (let i = -40; i < 400; i++) {
        const progress = Math.abs((i+40)%40-20)/20;
        const start = performance.now();
        sink.restore(composeTransition(a,b,progress,{transition}));
        const diff = sink.render(caps);
        const size = encoding === 'utf8' ? Buffer.byteLength(diff) : encodeCP437(diff).length;
        if (i < 0) continue;
        times.push(performance.now()-start);
        bytes += size;
      }
      times.sort((x,y)=>x-y);
      console.log(JSON.stringify({node:process.version,cols,rows,transition,encoding,frames:times.length,
        p50Ms:times[199],p95Ms:times[379],p99Ms:times[395],bytes}));
    }
  }
}

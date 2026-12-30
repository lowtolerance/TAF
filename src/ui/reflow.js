import { measure } from '../term/measure.js';

// Keep the same runs for measurement, line breaks and paint. Never split a
// cluster at a wrap or pass joined emoji through the legacy code-point path.
export function paragraphs(text,encoding) {
  const profile = {width:'grapheme',encoding};
  return text.split(/\r\n?|\n/).map(line => {
    const runs = measure(line,profile);
    return {runs,width:runs.reduce((n,run)=>n+run.cells,0)};
  });
}

export function reflow(paragraphs,width,mode) {
  const lines = [];
  if (!width) return lines;
  for (const {runs} of paragraphs) {
    if (!runs.length) lines.push({runs:[],width:0});
    let from = 0;
    while (from<runs.length) {
      let end=from, used=0, space=-1, before=0;
      while (end<runs.length) {
        const {display,cells} = runs[end];
        if (mode==='word' && display===' ' && end>from) {
          space = end;
          before = used;
        }
        if (used+cells>width) break;
        used += cells;
        end++;
      }
      if (end===from) {
        lines.push({runs:[{display:'?',cells:1}],width:1});
        from++;
      } else if (end<runs.length && space>from) {
        lines.push({runs:runs.slice(from,space),width:before});
        from=space+1;
      } else {
        lines.push({runs:runs.slice(from,end),width:used});
        from=end;
      }
    }
  }
  return lines;
}

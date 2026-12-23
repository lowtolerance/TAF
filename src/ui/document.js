import {measure} from '../term/measure.js';

// A logical position belongs to the source block, independent of screen size
// and encoding. Paginate only as far as the requested rows plus one anchor.
export function createDocument(blocks) {
  const index = new Map(), source = [];
  let total = 0;
  for (const {id,text} of blocks) {
    if (typeof id!=='string' || !/^[a-zA-Z0-9_.-]{1,96}$/.test(id) || index.has(id) ||
        typeof text!=='string') throw TypeError('Invalid document block');
    total += text.length;
    if (index.size>=1024 || text.length>8192 || total>262144) throw RangeError('Document limit exceeded');
    index.set(id,index.size);
    source.push({id,text});
  }
  function position(anchor) {
    if (anchor===undefined) return [0,0];
    const i = index.get(anchor.id);
    if (i===undefined || !Number.isSafeInteger(anchor.offset) || anchor.offset<0 ||
        anchor.offset>source[i].text.length) throw RangeError('Invalid document position');
    return [i,anchor.offset];
  }
  function* rows(width,profile,anchor) {
    const [first,offset] = position(anchor);
    for (let i=first;i<source.length;i++) {
      const {id,text} = source[i];
      let start = 0, line = '', cells = 0;
      const from = i===first ? offset : 0;
      for (const run of measure(text,profile)) {
        const newline = /^[\r\n]+$/.test(text.slice(run.start,run.end));
        if (newline || cells && cells+run.cells>width) {
          const boundary = newline ? run.end : run.start;
          if (from<boundary) yield {id,offset:start,text:line};
          start = boundary;
          cells = 0;
          line = '';
          if (newline) continue;
        }
        line += run.cells>width ? '?' : run.display;
        cells += Math.min(run.cells,width);
      }
      yield {id,offset:start,text:line};
    }
  }
  return Object.freeze({
    viewport({width,height,profile,anchor}) {
      if (!Number.isInteger(width) || width<1 || width>300 ||
          !Number.isInteger(height) || height<1 || height>120) throw RangeError('Invalid viewport');
      const lines = [];
      for (const row of rows(width,profile,anchor)) {
        if (lines.length===height) return {lines,next:{id:row.id,offset:row.offset}};
        lines.push(row);
      }
      return {lines};
    },
    find(query,after) {
      if (typeof query!=='string' || !query || query.length>256) throw RangeError('Invalid query');
      const [first,offset] = position(after);
      for (let i=first;i<source.length;i++) {
        const {id,text} = source[i];
        const hit = text.indexOf(query,i===first && after ? offset+1 : 0);
        if (hit!==-1) return {id,offset:hit};
      }
    },
  });
}

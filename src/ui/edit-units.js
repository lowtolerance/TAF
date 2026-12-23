import {measure} from '../term/measure.js';

// Cursor indices count source clusters. Each run links a single insertion
// point to its UTF-16 source offset and to a cell on a particular row.
export function editUnits(text,profile,maxLength=Infinity) {
  const runs = measure(text,profile);
  const chars = [], lines = [{start:0,cells:0}];
  let length = 0;
  for (const run of runs) {
    const ch = text.slice(run.start,run.end);
    const size = ch.length===1 ? 1 : [...ch].length;
    if (length+size>maxLength) break;
    length += size;
    const line = lines.at(-1);
    run.row = lines.length-1;
    run.col = line.cells;
    chars.push(ch);
    if (ch==='\n') {
      line.end = chars.length-1;
      lines.push({start:chars.length,cells:0});
    } else line.cells += run.cells;
  }
  runs.length = chars.length;
  lines.at(-1).end = chars.length;
  return {runs,chars,lines,length,encoding:profile.encoding};
}

export function positionAt({runs,lines},index) {
  const run = runs[index];
  return run ? {row:run.row,col:run.col,caret:run.cells} :
    {row:lines.length-1,col:lines.at(-1).cells,caret:1};
}

// The continuation cell of a wide glyph belongs to its leading edge.
export function indexAt({runs,lines},row,col) {
  const line = lines[row];
  let index = line.start;
  while (index<line.end && runs[index].col+runs[index].cells<=col) index++;
  return index;
}

// Inserting a combining mark or joining two lines can merge adjacent
// clusters. Store reversible source deltas, then recompute boundaries and
// snap the new caret forward if it landed inside a merged cluster.
export function sourceEdit(state,at,count,insert) {
  const offset = i=>state.units.runs[i]?.start ?? state.value.length;
  const start = offset(at);
  return {at:start,removed:state.value.slice(start,offset(at+count)),inserted:insert,before:state.cursor};
}

export function applySourceEdit(state,change,reverse) {
  const {at,removed,inserted,before} = change;
  const take = reverse ? inserted : removed, put = reverse ? removed : inserted;
  state.value = state.value.slice(0,at)+put+state.value.slice(at+take.length);
  state.units = editUnits(state.value,{width:'grapheme',encoding:state.units.encoding});
  state.cursor = reverse ? before : 0;
  if (!reverse) {
    const runs = state.units.runs;
    while (state.cursor<runs.length && runs[state.cursor].start<at+put.length) state.cursor++;
  }
}

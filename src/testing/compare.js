import {isDeepStrictEqual} from 'node:util';

const validSize = (cols,rows)=>Number.isInteger(cols) && cols>=1 && cols<=300 &&
  Number.isInteger(rows) && rows>=1 && rows<=120;

// Runs hold complete cells, including empty wide-glyph continuations. Exclude
// transport metadata, timestamps, app results and pointer revisions from goldens.
export function snapshotCapture({frame,semantics,wireBase64},{wire=false}={}) {
  if (typeof wire !== 'boolean') throw TypeError('Expected a boolean wire option');
  const {cols,rows,ch,fg,bg,at,cursor} = frame;
  if (!validSize(cols,rows) || [ch,fg,bg,at].some(a=>a?.length!==cols*rows) ||
      (wire && typeof wireBase64!=='string')) throw TypeError('Invalid captured frame or wire data');
  const runs = [];
  let last;
  for (let i=0;i<cols*rows;i++) {
    if (last && last[1]===ch[i] && last[2]===fg[i] && last[3]===bg[i] && last[4]===at[i])
      last[0]++;
    else {
      last = [1,ch[i],fg[i],bg[i],at[i]];
      runs.push(last);
    }
  }
  // Optional semantic fields can be undefined. Detach them exactly as saved.
  return {schema:1,cols,rows,cursor:{...cursor},runs,
    semantics:JSON.parse(JSON.stringify(semantics)),...(wire && {wireBase64})};
}

// Automatic semantic snapshots omit input/editor values and cap each string.
// Restrict saved items to the same flat data, including optional descriptions.
function validItem(item) {
  if (typeof item?.role!=='string' || typeof item.label!=='string' ||
      typeof item.focused!=='boolean' || typeof item.disabled!=='boolean' ||
      !Array.isArray(item.actions) || item.actions.length>4 ||
      !item.actions.every(a=>['activate','select','edit','toggle'].includes(a))) return false;
  for (const [key,value] of Object.entries(item)) {
    if (key==='actions') continue;
    if (key==='value' && (item.masked || item.role==='input' || item.role==='editor')) return false;
    if (key==='focusOrder') {
      if (!Number.isSafeInteger(value) || value<1) return false;
    } else if (['focused','disabled','checked','modal','required','invalid','masked'].includes(key)) {
      if (typeof value!=='boolean') return false;
    } else if (!['role','label','value','description','language','group'].includes(key) ||
        typeof value!=='string' || value.length>512) return false;
  }
  return true;
}

// Validate sizes before expanding a saved fixture. Each run shares one cell.
function unpack(snapshot) {
  const {schema,cols,rows,cursor,runs,semantics,wireBase64} = snapshot;
  if (schema!==1 || Object.keys(snapshot).some(k=>
      !['schema','cols','rows','cursor','runs','semantics','wireBase64'].includes(k)) ||
      !validSize(cols,rows) ||
      !Number.isInteger(cursor?.x) || cursor.x<0 || cursor.x>=cols ||
      !Number.isInteger(cursor.y) || cursor.y<0 || cursor.y>=rows || Object.keys(cursor).length!==3 ||
      typeof cursor.visible!=='boolean' || !Array.isArray(semantics) || semantics.length>256 ||
      !semantics.every(validItem) || !Array.isArray(runs) || runs.length>cols*rows)
    throw TypeError('Invalid schema 1 capture snapshot');
  const cells = new Array(cols*rows);
  let offset = 0;
  for (const run of runs) {
    if (!Array.isArray(run) || run.length!==5 || !Number.isInteger(run[0]) ||
        run[0]<1 || offset+run[0]>cells.length || typeof run[1]!=='string' ||
        run[1].length>1024 || (run[2]|0)!==run[2] || (run[3]|0)!==run[3] ||
        !Number.isInteger(run[4]) || run[4]<0 || run[4]>255)
      throw TypeError('Invalid snapshot cell run');
    const [count,ch,fg,bg,at] = run;
    cells.fill({ch,fg,bg,at},offset,offset+count);
    offset += count;
  }
  if (offset!==cells.length) throw TypeError('Incomplete snapshot cell runs');
  let bytes;
  if (wireBase64!==undefined) {
    if (typeof wireBase64!=='string' || wireBase64.length>Math.ceil(4*1024*1024/3)*4)
      throw TypeError('Invalid snapshot wire data');
    bytes = Buffer.from(wireBase64,'base64');
    if (bytes.length>4*1024*1024 || bytes.toString('base64')!==wireBase64)
      throw TypeError('Invalid snapshot wire data');
  }
  return {bytes,at:(x,y)=>x<cols && y<rows ? cells[y*cols+x] : null};
}

// Trace readers validate fixtures before launching the application.
export function validateSnapshot(snapshot) {
  unpack(snapshot);
}

export function diffSnapshots(expected,actual,{limit=8}={}) {
  if (!Number.isInteger(limit) || limit<1 || limit>128) throw RangeError('Expected a diff limit from 1 to 128');
  const before = unpack(expected), after = unpack(actual);
  const diff = {changedCells:0,cells:[],changedSemantics:0,semanticIndices:[]};
  const size = ({cols,rows}) => ({cols,rows});
  if (expected.cols!==actual.cols || expected.rows!==actual.rows)
    diff.size = {expected:size(expected),actual:size(actual)};
  if (!isDeepStrictEqual(expected.cursor,actual.cursor))
    diff.cursor = {expected:{...expected.cursor},actual:{...actual.cursor}};
  // Align by coordinates, so a column added on the right does not shift all
  // subsequent rows. Count every change but return only bounded examples.
  for (let row=0;row<Math.max(expected.rows,actual.rows);row++) {
    for (let col=0;col<Math.max(expected.cols,actual.cols);col++) {
      const a = before.at(col,row), b = after.at(col,row);
      if (a===b || (a && b && a.ch===b.ch && a.fg===b.fg && a.bg===b.bg && a.at===b.at)) continue;
      if (++diff.changedCells<=limit) diff.cells.push({col,row,expected:a,actual:b});
    }
  }
  for (let i=0;i<Math.max(expected.semantics.length,actual.semantics.length);i++) {
    if (!isDeepStrictEqual(expected.semantics[i],actual.semantics[i]) &&
        ++diff.changedSemantics<=limit) diff.semanticIndices.push(i);
  }
  if (expected.wireBase64!==actual.wireBase64) {
    const a = before.bytes, b = after.bytes;
    let offset = 0;
    while (a && b && offset<a.length && a[offset]===b[offset]) offset++;
    diff.wire = {offset,expectedBytes:a?.length ?? null,actualBytes:b?.length ?? null};
  }
  diff.equal = !(diff.changedCells || diff.changedSemantics || diff.size || diff.cursor || diff.wire);
  return diff;
}

export function assertSnapshot(expected,actual,options) {
  const diff = diffSnapshots(expected,actual,options);
  if (diff.equal) return;
  const first = diff.cells[0];
  const changes = [
    diff.size && 'size '+expected.cols+'×'+expected.rows+' → '+actual.cols+'×'+actual.rows,
    first && diff.changedCells+' changed cells starting at ('+first.col+','+first.row+')',
    diff.cursor && 'cursor changed',
    diff.changedSemantics && 'semantics changed at index '+diff.semanticIndices[0],
    diff.wire && 'wire changed at byte '+diff.wire.offset,
  ];
  throw Object.assign(Error('Snapshot mismatch in '+changes.filter(Boolean).join(', ')),{code:'TAF_SNAPSHOT',diff});
}

export function assertAccessible({semantics,inspector},expected={}) {
  const {focus,labels=[],actions=[],motion} = expected;
  const names = list=>Array.isArray(list) && list.every(label=>typeof label==='string' && label.trim());
  if (!names(labels) || !names(actions) || (focus!=null && typeof focus!=='string') ||
      (motion!==undefined && !['full','reduced','off'].includes(motion)) ||
      Object.keys(expected).some(key=>!['focus','labels','actions','motion'].includes(key)))
    throw TypeError('Invalid accessibility expectations');
  const issues = [];
  if (!semantics.length) issues.push({rule:'missing-semantics'});
  const active = semantics.filter(item=>item.focused);
  if (active.length>1) issues.push({rule:'multiple-focus'});
  if (!active.length && semantics.some(item=>!item.disabled && item.focusOrder))
    issues.push({rule:'missing-focus'});
  for (const [index,item] of semantics.entries()) {
    if (item.disabled && item.focused) issues.push({rule:'disabled-focus',index});
    if ((item.focused || item.focusOrder || item.actions.length) && !item.label.trim())
      issues.push({rule:'unnamed-control',index});
  }
  const current = active[0]?.label ?? null;
  if (focus!==undefined && current!==focus) issues.push({rule:'focus',expected:focus,actual:current});
  for (const label of labels) if (!semantics.some(item=>item.label===label))
    issues.push({rule:'label',expected:label});
  for (const label of actions) if (!semantics.some(item=>item.label===label && !item.disabled && item.actions.length))
    issues.push({rule:'action',expected:label});
  if (motion!==undefined && motion!==inspector?.motion?.mode)
    issues.push({rule:'motion',expected:motion,actual:inspector?.motion?.mode ?? null});
  if (issues.length) throw Object.assign(Error('Accessibility checks failed for '+issues.map(i=>i.rule).join(', ')),
    {code:'TAF_ACCESSIBILITY',issues});
}

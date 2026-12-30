import {measure} from '@lowtolerance/taf/term/measure';

// The capture has two views of the same draw. Only the debugger has the
// selected scalar values. Match by slot in this frame, never by name alone.
const bounds = node => node?.w === undefined ? '' : `  ${node.w}x${node.h} at ${node.x},${node.y}`;
const role = item => item.role+' '+(item.masked ? '[protected]' : item.label);

function* tree({inspector,debug,semantics=[]}) {
  const active = semantics.find(item=>item.focused);
  if (inspector) yield inspector.summary;
  if (active) yield '> '+role(active);
  if (!inspector) yield 'No JSX tree for this frame.';
  for (const [i,node] of (inspector?.tree ?? []).entries()) {
    const indent = '  '.repeat(node.depth);
    const info = debug?.components.find(c=>c.index===i && c.name===node.label);
    yield indent+node.label+bounds(info);
    if (node.location) yield indent+'  '+node.location;
    if (node.calls.length) yield indent+'  '+node.calls.join(' ');
    for (const [prop,value] of Object.entries(info?.props ?? {})) yield indent+'  props.'+prop+' = '+value;
    for (const [slot,value] of Object.entries(info?.state ?? {})) yield indent+'  state['+slot+'] = '+value;
  }
  if (inspector?.note) yield inspector.note;
  if (inspector?.layout?.length) {
    yield 'LAYOUT  /  size at column,row';
    for (const node of inspector.layout) {
      const axes = (node.overflowX?'X':'')+(node.overflowY?'Y':'');
      yield node.type+bounds(node)+(axes?'  overflow '+axes:'')+
        (node.active.length?'  '+node.active.join(', '):'');
    }
  }
  if (semantics.length) yield 'ROLES  /  tab order in brackets';
  for (const item of semantics) {
    yield (item.focused?'> ':'  ')+(item.focusOrder?'['+item.focusOrder+'] ':'')+
      role(item)+(item.disabled?'  disabled':'');
  }
}

function* trace({debug},width,latest) {
  const timed = width>=72;
  yield '# event   s step   f frame'+(timed?'   /   elapsed ms':'');
  if (debug.dropped) yield debug.dropped+' earlier events discarded';
  for (const e of latest ? debug.events.toReversed() : debug.events) {
    const detail = [e.kind,e.phase,e.input,e.node,e.name,e.value,
      e.focus!==undefined && (e.focus<0?'no focus':'focus '+(e.focus+1)),
      e.prevented && 'prevented',e.stopped && 'stopped',
      e.tick!==undefined && 'tick '+e.tick,
      e.changedCells!==undefined && e.changedCells+' cells',
      e.durationMs!==undefined && e.durationMs+' ms'];
    const time = timed ? '  +'+e.atMs+' ms' : '';
    yield `#${e.seq} s${e.step} f${e.frame}  `+detail.filter(v=>v!==undefined && v!==false).join(' ')+time;
  }
}

function* stats({debug,inspector,diagnostics,profile,lifecycle}) {
  const {frames,frame,transport:t,motion:m} = debug;
  yield `${profile}  ${frame.cols}x${frame.rows}  /  ${frames} ${frames===1?'frame':'frames'}`;
  yield `Draw ${frame.durationMs} ms  /  max ${frame.maxMs} ms`;
  yield `Budget ${frame.budgetMs} ms  /  ${frame.misses} over`;
  if (frame.simulation) {
    const {tick,dropped,pending,rejected,paused}=frame.simulation;
    yield 'Tick '+tick+'  /  '+dropped+' dropped'+(paused?'  paused':'');
    yield 'Actions '+pending+' queued  /  '+rejected+' rejected';
  }
  yield 'Changed cells in last frame  '+frame.changedCells;
  yield `${frame.coalesced} coalesced  /  ${frame.yields} yields`;
  if (diagnostics?.inputSamples)
    yield 'Input to flush max '+diagnostics.maxInputToFlushMs.toFixed(3)+' ms';
  yield diagnostics ? 'TRANSPORT  /  '+diagnostics.flushes+' flushes' : 'TRANSPORT';
  yield profile==='web' ? `${t.cells} cells  /  ${t.cellsPerSecond} cells/s` : `${t.bytes} bytes  /  ${t.bytesPerSecond} B/s`;
  yield `Queue peak ${t.queueHighWater}  /  ${t.overflows} overflows`;
  yield `${t.blockedWrites} blocked  /  ${t.deferredFlushes} deferred`;
  yield 'MOTION  /  '+(inspector?.motion?.mode ?? 'unknown');
  yield `${m.playing}/${m.timelines} playing  /  ${m.skippedFrames} skipped frames`;
  yield `${m.voicesStarted} voices started  /  ${m.voicesDropped} dropped`;
  yield 'SESSION  /  '+debug.elapsedMs+' ms';
  yield `${debug.effects} effects at last draw`;
  yield `${debug.subscriptions} subscriptions remaining`;
  yield 'Isolate heap '+(debug.heapBytes/1048576).toFixed(1)+' MiB';
  if (!lifecycle) return;
  yield 'Teardown '+(lifecycle.settled?'settled':'pending')+'  /  '+lifecycle.transportListeners+' listeners';
  yield `Timers ${lifecycle.timersBefore} before  /  ${lifecycle.timersAfter} after`;
}

// The Lab publishes its selected body as accessible text. Read the same
// frame the user sees, including when the user is scrubbing an old tick.
function* physics(capture) {
  const target=capture.semantics?.find(item=>item.role==='surface' && !item.masked);
  if (target) yield* target.label.split(/(?<=\.)\s+(?=[A-Z])/);
  else yield 'Return to the Lab to inspect a body.';
  yield 'LAB  /  APP KEYS';
  if (target?.label.startsWith('REPLAY')) {
    yield 'I inspect   [ ] select';
    yield 'P play or hold   N next frame';
    yield 'Left/Right scrub   V return live';
  } else {
    yield 'I inspect   [ ] select   J push';
    yield 'P pause or resume   N one tick';
    yield 'D dimensions   A track   M Breach';
    yield 'V replay';
  }
  yield 'FRAME  /  STUDIO';
  yield* stats(capture);
}

// Use TAF's display substitutions for controls and keep graphemes together.
// Prefer a word boundary, but always make progress on long identifiers.
export function* wrap(text,width,encoding='utf8') {
  if (!Number.isSafeInteger(width) || width<1) return;
  const margin = Math.min(text.match(/^ */)[0].length,Math.max(0,width-8));
  const indent = ' '.repeat(margin);
  const runs = measure(text.trimStart(),{encoding,width:'grapheme'});
  for (let start=0; start<runs.length;) {
    let end=start, left=width-margin, space=-1;
    while (end<runs.length && runs[end].cells<=left) {
      if (runs[end].display===' ') space=end;
      left-=runs[end++].cells;
    }
    if (end<runs.length && space>start && runs[end].display!==' ') end=space;
    if (end===start) {
      yield '?';
      start++;
    } else {
      const line = runs.slice(start,end).map(run=>run.display).join('').trimEnd();
      if (line) yield indent+line;
      start=end;
    }
    while (runs[start]?.display===' ') start++;
  }
}

export function inspectionLines(capture,section,width=80,latest=false,encoding='utf8') {
  const rows = !capture ? ['Run a preview to inspect it.'] : section==='tree' ? tree(capture) :
    !capture.debug ? ['Run with debugging enabled.'] : section==='trace' ? trace(capture,width,latest) :
    section==='physics' ? physics(capture) : stats(capture);
  const lines = [];
  for (const row of rows) {
    for (const line of wrap(row,width,encoding)) {
      if (lines.length===512) {
        lines[511] = '... more omitted'.slice(0,width);
        return lines;
      }
      lines.push(line);
    }
  }
  return lines;
}

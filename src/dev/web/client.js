import { inputQueue, frameScheduler, changedRows, bindMouse, actionKeys, blockRects, maxCols, maxRows } from './responsive.js';
import { bindSound } from './percussion.js';
const $ = id => document.getElementById(id);
const icons = {
  database:'M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0M4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
  folder:'M3 18V5h7l2 3h9v3H6l-3 8h15l3-8',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  keyboard:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2 M6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8',
  terminal:'M4 5l7 7-7 7M13 19h7', down:'M6 9l6 6 6-6', grid:'M3 3h18v18H3zM3 12h18M12 3v18',
  muted:'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  sound:'M3 9h4l5-4v14l-5-4H3zM16 9a5 5 0 0 1 0 6M19 6a9 9 0 0 1 0 12',
  restart:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  camera:'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  expand:'M3 9V3h6M15 3h6v6M21 15v6h-6M3 15v6h6',
  shrink:'M9 3v6H3M21 9h-6V3M15 21v-6h6M3 15h6v6',
  sunset:'M2 17h20M5 21h14M6 17a6 6 0 1 1 12 0M12 3v3M4 8l2 2M20 8l-2 2',
  radio:'M5 4a11 11 0 0 0 0 16M19 4a11 11 0 0 1 0 16M8 7a7 7 0 0 0 0 10M16 7a7 7 0 0 1 0 10M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  book:'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M4 19a2 2 0 0 1 2-2h13M8 8h7M8 12h4',
  check:'M20 12v8H4V4h12M8 11l4 4 9-10', code:'M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
  close:'M6 6l12 12M18 6L6 18',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg'), path = document.createElementNS(ns,'path');
  for (const [key,val] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
    'stroke-width':1.85,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))
    svg.setAttribute(key,val);
  path.setAttribute('d',icons[name]);
  svg.append(path);
  return svg;
}
for (const el of document.querySelectorAll('[data-icon]')) el.append(icon(el.dataset.icon));

const canvas = $('screen'), ctx = canvas.getContext('2d',{alpha:false});
const palette = ['#070811','#dc535c','#45ca79','#e8ae60','#5664d9','#bd6ed3','#28acbb','#d2d5e2',
  '#80849b','#ff7777','#6befab','#ffe98c','#8e96ff','#ef9dea','#6bf1f9','#ffffff'];
const channel = [0,95,135,175,215,255];
for (let i=16; i<256; i++) {
  const j = i-16, v = 8 + 10*(i-232);
  palette.push('rgb('+(i<232 ? [channel[Math.floor(j/36)],channel[Math.floor(j/6)%6],channel[j%6]] : [v,v,v])+')');
}
const color = (n,base) => n < 0 ? base : n < 256 ? palette[n] : '#'+(n&0xffffff).toString(16).padStart(6,'0');
let frame, blink = true, painted, paintedBlink, paintedDpr;
canvas.addEventListener('contextrestored', () => { painted = undefined; schedulePaint(); });

// Keep the same controls mounted as frames arrive. Timeline names, props
// and caller values never enter this panel, even in an inspected preview.
const picker = $('motionPicker'), scrub = $('motionScrub');
let dragging = false, lastToken, animation;
function inspectMotion(motion) {
  animation = motion;
  const list = motion?.timelines ?? [];
  $('motionPanel').hidden = !list.length;
  if (!list.length) {
    picker.replaceChildren();
    dragging = false;
    lastToken = undefined;
    return;
  }
  if (picker.options.length !== list.length ||
      list.some(({token},index)=>picker.options[index].value !== String(token))) {
    const selected = picker.value;
    picker.replaceChildren(...list.map(({token},i)=>new Option('Timeline '+(i+1),String(token))));
    if (list.some(({token})=>String(token)===selected)) picker.value = selected;
  }
  const sample = list[picker.selectedIndex];
  if (sample.token !== lastToken) dragging = false;
  lastToken = sample.token;
  const {status,positionMs,durationMs,tracks,skippedFrames,skippedMarkers,channelMs,audio,hidden} = sample;
  const phase = durationMs && positionMs !== durationMs
    ? ((positionMs%durationMs)+durationMs)%durationMs : positionMs;
  const disabled = hidden || motion.mode !== 'full' || !['playing','paused'].includes(status);
  const playing = status === 'playing';
  $('motionPlay').textContent = playing ? 'Pause' : 'Play';
  $('motionPlay').dataset.action = playing ? 'pause' : 'play';
  for (const button of $('motionPanel').querySelectorAll('button')) button.disabled = disabled;
  scrub.disabled = disabled;
  scrub.max = durationMs;
  if (!dragging) scrub.value = Math.round(phase);
  $('motionTime').textContent = Math.round(phase)+' / '+durationMs+' ms';
  $('motionStats').textContent = (hidden ? 'Hidden' : motion.mode === 'full' ? status : motion.mode)+
    ' · '+motion.fps+' fps · '+tracks+' track'+(tracks===1?'':'s')+'\n'+
    skippedFrames+' skipped frames · '+skippedMarkers+' skipped markers'+
    (audio ? '\nAudio '+audio.started+' started · '+audio.dropped+' dropped · '+audio.maxLagMs.toFixed(1)+' ms max lag' : '');
  $('motionCosts').textContent = channelMs.map((ms,index)=>
    'Channel '+(index+1)+'    '+(ms*1000).toFixed(1)+' µs').join('\n') || 'No samples';
}
picker.onchange = () => inspectMotion(animation);
function controlMotion(action,ms) {
  if (lastToken) input({type:'motion',action,token:lastToken,ms});
}
for (const button of $('motionPanel').querySelectorAll('button'))
  button.onclick = () => controlMotion(button.dataset.action);
scrub.onpointerdown = () => { dragging = true; controlMotion('pause'); };
scrub.onpointercancel = scrub.onblur = scrub.onpointerup = () => { dragging = false; };
scrub.oninput = () => controlMotion('seek',Number(scrub.value));

// The outline is a separate, non-interactive layer over the painted grid.
// It never changes the canvas, the exported PNG or the pointer coordinates.
const regions = $('layoutPicker'), highlight = $('layoutHighlight'), outline = $('layoutOutline');
let shownLayout;
function outlineCells(element,{x,y,w,h}) {
  const {cols,rows} = painted;
  const left = Math.max(0,x), top = Math.max(0,y);
  const width = Math.min(cols,x+w)-left, height = Math.min(rows,y+h)-top;
  if (!(width > 0 && height > 0)) return;
  Object.assign(element.style,{left:100*left/cols+'%',top:100*top/rows+'%',
    width:100*width/cols+'%',height:100*height/rows+'%'});
  element.hidden = false;
}
function showRegion() {
  const region = painted?.inspector?.layout?.[regions.selectedIndex];
  outline.hidden = true;
  if (!region) return;
  const {active,overflowX,overflowY} = region;
  const axes = (overflowX ? 'X' : '') + (overflowY ? 'Y' : '');
  $('layoutOverflow').textContent = axes ? 'Overflow '+axes : '';
  $('layoutActive').replaceChildren(...active.map(name=>{
    const tag = document.createElement('span');
    tag.textContent = name;
    return tag;
  }));
  if (!highlight.checked || !$('inspector').open || $('inspector').hidden) return;
  outline.classList.toggle('overflow',!!axes);
  outlineCells(outline,region);
}
regions.onchange = highlight.onchange = $('inspector').ontoggle = showRegion;
function inspectLayout(layout) {
  const signature = layout?.length && JSON.stringify([painted.cols,painted.rows,layout]);
  if (shownLayout === signature) return;
  shownLayout = signature;
  $('layoutPanel').hidden = !signature;
  const index = regions.selectedIndex;
  regions.replaceChildren();
  outline.hidden = true;
  if (!signature) return;
  const overflow = layout.filter(item=>item.overflowX || item.overflowY).length;
  $('layoutCount').textContent = layout.length+' region'+(layout.length===1?'':'s')+' · '+overflow+' overflow';
  for (const [i,{type,x,y,w,h,overflowX,overflowY}] of layout.entries())
    regions.add(new Option((i+1)+' '+type+' · '+w+'×'+h+' at '+x+','+y+(overflowX||overflowY?' !':''),String(i)));
  if (index >= 0 && index < layout.length) regions.selectedIndex = index;
  showRegion();
}

let shownTree;
function inspect(report) {
  const inspector = $('inspector');
  if (!report && inspector.hidden) return;
  inspector.hidden = !report;
  inspectMotion(report?.motion);
  inspectLayout(report?.layout);
  const tree = $('componentTree'), summary = $('inspectionSummary');
  const title = report?.summary ?? '';
  if (summary.textContent !== title) summary.textContent = title;
  const signature = report && JSON.stringify([report.tree,report.note]);
  if (shownTree === signature) return;
  shownTree = signature;
  tree.replaceChildren();
  if (!report) return;
  for (const [index,{depth,label,calls,location}] of report.tree.entries()) {
    const row = document.createElement('li');
    row.style.paddingLeft = Math.min(60,depth*12)+'px';
    const name = document.createElement(config.debug === true ? 'button' : 'strong');
    name.textContent = label;
    row.append(name);
    if (config.debug === true) {
      name.setAttribute('aria-pressed','false');
      name.title = 'Highlight '+label+' on the terminal';
      name.onclick = () => selectComponent(selectedComponent === index ? undefined : index);
    }
    if (location) {
      const source = document.createElement('small');
      source.textContent = location;
      row.append(source);
    }
    if (calls.length) {
      const list = document.createElement('span');
      list.textContent = calls.join(' ');
      row.append(list);
    }
    if (config.debug === true) row.append(document.createElement('code'));
    tree.append(row);
  }
  if (report.note) {
    const note = document.createElement('li');
    note.textContent = report.note;
    tree.append(note);
  }
}

// The JSX tree stays live, even when reviewing a frozen diagnostics snapshot.
// Only link to an owner that still occupies the same slot in the current tree.
const debugPanel = $('debugPanel'), freeze = $('debugFreeze'), filter = $('debugFilter'), events = $('debugEvents');
let latestDebug, reviewedDebug, selectedComponent;
function selectComponent(index) {
  const tree = $('componentTree');
  if (selectedComponent!==index)
    tree.children[selectedComponent]?.querySelector('button')?.setAttribute('aria-pressed','false');
  selectedComponent = index;
  $('componentOutline').hidden = true;
  const component = latestDebug?.components[index];
  if (!component) return;
  componentButton(index,component.name)?.setAttribute('aria-pressed','true');
  if (!$('inspector').hidden && $('inspector').open) outlineCells($('componentOutline'),component);
}
$('inspector').addEventListener('toggle',()=>selectComponent(selectedComponent));
function componentButton(index,name) {
  const button = $('componentTree').children[index]?.querySelector('button');
  return button && button.textContent===name ? button : undefined;
}
function inspectComponents(report) {
  const selection = latestDebug?.components[selectedComponent];
  latestDebug = report;
  for (const {index,name,x,y,w,h,props,state} of report.components) {
    const button = componentButton(index,name);
    if (!button) continue;
    const values = [];
    if (w != null) values.push(w+'×'+h+' at '+x+','+y);
    for (const [key,value] of Object.entries(props ?? {})) values.push('props.'+key+' = '+value);
    for (const [slot,value] of Object.entries(state ?? {})) values.push('state['+slot+'] = '+value);
    const detail = button.parentElement.querySelector('code'), text = values.join('\n');
    if (detail.textContent!==text) detail.textContent = text;
  }
  if (selection) selectComponent(componentButton(selection.index,selection.name) ? selection.index : undefined);
}

function eventRow(event) {
  const row = document.createElement('li'), seq = document.createElement('small');
  row.dataset.kind = event.kind;
  seq.textContent = '#'+event.seq;
  row.title = event.atMs+' ms · Frame '+event.frame+' · Step '+event.step;
  const detail = document.createElement('span');
  const owner = event.kind==='route' && event.component>=0 && event.name;
  const parts = [event.kind,event.phase==='input' ? undefined : event.phase,event.input,event.node];
  if (event.name && !owner) parts.push(event.name);
  if (event.depth!=null) parts.push('depth '+event.depth);
  if (event.focus>=0) parts.push('focus\u00a0'+(event.focus+1));
  if (event.prevented) parts.push('prevented');
  if (event.stopped) parts.push('stopped');
  if (event.durationMs!=null) parts.push(event.durationMs.toFixed(2)+' ms');
  if (event.changedCells!=null) parts.push(event.changedCells+' cells');
  if (event.value!=null) parts.push(String(event.value));
  detail.textContent = parts.filter(Boolean).join(' ');
  row.append(seq,detail);
  if (owner) {
    const link = document.createElement('button');
    link.textContent = owner;
    link.dataset.component = event.component;
    link.title = 'Inspect '+owner;
    link.onclick = () => {
      const button = componentButton(event.component,owner);
      if (!button) return;
      $('inspector').open = true;
      selectComponent(event.component);
      button.focus();
    };
    row.append(link);
  }
  return row;
}

// Retain mounted links during rapid input. The server already bounds the trace,
// so the panel needs no extra session history or frame buffers.
const rowsBySequence = new Map();
function showEvents() {
  const report = reviewedDebug;
  const kinds = filter.value.split(' ');
  const entries = report.events.filter(e=>!filter.value || kinds.includes(e.kind));
  const first = entries[0]?.seq ?? Infinity;
  for (const [sequence,row] of rowsBySequence) {
    if (sequence>=first) break;
    row.remove();
    rowsBySequence.delete(sequence);
  }
  for (const event of entries) {
    if (rowsBySequence.has(event.seq)) continue;
    const row = eventRow(event);
    events.prepend(row);
    rowsBySequence.set(event.seq,row);
  }
  $('debugCount').textContent = (entries.length || 'No')+' matching · '+report.events.length+' retained'+
    (report.dropped ? ' · '+report.dropped+' dropped' : '');
  refreshLinks();
}
function refreshLinks() {
  for (const link of events.querySelectorAll('button'))
    link.disabled = !componentButton(link.dataset.component,link.textContent);
}
function clearEvents() {
  events.replaceChildren();
  events.scrollTop = 0;
  rowsBySequence.clear();
}
filter.onchange = () => {
  clearEvents();
  showEvents();
};

function showDebug(report) {
  reviewedDebug = report;
  debugPanel.hidden = false;
  const {frame,transport:t,motion:m} = report;
  $('debugGeneration').textContent = 'Generation '+report.generation+' · Frame '+report.frames+
    (report.closed ? ' · Closed' : '');
  $('debugRender').textContent = frame.durationMs.toFixed(2)+' / '+frame.budgetMs.toFixed(2)+' ms'+
    (frame.overBudget ? ' · Over budget' : '');
  $('debugCells').textContent = frame.changedCells+' changed cells';
  $('debugBudget').classList.toggle('over',frame.overBudget);
  $('debugLoad').style.width = Math.min(100,100*frame.durationMs/frame.budgetMs)+'%';
  const metrics = [
    ['Peak frame',frame.maxMs.toFixed(2)+' ms'],['Over budget',frame.misses],
    ['Coalesced / yields',frame.coalesced+' / '+frame.yields],
    ['Transport',t.bytes+' B · '+t.cells+' cells'],
    ['Throughput',Math.round(t.bytesPerSecond)+' B/s · '+Math.round(t.cellsPerSecond)+' cells/s'],
    ['Queue / peak',t.queueDepth+' / '+t.queueHighWater],
    ['Blocked / deferred',t.blockedWrites+' / '+t.deferredFlushes],['Overflows',t.overflows],
    ['Heap',(report.heapBytes/1048576).toFixed(1)+' MiB'],['Session depth',report.depth],
    ['Focus',report.focus<0 ? 'None' : (report.focus+1)+' of '+report.focusCount],
    ['Effects / subscriptions',report.effects+' / '+report.subscriptions],
    ['Playing / timelines',m.playing+' / '+m.timelines],['Skipped frames',m.skippedFrames],
    ['Voices started / dropped',m.voicesStarted+' / '+m.voicesDropped],
  ];
  const list = $('debugResources').querySelector('dl');
  for (const [i,[label,value]] of metrics.entries()) {
    if (!list.children[2*i]) {
      const term = document.createElement('dt');
      term.textContent = label;
      list.append(term,document.createElement('dd'));
    }
    const detail = list.children[2*i+1];
    if (detail.textContent!==String(value)) detail.textContent = value;
  }
  showEvents();
}
function setFrozen(paused) {
  freeze.setAttribute('aria-pressed',String(paused));
  freeze.textContent = paused ? 'Resume' : 'Freeze';
  freeze.title = paused ? 'Resume live diagnostics' : 'Freeze diagnostics while the app and JSX inspector stay live';
}
freeze.onclick = () => {
  const paused = freeze.getAttribute('aria-pressed')!=='true';
  setFrozen(paused);
  if (!paused) showDebug(latestDebug);
};
$('debugSave').onclick = () => {
  const link = document.createElement('a');
  link.download = 'taf-diagnostics-'+reviewedDebug.generation+'-'+reviewedDebug.frames+'.json';
  link.href = URL.createObjectURL(new Blob([JSON.stringify(reviewedDebug,null,2)],{type:'application/json'}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
};
function resetDebug() {
  if (config?.debug!==true) return;
  selectComponent();
  debugPanel.hidden = true;
  latestDebug = reviewedDebug = undefined;
  setFrozen(false);
  filter.value = '';
  clearEvents();
}
function receiveDebug(report) {
  if (config.debug!==true || !report || report.generation!==session?.generation || latestDebug===report) return;
  inspectComponents(report);
  if (freeze.getAttribute('aria-pressed')!=='true') showDebug(report);
  else refreshLinks();
}

// A font's line glyphs can leave gaps when its aspect ratio differs from
// the grid. Draw TAF's border sets all the way to the adjoining cell.
const borders = new Map();
for (const [kind,set] of Object.entries({
  single:'┌┐└┘─│', double:'╔╗╚╝═║', heavy:'┏┓┗┛━┃', round:'╭╮╰╯',
})) [...set].forEach((glyph,index) => borders.set(glyph,{kind,index}));

function border({kind,index},x,y,w,h,scale) {
  const weight = Math.max(1,Math.round(scale*(kind === 'heavy' ? 2 : 1)));
  const cx = x+Math.round((w-weight)/2)+weight/2, cy = y+Math.round((h-weight)/2)+weight/2;
  const right = index%2 === 0, bottom = index < 2;
  ctx.lineWidth = weight;
  ctx.strokeStyle = ctx.fillStyle;
  ctx.beginPath();
  for (const offset of kind === 'double' ? [-weight,weight] : [0]) {
    if (index === 4) {
      ctx.moveTo(x,cy+offset);
      ctx.lineTo(x+w,cy+offset);
    } else if (index === 5) {
      ctx.moveTo(cx+offset,y);
      ctx.lineTo(cx+offset,y+h);
    } else {
      const a = cx+(right ? offset : -offset), b = cy+(bottom ? offset : -offset);
      ctx.moveTo(right ? x+w : x,b);
      if (kind === 'round') ctx.quadraticCurveTo(a,b,a,b+(bottom ? 1 : -1)*w/2);
      else ctx.lineTo(a,b);
      ctx.lineTo(a,bottom ? y+h : y);
    }
  }
  ctx.stroke();
}

// Lay out cells in device pixels so adjoining blocks share exact boundaries.
// Text stays data, even for a cell containing HTML or an escape character.
function paint() {
  if (!frame) return;
  const {cols,rows,ch,styles,cursor} = frame;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth*dpr), height = Math.round(canvas.clientHeight*dpr);
  if (!width || !height) return;
  if (width !== canvas.width || height !== canvas.height) { canvas.width=width; canvas.height=height; painted=undefined; }
  const dirty = changedRows(paintedDpr === dpr ? painted : undefined, frame, blink !== paintedBlink);
  const cw = width/cols, rh = height/rows;
  const size = Math.max(1,Math.min(cw*1.63,rh*0.86));
  const fonts = Array.from({length:8},(_,i) => (i&1 ? 'bold ' : '')+(i&4 ? 'italic ' : '')+
    size+'px "DejaVu Sans Mono", Consolas, monospace');
  ctx.textBaseline='middle';
  ctx.textAlign='center';
  let run = 0, fg, bg, attr;
  for (let i=0; i<ch.length; i++) {
    if (styles[run]?.[0] === i) {
      const [,f,b,a] = styles[run++];
      attr = a;
      fg = color(f,'#e4e4f1'); bg = color(b,'#0e0f1a');
      if (attr&32) [fg,bg] = [bg,fg];
    }
    if (!dirty[Math.floor(i/cols)]) continue;
    const glyph = ch[i];
    if (!glyph) continue;
    const col = i%cols, row = Math.floor(i/cols), x = Math.round(col*cw), y = Math.round(row*rh);
    const w = Math.round((col+(ch[i+1] === '' ? 2 : 1))*cw)-x;
    const h = Math.round((row+1)*rh)-y;
    ctx.fillStyle = bg;
    ctx.fillRect(x,y,w,h);
    if (attr&16 && !blink) continue;
    ctx.fillStyle = fg;
    if (attr&2) ctx.globalAlpha = 0.54;
    const parts = blockRects(glyph,x,y,w,h);
    if (parts) {
      for (const part of parts) ctx.fillRect(...part);
    } else if (borders.has(glyph)) {
      border(borders.get(glyph),x,y,w,h,Math.min(cw/6,rh/10,dpr));
    } else if (glyph !== ' ') {
      ctx.font = fonts[attr&7];
      ctx.fillText(glyph,x+w/2,y+h/2+size*0.04,w);
    }
    if (attr&8) ctx.fillRect(x,y+h-2,w,Math.max(1,dpr));
    ctx.globalAlpha=1;
  }
  painted = frame;
  if (session) {
    inspect(frame.inspector);
    receiveDebug(frame.debug);
  }
  canvas.classList.toggle('mouse', !!frame.pointerRevision);
  canvas.classList.toggle('drag', !!frame.pointerDrag);
  paintedDpr = dpr;
  paintedBlink = blink;
  if (cursor.visible && blink) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(Math.round(cursor.x*cw),Math.round((cursor.y+1)*rh)-3*dpr,Math.ceil(cw),3*dpr);
  }
}
// The transcript is for review. Only focus and live message changes are
// announced, so timers and blinking cells do not repeat the whole view.
let announceTimer;
function readingView(report) {
  const region = $('reader'), text = $('reading'), live = $('announcement');
  if (!report && region.hidden) return;
  if (!report && region.contains(document.activeElement)) canvas.focus();
  region.hidden = !report;
  if (!report) {
    clearTimeout(announceTimer);
    text.textContent = live.textContent = '';
    return;
  }
  text.lang = report.language || 'en';
  if (text.textContent !== report.text) text.textContent = report.text;
  if (!report.announcement) return;
  clearTimeout(announceTimer);
  live.textContent = '';
  live.lang = text.lang;
  const message = report.announcement;
  announceTimer = setTimeout(() => { live.textContent = message; },120);
}
$('resume').onclick = () => canvas.focus();
const schedulePaint = frameScheduler(requestAnimationFrame, () => {
  if (!frame) return;
  const lines = [];
  for (let i = 0; i < frame.ch.length; i += frame.cols)
    lines.push(frame.ch.slice(i,i+frame.cols).join('').trimEnd());
  const text = lines.join('\n');
  if (canvas.textContent !== text) canvas.textContent = text;
  paint();
});
setInterval(() => {
  if (frame?.cursor.visible || frame?.styles.some(style => style[3]&16)) { blink = !blink; schedulePaint(); }
},520);

const reloadHint = $('reloadHelp').textContent;
const shortcuts = {
  studio:[
    ['F8','f8','Studio'],['Esc','escape'],['↑','up'],['↓','down'],['←','left'],['→','right'],
    ['Space',' '],['Tab','tab'],['Enter','enter'],['2','2','Preview'],['I','i','Keys'],['L','l','Live'],
    ['.','.','Step'],['P','p','Pause'],['Q','q','Stop / quit'],
  ],
  database:[['F2','f2','Data'],['F3','f3','Schema'],['F4','f4','SQL editor'],['F5','f5','Run'],['F6','f6','Plan'],['F7','f7','History'],['F8','f8','Chart'],['Esc','escape','Back']],
  sunset:[['←','left','Previous'],['→','right','Next'],['Space',' ','Pause / play'],['H','h','Toggle info'],['Q','q','Quit']],
  radio:[['↑','up','Previous'],['↓','down','Next'],['Enter','enter','Listen / save'],['Esc','escape','Back'],['Q','q','Quit']],
  book:[['↑','up'],['↓','down'],['←','left'],['→','right'],['Space',' ','Sort'],['N','n','New'],['Enter','enter','Edit'],['Tab','tab'],['Ctrl+S','ctrl-s','Save'],['F2','f2'],['Esc','escape']],
  check:[['↑','up'],['↓','down'],['←','left'],['→','right'],['Tab','tab','Focus'],['Space',' '],['Enter','enter','Select'],['Esc','escape','Back']],
  workspace:[['F2','f2','Proof'],['F3','f3','Next'],['Tab','tab','Focus'],['←','left'],['→','right'],['Esc','escape','Back']],
  harbor:[['←','left','Back'],['→','right','Step'],['P','p','Play / pause'],['R','r','Replay'],['D','d','Sky'],['M','m','Motion'],['Q','q','Quit']],
  gallery:[['↑','up'],['↓','down'],['←','left'],['→','right'],['Enter','enter','Play'],['Space',' ','Pause'],['S','s','Source'],['Esc','escape','Back']],
  code:[['↑','up'],['↓','down'],['←','left'],['→','right'],['Tab','tab','Focus'],['Space',' '],['Enter','enter','Select'],['Esc','escape','Back']],
};
let config, current = 0, connection, session, dimensions;
const database=()=>config?.apps[current].icon==='database';
function state(mode,message) {
  if ($('state').dataset.mode === mode && $('status').textContent === message) return;
  $('state').dataset.mode = mode;
  $('status').textContent = message;
}
function show(title,detail,mode) {
  inspect();
  resetDebug();
  readingView();
  $('notice').hidden=false;
  $('headline').textContent=title;
  $('detail').textContent=detail;
  $('retry').hidden=mode === 'waiting';
  state(mode,title);
}

// Reload diagnostics have a separate home from the blocking startup/error
// overlay. The active app keeps its keyboard, reader, audio and pointer grants.
const reload = $('reloadStatus'), diagnostics = $('reloadDiagnostics'), toggle = $('dismissReload');
const reloadLabels = {
  building:'Checking changes…', staging:'Preparing the updated app…',
  deferred:'Waiting for the current interaction to finish…',
  preserved:'Updated · State preserved', reset:'Updated · State reset',
  failed:'Update failed',
};
function revealDetails(open) {
  if (!open && diagnostics.contains(document.activeElement)) focusTerminal();
  diagnostics.hidden = !open;
  toggle.setAttribute('aria-expanded',String(open));
  toggle.textContent = open ? 'Hide details' : 'Show details';
}
toggle.onclick = () => revealDetails(diagnostics.hidden);
function reloadStatus(data) {
  const failed = data?.state === 'failed';
  if (!failed && reload.contains(document.activeElement)) focusTerminal();
  reload.hidden = !data;
  reload.dataset.state = data?.state ?? '';
  toggle.hidden = !failed;
  revealDetails(failed);
  diagnostics.textContent = '';
  let message = data ? reloadLabels[data.state] : '';
  if (data?.state === 'reset' && session?.generation === 1) message = 'Preview ready';
  if (['preserved','reset'].includes(data?.state) &&
      Number.isSafeInteger(data.rebuilt) && Number.isSafeInteger(data.total)) {
    const count = data.rebuilt === data.total ? data.rebuilt : data.rebuilt + ' of ' + data.total;
    message += ' · Rebuilt ' + count + (data.total === 1 ? ' module' : ' modules');
  }
  if (failed) {
    message += frame && session ? ' · Previous version still running' : ' · Fix the error and save again';
    const lines = [data.message];
    for (const item of (data.diagnostics ?? []).slice(0,12)) {
      const location = [item.file,item.line,item.column].filter(Boolean).join(':');
      lines.push([location,item.code,item.message].filter(Boolean).join('  '));
    }
    const text = lines.filter(Boolean).join('\n').replace(/[\p{Bidi_Control}\x00-\x08\x0b-\x1f\x7f-\x9f]/gu,'');
    diagnostics.textContent = text.slice(0,8192) || 'Check the app entry and save again to retry.';
    diagnostics.scrollTop = 0;
  }
  $('reloadMessage').textContent = message;
  // With no worker yet, a failed first save cannot fall back to a frame.
  // Leave the stream attached so the next edit can start the preview.
  if (data && !session) {
    if (failed) show('Preview could not start','See the diagnostics below. Save your changes to retry.','error');
    else show(message,'','waiting');
  }
}

const input = inputQueue(() => session, async (active,data) => {
  const response = await fetch('/input',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...active,...data})});
  if (!response.ok && (response.status !== 409 || data.type === 'audio')) throw new Error('Input failed');
}, () => { sound.mute(); state('error','Input interrupted'); });
const focusTerminal = () => canvas.focus({preventScroll:true});
let sound = bindSound($('sound'),input,focusTerminal), playback;
async function enableEngine() {
  try {
    const engine = await import('/audio/web/bind.js');
    sound = engine.bindSound($('sound'),message => {
      playback = message.enabled && session ? {...session,nonce:message.nonce} : undefined;
      input(message);
    },focusTerminal,{load:async name => {
      const grant = playback;
      if (!grant || session?.id !== grant.id || session.generation !== grant.generation) throw Error('Sound expired');
      const response = await fetch('/sound?'+new URLSearchParams({name}),{headers:{
        'x-taf-id':grant.id,'x-taf-generation':grant.generation,'x-taf-nonce':grant.nonce,
      }});
      if (!response.ok || playback !== grant) throw Error('Sound unavailable');
      return response.arrayBuffer();
    }});
    return true;
  } catch { return false; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) sound.mute(); });
window.addEventListener('pagehide', () => sound.mute());
const visibleFrame = () => {
  if (session && painted?.cols === dimensions.cols && painted.rows === dimensions.rows)
    return painted;
};
const resetMouse = bindMouse(canvas, visibleFrame, input);
const physical = actionKeys(visibleFrame,input);
document.addEventListener('keyup',physical.up);
window.addEventListener('blur',physical.cancel);
canvas.addEventListener('blur',physical.cancel);
$('mobile').addEventListener('blur',physical.cancel);
document.addEventListener('visibilitychange',()=>{ if (document.hidden) physical.cancel(); });
function key(name) {
  if (name.startsWith('ctrl-')) return {name:name.slice(5),ctrl:true};
  return [...name].length === 1 ? {name:'char',ch:name} : {name};
}
function controls(app) {
  const box = $('controls');
  box.replaceChildren();
  const layout = app.path==='examples/studio/app.js' ? 'studio' :
    app.path.includes('tinycode/') ? 'gallery' : app.path.includes('harbor/') ? 'harbor' :
    /kit[\\/]example[\\/]workspace\.jsx?$/.test(app.path) ? 'workspace' : app.icon;
  if (!config.hot) $('reloadHelp').textContent = layout==='studio'
    ? 'In Preview, I sends keys to the app and F8 returns to Studio. In Live, press F8 for tools, then P to pause or resume, period to step, or Q to stop. Esc goes to the app while it has the keyboard.'
    : reloadHint;
  $("glyphOpen").hidden=layout!=="studio";
  $("fxOpen").hidden=layout!=="studio";
  const bindings=shortcuts[layout].slice();
  if (database() && matchMedia('(pointer: coarse)').matches)
    bindings.push(['↑','up'],['↓','down'],['←','left'],['→','right'],['Enter','enter'],['Tab','tab']);
  for (const [label,name,hint] of bindings) {
    const button = document.createElement('button'), kbd = document.createElement('kbd');
    kbd.textContent = label;
    button.append(kbd);
    if (hint) {
      const description = document.createElement('span');
      description.textContent = hint;
      if (['left','right','up','down'].includes(name)) {
        description.className = 'direction';
        button.setAttribute('aria-label',hint);
      }
      button.append(description);
    }
    button.onclick = () => { input({type:'keys',keys:[key(name)]}); canvas.focus({preventScroll:true}); };
    box.append(button);
  }
  if (matchMedia('(pointer: coarse)').matches) {
    const type = document.createElement('button');
    type.append(icon('keyboard'),'Type');
    type.onclick = () => $('mobile').focus();
    box.append(type);
  }
}

function size() {
  if ($('size').value==='fit' && database()) return {
    cols:Math.max(40,Math.min(maxCols,Math.floor(canvas.clientWidth/9.5))),
    rows:Math.max(15,Math.min(maxRows,Math.floor(canvas.clientHeight/20))),
  };
  if ($('size').value === 'fit') return {
    cols:Math.max(20,Math.min(maxCols,Math.floor(canvas.clientWidth/10))),
    rows:Math.max(8,Math.min(maxRows,Math.floor(canvas.clientHeight/19))),
  };
  const [cols,rows] = $('size').value.split('x').map(Number);
  return {cols,rows};
}

function start() {
  connection?.close();
  let reloadRevision = 0;
  if (config.hot) reloadStatus();
  sound.reset();
  $('sound').hidden=database();
  resetMouse();
  physical.reset();
  session = frame = painted = undefined;
  const app = config.apps[current];
  document.body.classList.toggle('database',database());
  $('dbActions').hidden=!database();
  document.querySelector('.readonly').hidden=!database();
  $('fileIcon').replaceChildren(icon(database() ? 'database' : 'terminal'));
  if (!$('size').dataset.manual) $('size').value=database() ? 'fit' :
    window.innerWidth<600 ? (app.path.includes('tinycode/') ? '72x24' : '56x20') : '96x30';
  $('filename').textContent = app.path;
  $('capture').disabled = true;
  document.querySelectorAll('#apps button').forEach((el,i) => el.setAttribute('aria-pressed',String(current===i)));
  controls(app);
  dimensions = size();
  const query = new URLSearchParams({app:current,...dimensions});
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) query.set('motion','reduced');
  show('Starting app','', 'waiting');
  const source = connection = new EventSource('/events?'+query);
  source.onerror = () => {
    if (source !== connection) return;
    if (config.hot) { reloadRevision = 0; reloadStatus(); }
    session = undefined;
    sound.reset();
    if (source.readyState === EventSource.CLOSED) show('Preview unavailable','Restart the app to reconnect.','error');
    else show('Reconnecting','Waiting for the development server.','waiting');
  };
  source.onmessage = e => {
    if (source !== connection) return;
    const data = JSON.parse(e.data);
    if (data.type === 'reload') {
      if (!config.hot || !Object.hasOwn(reloadLabels,data.state) ||
          !Number.isSafeInteger(data.revision) || data.revision < reloadRevision) return;
      reloadRevision = data.revision;
      reloadStatus(data);
    } else if (data.type === 'ready') {
      const swap = config.hot && session?.id === data.id && frame;
      resetMouse();
      physical.reset();
      frame = painted = undefined;
      playback = undefined;
      sound.reset(!database() && !config.audio);
      session = {id:data.id,generation:data.generation};
      const sample=database() && app.path==='examples/sqlite/app.js';
      $('sample').hidden=!sample;
      $('filename').textContent=sample ? 'groove.sqlite' : app.path;
      $('openDialog').close();
      if (swap) {
        // Drop old motion control tokens without covering the last paint or
        // stealing focus from a reader while the replacement frame arrives.
        if (config.debug===true) inspect();
        else inspectMotion();
        resetDebug();
        clearTimeout(announceTimer);
      } else {
        show('Starting app','', 'waiting');
        focusTerminal();
      }
    } else if (data.type === 'soundAvailable') {
      sound.reset(config.engine === true);
    } else if (data.type === 'audio') {
      sound.receive(data);
    } else if (data.type === 'frame') {
      if (config.debug===true && data.debug && data.debug.generation!==session?.generation) return;
      if (data.cols !== dimensions.cols || data.rows !== dimensions.rows) {
        input({type:'resize',...dimensions});
        return;
      }
      $('notice').hidden = true;
      $('capture').disabled = false;
      frame = data;
      readingView(data.reader);
      blink = true;
      schedulePaint();
      state('running',data.cols+' × '+data.rows+' cells');
    } else if (data.type==='database') {
      if (data.error) {
        $('uploadError').textContent=data.error;
        $('upload').disabled=false;
      } else {
        $('sample').hidden=true;
        $('filename').textContent=data.title;
        $('openDialog').close();
      }
    } else if (data.type==='download') {
      const link=document.createElement('a');
      link.download=data.filename;
      link.href=URL.createObjectURL(new Blob([data.csv],{type:'text/csv;charset=utf-8'}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),10000);
    } else if (data.type === 'failure' || data.type === 'exit') {
      if (config.hot) reloadStatus();
      sound.reset();
      if (data.type==='failure') show('App error',data.message,'error');
      else show('Session ended','Restart to open a fresh session.','ended');
      receiveDebug(data.debug);
      session = undefined;
    }
  };
}
function resize() {
  if (!dimensions) return;
  const next = size();
  if (next.cols !== dimensions.cols || next.rows !== dimensions.rows) {
    resetMouse();
    physical.reset();
    dimensions = next;
    input({type:'resize',...next});
  }
  schedulePaint();
}
new ResizeObserver(resize).observe(canvas);
$('size').onchange = () => { $('size').dataset.manual = '1'; resize(); canvas.focus({preventScroll:true}); };
$('restart').onclick = $('retry').onclick = () => start();
function togglePreview() {
  const large = $('panel').classList.toggle('expanded');
  const button = $('expand');
  button.replaceChildren(icon(large?'shrink':'expand'));
  button.title = large ? 'Restore preview' : 'Expand preview';
  button.setAttribute('aria-label',button.title);
}
$('expand').onclick = () => {
  togglePreview();
  canvas.focus({preventScroll:true});
};
// The fixed canvas covers the rest of the page while expanded. Restore
// the normal layout for both Shift+Escape and Tab into the reading pane.
for (const region of [$('reader'),$('previewTools')]) region.addEventListener('focusin',event => {
  if (!$('panel').classList.contains('expanded')) return;
  togglePreview();
  event.target.scrollIntoView({block:'nearest'});
});
$('capture').onclick = () => {
  if (!frame) return;
  paint();
  const link = document.createElement('a');
  link.download = config.apps[current].name+'-'+frame.cols+'x'+frame.rows+'.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
  canvas.focus({preventScroll:true});
};
$('help').onclick = () => $('shortcuts').showModal();
$('shortcuts').onclose = () => canvas.focus({preventScroll:true});
$('openDb').onclick=()=>{
  $('snapshot').value='';
  $('upload').disabled=true;
  $('uploadError').textContent='';
  $('openDialog').showModal();
};
$('openDialog').onclose=()=>canvas.focus({preventScroll:true});
$('snapshot').onchange=()=>{
  const file=$('snapshot').files[0];
  $('upload').disabled=!file || file.size<100 || file.size>16*1024*1024;
  $('uploadError').textContent=file && $('upload').disabled ? 'Choose a SQLite snapshot up to 16 MiB.' : '';
};
$('upload').onclick=async()=>{
  const file=$('snapshot').files[0];
  $('upload').disabled=true;
  $('uploadError').textContent='';
  try {
    if (!session) throw new Error('Restart the preview to open a database.');
    const response=await fetch('/database?'+new URLSearchParams({title:file.name}),{
      method:'POST',body:file,headers:{'Content-Type':'application/octet-stream',
        'X-TAF-Id':session.id,'X-TAF-Generation':session.generation},
    });
    if (!response.ok) throw new Error(response.status===400 ? 'Expected a SQLite 3 database.' : 'Could not open this file. Restart and try again.');
  } catch (error) {
    $('upload').disabled=false;
    $('uploadError').textContent=error.message;
  }
};
$('export').onclick=()=>{ input({type:'export'}); canvas.focus({preventScroll:true}); };
canvas.addEventListener('click',event=>{
  if (!database() || !frame || painted?.pointerRevision) return;
  const bounds=canvas.getBoundingClientRect();
  const x=Math.floor((event.clientX-bounds.left)*frame.cols/bounds.width);
  const y=Math.floor((event.clientY-bounds.top)*frame.rows/bounds.height);
  input({type:'pointer',x,y,double:event.detail===2});
});
canvas.addEventListener('wheel',event=>{
  if (!database() || painted?.pointerRevision || !event.deltaY || event.ctrlKey) return;
  event.preventDefault();
  input({type:'keys',keys:Array(Math.min(5,Math.ceil(Math.abs(event.deltaY)/40))).fill(key(event.deltaY<0?'up':'down'))});
},{passive:false});
document.addEventListener('paste',event=>{
  if (event.target!==canvas && event.target!==$('mobile')) return;
  event.preventDefault();
  const text=event.clipboardData.getData('text/plain');
  if (text.length>8192 || JSON.stringify(text).length>15000 || new Blob([JSON.stringify(text)]).size>15000) {
    state('error','Paste too large');
  } else if (text) input({type:'paste',text});
});
const codes = {ArrowLeft:'left',ArrowRight:'right',ArrowDown:'down',ArrowUp:'up',Enter:'enter',
  Escape:'escape',Tab:'tab',Backspace:'backspace',Delete:'delete',Insert:'insert',Home:'home',
  End:'end',PageDown:'pagedown',PageUp:'pageup'};
document.addEventListener('keydown',event => {
  if ($('fxDialog').open || $('glyph').open || $('shortcuts').open || $('openDialog').open || event.isComposing || event.metaKey || event.altKey) return;
  const k = event.key, lower = k.toLowerCase();
  if (!debugPanel.hidden && event.ctrlKey && event.shiftKey && (event.code==='Comma' || k==='<' || k===',')) {
    event.preventDefault();
    freeze.focus();
    return;
  }
  if (k==='Escape' && !debugPanel.hidden && $('previewTools').contains(event.target)) {
    event.preventDefault();
    (session ? canvas : $('retry')).focus();
    return;
  }
  if (!toggle.hidden && event.ctrlKey && event.shiftKey && (event.code==='Period' || k==='>' || k==='.')) {
    event.preventDefault();
    toggle.click();
    if (!diagnostics.hidden) diagnostics.focus();
    return;
  }
  if (k === 'Escape' && reload.contains(event.target)) {
    event.preventDefault();
    revealDetails(false);
    focusTerminal();
    return;
  }
  if (k === 'Escape' && $('reader').contains(event.target)) {
    event.preventDefault();
    canvas.focus();
    return;
  }
  if (event.ctrlKey && lower==='v') return;
  if (event.ctrlKey && event.shiftKey && ['r','f'].includes(lower)) {
    event.preventDefault();
    $(lower==='r'?'restart':'expand').click();
    return;
  }
  if (event.target !== canvas && event.target !== $('mobile')) return;
  if (database() && event.ctrlKey && k==='Enter') {
    event.preventDefault();
    input({type:'keys',keys:[key('f5')]});
    return;
  }
  if (k === 'Escape' && event.shiftKey) {
    event.preventDefault();
    ($('reader').hidden ? $('restart') : $('reading')).focus();
    return;
  }
  let name = codes[k] ?? (/^F([1-9]|1[0-2])$/.test(k) ? lower : undefined);
  if (name === 'tab' && event.shiftKey) name='backtab';
  if (event.ctrlKey && /^[a-z]$/.test(lower)) name = 'ctrl-'+lower;
  if (!name && [...k].length === 1) name = k;
  if (name) {
    event.preventDefault();
    const eventKey = key(name);
    if (eventKey.name==='char' && event.ctrlKey) eventKey.ctrl = true;
    if (event.shiftKey && /^(up|down|left|right|home|end)$/.test(name)) eventKey.shift = true;
    physical.down(event,eventKey);
  }
});
$('mobile').oninput = e => {
  if (e.isComposing) return;
  const raw = $('mobile').value;
  $('mobile').value='';
  const keys = [...raw].filter(ch => !/[\x00-\x1f\x7f-\x9f]/.test(ch)).slice(0,128).map(key);
  if (keys.length) input({type:'keys',keys});
};

try {
  config = await (await fetch('/config')).json();
  if (config.size) {
    const sizes = $('size');
    if (![...sizes.options].some(o => o.value === config.size))
      sizes.add(new Option(config.size.replace('x',' × '),config.size));
    sizes.value = config.size;
    sizes.dataset.manual = '1';
  }
  if (config.audio) config.engine = config.audio===true && await enableEngine();
  $('version').textContent = 'v'+config.version;
  $('watch').hidden = !config.watch;
  if (config.debug===true) {
    document.body.classList.add('debug');
    for (const item of document.querySelectorAll('.debugKey')) item.hidden = false;
  }
  if (config.hot) {
    document.body.classList.add('hot');
    $('watchLabel').textContent = 'Hot reload';
    $('reloadHelp').textContent = 'Each tab keeps its own compatible, opted-in state across saves. Failed updates leave the running app available. Restart clears this tab’s state.';
    for (const item of document.querySelectorAll('.hotKey')) item.hidden = false;
  }
  if (config.apps.length===1 && database()) {
    document.body.classList.add('standalone');
    document.title='TAF · SQLite Browser';
    document.querySelector('.product').textContent='SQLite Browser';
    $('apps').hidden=true;
  }
  config.apps.forEach((app,i) => {
    const tab = document.createElement('button');
    tab.append(icon(app.icon),app.name);
    tab.onclick = () => { if (current!==i) { current = i; start(); } else canvas.focus(); };
    $('apps').append(tab);
  });
  start();
} catch (error) {
  show('Failed to load preview',error.message,'error');
}

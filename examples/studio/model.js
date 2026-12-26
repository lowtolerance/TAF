// The document behind the studio. No terminal, input or file access here.
// Every edit returns a new project and shares the frames it did not touch.
import { charWidth } from '@lowtolerance/taf/term/width';

export const limits = {cols:160, rows:60, frames:64, minMs:50, maxMs:5000};
export const entries = ['none','wipe','slide','wipeDown','slideDown'];
const ENTRY_MS = 240;
const digits = '0123456789abcdef';
const between = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;

export function blankFrame(cols, rows, ms = 100) {
  const size = cols*rows;
  return {cols, rows, ms, ch:Array(size).fill(' '), fg:Array(size).fill(7),
    bg:Array(size).fill(-1), at:Array(size).fill(0)};
}

export function createProject({name = 'untitled', cols = 60, rows = 14} = {}) {
  if (!between(cols,1,limits.cols) || !between(rows,1,limits.rows))
    throw RangeError(`Choose a canvas from 1x1 to ${limits.cols}x${limits.rows}`);
  return {name, cols, rows, loop:true, entry:'none', frames:[blankFrame(cols,rows)]};
}

export function drawable(ch) {
  return typeof ch === 'string' && [...ch].length === 1 && !/[\p{C}\p{Z}]/u.test(ch.replace(' ','')) &&
    charWidth(ch) === 1;
}

/** Apply {x,y,ch,fg,bg} cells to one frame. Points outside the canvas are ignored. */
export function paint(project, index, cells) {
  const old = project.frames[index], {cols,rows} = project;
  const next = {...old, ch:[...old.ch], fg:[...old.fg], bg:[...old.bg]};
  let changed = false;
  for (const {x,y,ch,fg,bg} of cells) {
    if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
    const i = y*cols+x;
    if (next.ch[i] === ch && next.fg[i] === fg && next.bg[i] === bg) continue;
    next.ch[i] = ch;
    next.fg[i] = fg;
    next.bg[i] = bg;
    changed = true;
  }
  return changed ? {...project, frames:project.frames.with(index,next)} : project;
}

export function linePoints(x, y, x1, y1) {
  const points = [], dx = Math.abs(x1-x), dy = -Math.abs(y1-y);
  const sx = Math.sign(x1-x), sy = Math.sign(y1-y);
  let error = dx+dy;
  for (;;) {
    points.push({x,y});
    if (x === x1 && y === y1) return points;
    const twice = 2*error;
    if (twice >= dy) { error += dy; x += sx; }
    if (twice <= dx) { error += dx; y += sy; }
  }
}

export function boxPoints(x0, y0, x1, y1) {
  const left = Math.min(x0,x1), right = Math.max(x0,x1);
  const top = Math.min(y0,y1), bottom = Math.max(y0,y1), points = [];
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++)
    if (y === top || y === bottom || x === left || x === right) points.push({x,y});
  return points;
}

/** Four-way region of cells that look the same as the starting cell. */
export function fillPoints({cols,rows}, {ch,fg,bg}, x, y) {
  const start = y*cols+x, seen = new Set([start]), points = [];
  // A Set visits values added during iteration.
  for (const i of seen) {
    const px = i%cols, py = Math.floor(i/cols);
    points.push({x:px,y:py});
    for (const [nx,ny] of [[px-1,py],[px+1,py],[px,py-1],[px,py+1]]) {
      const n = ny*cols+nx;
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows &&
          ch[n] === ch[start] && fg[n] === fg[start] && bg[n] === bg[start]) seen.add(n);
    }
  }
  return points;
}

export function insertFrame(project, index, frame) {
  if (project.frames.length >= limits.frames) return project;
  return {...project, frames:project.frames.toSpliced(index,0,frame)};
}

export function removeFrame(project, index) {
  if (project.frames.length === 1) return project;
  return {...project, frames:project.frames.toSpliced(index,1)};
}

export function moveFrame(project, from, to) {
  if (to < 0 || to >= project.frames.length) return project;
  const frames = [...project.frames];
  frames.splice(to,0,...frames.splice(from,1));
  return {...project, frames};
}

export function setHold(project, index, ms) {
  const next = Math.max(limits.minMs, Math.min(limits.maxMs,ms));
  if (next === project.frames[index].ms) return project;
  return {...project, frames:project.frames.with(index,{...project.frames[index],ms:next})};
}

export function frameTimes({frames}) {
  const starts = [];
  let total = 0;
  for (const {ms} of frames) {
    starts.push(total);
    total += ms;
  }
  return {starts,total};
}

export function frameAt(project, ms) {
  const {starts,total} = frameTimes(project);
  if (ms >= total) return starts.length-1;
  return starts.findLastIndex(start => start <= ms);
}

// Two keys per frame hold its value, then change during the last millisecond.
// `values` gives the first and last value of each hold.
function holds(project, values) {
  const {starts,total} = frameTimes(project);
  return starts.flatMap((atMs,i) => [
    {atMs, value:values[i][0]},
    {atMs:i === starts.length-1 ? total : starts[i+1]-1, value:values[i][1]},
  ]);
}

/** The exact timeline TAF plays, in the preview and in an exported component. */
export function tracksFor(project, target) {
  const {total} = frameTimes(project);
  const tracks = [{target, property:'frame', durationMs:total,
    keyframes:holds(project,project.frames.map((_,i) => [i,i]))}];
  if (project.entry !== 'none')
    tracks.push({target, transition:project.entry, durationMs:Math.min(ENTRY_MS,total), easing:'easeOut'});
  return tracks;
}

/** Give each frame at least one column, then share the rest by hold time. */
export function timelineBlocks(project, width) {
  const {total} = frameTimes(project), spare = width-project.frames.length;
  let elapsed = 0, x = 0;
  return project.frames.map(({ms},i) => {
    elapsed += ms;
    const end = i+1+Math.floor(spare*elapsed/total), block = {x, w:end-x};
    x = end;
    return block;
  });
}

export function playheadTrack(project, target, blocks) {
  return {target, property:'x', durationMs:frameTimes(project).total,
    keyframes:holds(project,blocks.map(({x,w}) => [x,x+w-1]))};
}

const color = n => n === -1 ? '.' : digits[n];
function encodeFrame({cols,rows,ms,ch,fg,bg}) {
  const lines = (cells,encode) => Array.from({length:rows},(_,y) =>
    cells.slice(y*cols,(y+1)*cols).map(encode).join(''));
  return {ms, text:lines(ch,c => c), fg:lines(fg,color), bg:lines(bg,color)};
}

export function saveProject({name,cols,rows,loop,entry,frames}) {
  return JSON.stringify({studio:1,name,cols,rows,loop,entry,frames:frames.map(encodeFrame)},null,1)+'\n';
}

export function loadProject(text) {
  const raw = JSON.parse(text);
  if (raw?.studio !== 1) throw Error('Not a studio project');
  const {name,cols,rows,loop,entry,frames} = raw;
  if (typeof name !== 'string' || !/^[\w -]{1,40}$/.test(name)) throw Error('Invalid project name');
  if (!between(cols,1,limits.cols) || !between(rows,1,limits.rows)) throw Error('Invalid canvas size');
  if (typeof loop !== 'boolean' || !entries.includes(entry)) throw Error('Invalid playback settings');
  if (!Array.isArray(frames) || !between(frames.length,1,limits.frames)) throw Error('Invalid frame count');
  const decode = (lines,label,index,cell) => {
    const cells = Array.isArray(lines) && lines.length === rows ? lines.map(line => [...String(line)]) : [];
    if (cells.length !== rows || cells.some(line => line.length !== cols))
      throw Error(`Frame ${index+1} ${label} must be ${cols}x${rows}`);
    return cells.flat().map(value => {
      const result = cell(value);
      if (result === undefined) throw Error(`Frame ${index+1} has an invalid ${label} cell`);
      return result;
    });
  };
  const paletteColor = c => c === '.' ? -1 : digits.includes(c) ? digits.indexOf(c) : undefined;
  return {name,cols,rows,loop,entry,frames:frames.map((frame,i) => {
    if (!between(frame?.ms,limits.minMs,limits.maxMs)) throw Error(`Frame ${i+1} has an invalid hold`);
    return {cols, rows, ms:frame.ms, at:Array(cols*rows).fill(0),
      ch:decode(frame.text,'text',i,c => drawable(c) ? c : undefined),
      fg:decode(frame.fg,'fg',i,paletteColor), bg:decode(frame.bg,'bg',i,paletteColor)};
  })};
}

export const exportHeader = '// Drawn in TAF Studio.';

export function componentName(name) {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const joined = words.map(word => word[0].toUpperCase()+word.slice(1)).join('');
  return /^[A-Z]/.test(joined) ? joined : 'Art'+joined;
}

/** A standalone JSX module with no dependency on the studio. */
export function exportJsx(project) {
  const {cols,rows,loop,frames} = project, name = componentName(project.name);
  const list = lines => '[\n'+lines.map(line => '    '+JSON.stringify(line)+',\n').join('')+'  ]';
  const art = frames.map(frame => {
    const {text,fg,bg} = encodeFrame(frame);
    return `  {text:${list(text)}, fg:${list(fg)}, bg:${list(bg)}},\n`;
  }).join('');
  const tracks = tracksFor(project,'art').map(({target,...track}) => '  '+JSON.stringify(track)+',\n').join('');
  return `${exportHeader} ${cols}x${rows}, ${frames.length} frame${frames.length === 1 ? '' : 's'}, ${frameTimes(project).total} ms.
// Use <${name} /> in any TAF view, or play this file with taf start.
import { Timeline, runView } from '@lowtolerance/taf';

const cols = ${cols}, rows = ${rows};
// One character per cell. Colors are hex palette digits and a dot is the default.
const frames = [
${art}].map(({text,fg,bg}) => ({cols, rows, ch:[...text.join('')], fg:colors(fg), bg:colors(bg),
  at:new Uint8Array(cols*rows)}));
const tracks = [
${tracks}];

function colors(lines) {
  return Array.from(lines.join(''), c => c === '.' ? -1 : parseInt(c,16));
}

// Change revision to replay. The still frame is shown when motion is off.
export function ${name}({id = ${JSON.stringify(name)}, revision, ...props}) {
  const spec = {id:id+' timeline', loop:${loop}, tracks:tracks.map(track => ({...track,target:id}))};
  return <Timeline spec={spec} revision={revision}>
    <surface id={id} frame={frames[${loop ? 0 : frames.length-1}]} frames={frames} {...props} />
  </Timeline>;
}

export default function play(ui) {
  return runView(ui, view => <${name} x={Math.max(0,Math.floor((view.cols-cols)/2))}
    y={Math.max(0,Math.floor((view.rows-rows)/2))} />, {
    onKey({key}, {exit}) { if (key.name === 'escape' || key.ch === 'q') exit(); },
  });
}
`;
}

import { charWidth, strWidth } from '../term/width.js';
import { measure } from '../term/measure.js';
import { editUnits, positionAt, indexAt, sourceEdit, applySourceEdit } from './edit-units.js';
import { DIM } from '../term/screen.js';

// Compiler locations count UTF-16 units within a source line, even where a
// grapheme occupies two terminal cells or becomes one CP437 fallback glyph.
function sourceOffset(value,{line,column}) {
  let start = 0, end = value.indexOf('\n');
  while (line>1 && end!==-1) {
    start = end+1;
    end = value.indexOf('\n',start);
    line--;
  }
  return Math.min(end===-1 ? value.length : end,start+Math.max(0,column-1));
}

function cursorAt(value,units,offset) {
  if (!offset) return 0;
  // Legacy editing still moves by code point after initial placement.
  const runs = units?.runs ?? measure(value,{width:'grapheme',encoding:'utf8'});
  let index = 0;
  while (index<runs.length && runs[index].end<=offset) index++;
  return units ? index : [...value.slice(0,runs[index]?.start)].length;
}

// Legacy controls count code points. The opt-in profile keeps a cluster
// index across draws, recomputing it only after the underlying text changes.
export function initEditor({props:p}, old) {
  if (p.password) throw new TypeError('Use a password input for masked text');
  const raw = p.value ?? old?.value ?? p.defaultValue ?? '';
  if (typeof raw !== 'string') throw new TypeError('Expected editor text');
  const text = raw.replace(/\r\n?/g, '\n');
  if (/[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff]/u.test(text))
    throw new TypeError('Invalid editor text');
  const point = p.initialCursor;
  if (point!==undefined && (!Number.isSafeInteger(point?.line) || !Number.isSafeInteger(point?.column)))
    throw new TypeError('Expected integer initialCursor line and column');
  if (old?.value===text && p.maxLength===old.limit && p.textProfile?.encoding===old.units?.encoding)
    return old;
  const units = p.textProfile && editUnits(text,p.textProfile,p.maxLength);
  const chars = units?.chars ?? [...text].slice(0,p.maxLength);
  const value = chars.join('');
  let cursor = chars.length;
  if (point) {
    if (!old || (text!==old.value && value!==old.value)) {
      cursor = cursorAt(value,units,sourceOffset(value,point));
    } else {
      // Changing limits or display encoding alone is not a new document.
      const offset = old.units ? old.units.runs[old.cursor]?.start ?? old.value.length :
        [...old.value].slice(0,old.cursor).join('').length;
      cursor = cursorAt(value,units,offset);
    }
  }
  return {value, units, cursor, top:0, left:0, undo:[], redo:[], limit:p.maxLength};
}

function position(state) {
  if (state.units) return positionAt(state.units,state.cursor);
  const chars = [...state.value];
  const prefix = chars.slice(0,state.cursor).join('').split('\n');
  const caret = Math.max(1, charWidth(chars[state.cursor] ?? ' '));
  return {row:prefix.length-1, col:strWidth(prefix.at(-1)), caret};
}

function moveLine(node, delta, scroll = false) {
  const {state} = node;
  const {row,col} = position(state);
  const lines = state.units?.lines ?? state.value.split('\n');
  const next = Math.max(0,Math.min(lines.length-1,row+delta));
  if (scroll && next === row) return false;
  state.goal ??= col;
  if (state.units) {
    state.cursor = indexAt(state.units,next,state.goal);
    return true;
  }
  let offset = 0, width = 0;
  for (let i = 0; i < next; i++) offset += [...lines[i]].length + 1;
  for (const ch of lines[next]) {
    width += charWidth(ch);
    if (width > state.goal) break;
    offset++;
  }
  state.cursor = offset;
  return true;
}

// An unfocused editor can be inspected without relocating its insertion point.
export function scrollEditor(node, delta, focused) {
  const {state, area} = node;
  if (focused) return moveLine(node,delta,true);
  const height = area.bottom-area.top;
  const top = state.top + delta;
  if (top < 0 || top + height > (state.units?.lines.length ?? state.value.split('\n').length)) return false;
  state.top = top;
  return true;
}

function applyEdit(state, chars, change, reverse) {
  if (state.units) applySourceEdit(state,change,reverse);
  else {
    const {at, removed, inserted, before, after} = change;
    chars.splice(at, reverse ? inserted.length : removed.length, ...(reverse ? removed : inserted));
    state.cursor = reverse ? before : after;
    state.value = chars.join('');
  }
  state.goal = undefined;
  return {type:'change', value:state.value};
}

// Single-line input shares insertion and deletion, without retaining history.
export function editText(node, key) {
  const {state, props, type, area} = node;
  const editor = type === 'editor';
  const chars = state.units?.chars ?? [...state.value];
  const length = state.units?.length ?? chars.length;
  const i = state.cursor;
  if (key.super || key.hyper || key.meta) return false;
  if ((key.name==='char' || key.name==='text') && key.text) key={name:'paste',text:key.text};
  if (key.ctrl) {
    if (!editor || !['z','y'].includes(key.name)) return false;
    if (props.readOnly) return true;
    const undo = key.name === 'z';
    const change = (undo ? state.undo : state.redo).pop();
    if (!change) return true;
    (undo ? state.redo : state.undo).push(change);
    return applyEdit(state, chars, change, undo);
  }
  if (editor && ['up','down','pageup','pagedown'].includes(key.name)) {
    const step = key.name.startsWith('page') ? Math.max(1,area.bottom-area.top-1) : 1;
    moveLine(node, key.name.endsWith('up') ? -step : step);
    return true;
  }

  state.goal = undefined;
  let at = i, count = 0, insert = '';
  switch (key.name) {
    case 'place': {
      if (!editor || !Number.isSafeInteger(key.row) || !Number.isSafeInteger(key.col) ||
          key.row<0 || key.col<0) return false;
      state.goal=state.left+key.col;
      moveLine(node,state.top+key.row-position(state).row);
      state.goal=undefined;
      return true;
    }
    case 'home':
      state.cursor = editor ? chars.slice(0,i).lastIndexOf('\n')+1 : 0;
      return true;
    case 'end': {
      const end = editor ? chars.indexOf('\n',i) : -1;
      state.cursor = end < 0 ? chars.length : end;
      return true;
    }
    case 'left': state.cursor = Math.max(0,i-1); return true;
    case 'right': state.cursor = Math.min(chars.length,i+1); return true;
    case 'backspace':
      if (!i) return true;
      at--;
      count = 1;
      break;
    case 'delete':
      if (i === chars.length) return true;
      count = 1;
      break;
    case 'enter':
      if (!editor) return false;
      insert = '\n';
      break;
    case 'paste': {
      // Hosts post a paste as a single editing operation. Newlines in a
      // single-line field are spaces and cannot activate another control.
      if (typeof key.text !== 'string' || !key.text || key.text.length>8192) return true;
      const text = key.text.replace(/\r\n?/g,'\n').replace(/\t/g,'  ');
      if (/[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff]/u.test(text)) return true;
      const available = props.maxLength === undefined ? 16384 : Math.max(0,props.maxLength-length);
      const pasted = editor ? text : text.replaceAll('\n',' ');
      insert = state.units ? editUnits(pasted,props.textProfile,available).chars.join('') :
        [...pasted].slice(0,available).join('');
      if (!insert) return true;
      break;
    }
    case 'char':
      if (typeof key.ch !== 'string' || !/^[^\x00-\x1f\x7f-\x9f\ud800-\udfff]$/u.test(key.ch)) return true;
      insert = key.ch;
      break;
    default: return false;
  }
  if (props.readOnly || (insert && props.maxLength !== undefined && length >= props.maxLength)) return true;
  let change;
  if (state.units) change = sourceEdit(state,at,count,insert);
  else {
    const inserted = [...insert];
    change = {at, before:i, after:at+inserted.length, inserted, removed:chars.slice(at,at+count)};
  }
  if (editor) {
    state.redo.length = 0;
    state.undo.push(change);
    if (state.undo.length > 100) state.undo.shift();
  }
  return applyEdit(state, chars, change, false);
}

export function paintEditor(node, focused, write) {
  const {state, area, theme, style, placeholder} = node;
  const width = area.right-area.left, height = area.bottom-area.top;
  const lines = state.units?.lines ?? state.value.split('\n');
  const {row,col,caret} = position(state);
  state.top = Math.max(0, Math.min(state.top, lines.length-height));
  const lineWidth = state.units ? lines[row].cells : strWidth(lines[row]);
  state.left = Math.max(0, Math.min(state.left, lineWidth-width+1));
  if (focused) {
    state.top = Math.max(Math.min(state.top, row), row-height+1);
    state.left = Math.max(Math.min(state.left, col), col-width+Math.min(width,caret));
  }
  for (let i = 0; i < height; i++) {
    const hint = !state.value && !i;
    const line = lines[state.top+i];
    write(hint ? placeholder : state.units ? '' : line ?? '', {
      runs:hint ? node.hintRuns : state.units?.runs, from:line?.start, to:hint ? undefined : line?.end ?? 0,
      x:area.left-area.x-state.left, w:width+state.left, y:area.top-area.y+i,
      style:hint ? theme.placeholder ?? {at:style.at|DIM} : undefined,
    });
  }
  if (focused) return {x:area.left+col-state.left, y:area.top+row-state.top};
}

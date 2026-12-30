import { DIM, REVERSE, UNDERLINE } from '../term/screen.js';
import { charWidth, strWidth } from '../term/width.js';
import { editUnits } from './edit-units.js';
import { measure } from '../term/measure.js';
import { ListState } from './list.js';
import { initTable, measureTable, paintTable, tableKey } from './table.js';
import { editText, initEditor, paintEditor } from './editor.js';
import { literal } from './literal.js';
export { literal };

function label(value) {
  if (typeof value !== 'string') throw new TypeError('Expected a string label');
  return literal(value);
}

export function measureWidget(node) {
  const {type, props:p} = node;
  const children = p.children;
  node.interactive = type !== 'status' && type !== 'progress';
  if (type === 'button' || type === 'checkbox' || type === 'status') {
    if (children.some(child => typeof child !== 'string'))
      throw new TypeError('A widget label must contain only text');
    node.label = label(p.label ?? children.join(''));
    return {w:strWidth(node.label) + (type === 'status' ? 0 : 4), h:1};
  }
  if (children.length) throw new TypeError(type + ' cannot have children');
  if (type === 'formError') {
    node.interactive = false;
    return {w:0,h:1};
  }
  if (type === 'table') return measureTable(node);
  if (type === 'progress') {
    if (!Number.isFinite(p.value)) throw new TypeError('Expected a finite progress value');
    return {w:12, h:1};
  }
  if (type === 'input' || type === 'editor') {
    if (p.maxLength !== undefined && (!Number.isSafeInteger(p.maxLength) || p.maxLength < 0))
      throw new RangeError('Invalid maxLength');
    node.placeholder = label(p.placeholder ?? '');
    if (p.textProfile!==undefined) node.hintRuns = measure(node.placeholder,p.textProfile);
    const width = node.hintRuns?.reduce((n,run)=>n+run.cells,0) ?? strWidth(node.placeholder);
    return {w:Math.max(16, width), h:type === 'editor' ? 4 : 1};
  }

  if (!Array.isArray(p.items)) throw new TypeError('Expected an array of items');
  let w = 0;
  node.items = p.items.map(item => {
    const text = label(typeof item === 'string' ? item : item?.label);
    const width = strWidth(text) + 2;
    w = type === 'tabs' ? w + width + 1 : Math.max(w, width);
    return {text, width, disabled:!!item.disabled, action:item.action};
  });
  if (node.items.every(item => item.disabled)) node.interactive = false;
  return type === 'tabs' ? {w:Math.max(0,w-1), h:1} : {w, h:node.items.length};
}

// State belongs to one view instance. Controlled props override the previous
// value on every draw. Defaults are read only when a control first appears.
export function initWidget(node, previous) {
  const {type, props:p, items} = node;
  if (type === 'table') {
    initTable(node, previous);
  } else if (type === 'editor') {
    node.state = initEditor(node, previous);
  } else if (type === 'input') {
    const value = p.value ?? previous?.value ?? p.defaultValue ?? '';
    if (typeof value !== 'string' || /[\x00-\x1f\x7f-\x9f\ud800-\udfff]/u.test(value))
      throw new TypeError('Expected single-line input text');
    const same = previous?.value===value && previous.units?.encoding===p.textProfile?.encoding;
    if (same && previous.limit===p.maxLength) {
      node.state = previous;
      return;
    }
    const units = p.textProfile && editUnits(value,p.textProfile,p.maxLength);
    const chars = units?.chars ?? [...value].slice(0, p.maxLength);
    const cursor = same ? Math.min(previous.cursor, chars.length) : chars.length;
    node.state = {value:chars.join(''),cursor,units,limit:p.maxLength};
  } else if (type === 'checkbox') {
    node.state = {checked:p.checked ?? previous?.checked ?? p.defaultChecked ?? false};
  } else if (items) {
    const list = new ListState();
    list.sel = p.selected ?? previous?.sel ?? p.defaultSelected ?? 0;
    if (!Number.isSafeInteger(list.sel)) throw new RangeError('Invalid selection');
    list.top = previous?.top ?? 0;
    list.clamp(items.length, page(node));
    if (items[list.sel]?.disabled || !items.length) {
      list.sel = items.findIndex(item => !item.disabled);
    }
    if (list.sel >= 0) list.clamp(items.length, page(node));
    node.state = list;
  }
}

function page({area,hiddenHeight}) {
  return hiddenHeight ?? Math.max(1, area.bottom - area.top);
}

function select(node, key) {
  const {items, state:list, type} = node;
  let name = key.name;
  if (type === 'tabs') {
    if (name === 'left') name = 'up';
    else if (name === 'right') name = 'down';
    else if (name !== 'home' && name !== 'end') return false;
  }
  const before = list.sel;
  // ListState pages overlap by one row. A single-row viewport still moves.
  if (!list.key({name}, items.length, Math.max(2, page(node)))) return false;
  let step = ['up','end','pageup'].includes(name) ? -1 : 1;
  while (items[list.sel].disabled) {
    list.sel += step;
    if (list.sel < 0 || list.sel >= items.length) {
      if (name === 'up' || name === 'down') {
        list.sel = (list.sel + items.length) % items.length;
      } else {
        // When a page lands on a disabled edge, scan back toward the
        // previous selection. There is at least one enabled item.
        step = -step;
        list.sel += step;
      }
    }
  }
  list.clamp(items.length, page(node));
  return list.sel === before ? true : {type:'change', value:list.sel};
}

// Return false for an unbound key, true for a consumed key without a change,
// or the semantic event the controller should deliver after applying the edit.
export function widgetKey(node, key) {
  if (!node.interactive) return false;
  if (node.type === 'editor') return editText(node, key);
  if (key.ctrl) return false;
  const {type, state, items} = node;
  if (type === 'table') return tableKey(node, key);
  const enter = key.name === 'enter';
  const space = key.name === 'char' && key.ch === ' ';
  if (type === 'input') return enter ? {type:'activate', value:state.value} : editText(node, key);
  if (type === 'checkbox' && (enter || space)) {
    state.checked = !state.checked;
    return {type:'change', value:state.checked};
  }
  if (type === 'button' && (enter || space)) return {type:'activate'};
  if (items) {
    if (enter) return {type:'activate', value:state.sel, action:items[state.sel].action};
    return select(node, key);
  }
  return false;
}

function paintInput(node, focused, write) {
  const {state, props, area, style} = node;
  const chars = state.units?.chars ?? [...state.value];
  const cellWidth = i=>props.password ? 1 : state.units?.runs[i].cells ?? charWidth(chars[i]);
  const width = area.right - area.left;
  let start = 0, col = 0;
  if (focused) {
    // Reserve a cell for the insertion point, even at the end of a full line.
    start = state.cursor;
    const reserve = !props.password && state.units ? state.units.runs[start]?.cells ?? 1 : 1;
    while (start > 0 && col + cellWidth(start-1) <= width-reserve) col += cellWidth(--start);
  }
  node.inputStart = start;
  const runs = chars.length ? !props.password && state.units?.runs : node.hintRuns;
  const value = !chars.length ? node.placeholder : props.password ? '*'.repeat(Math.min(width,chars.length-start)) :
    runs ? '' : chars.slice(start).join('');
  write(value, {x:area.left-area.x, w:width, runs, from:start,
    style:chars.length ? {} : node.theme.placeholder ?? {at:style.at|DIM}});
  if (focused && area.y === area.top) return {x:area.left+col, y:area.y};
}

function paintItems(node, focused, write) {
  const {items, state, area, type, props, style} = node;
  const tabs = type === 'tabs';
  const width = area.right - area.left;
  let x = area.left - area.x;
  // Clear gaps and rows vacated by a shorter set of items on a partial redraw.
  if (tabs) write('');
  else for (let y = items.length - state.top; y < page(node); y++)
    write('', {y:area.top-area.y+y});
  if (tabs && state.sel >= 0) {
    // Start as far left as possible while keeping the active tab in view.
    let used = items[state.sel].width;
    state.top = state.sel;
    while (state.top && used + 1 + items[state.top-1].width <= width)
      used += 1 + items[--state.top].width;
  }
  node.itemTop = state.top;
  for (let i = state.top; i < items.length; i++) {
    const item = items[i], selected = i === state.sel;
    const y = tabs ? 0 : area.top - area.y + i - state.top;
    if (area.y + y >= area.bottom || x >= area.right - area.x) break;
    let patch;
    if (item.disabled) patch = node.theme.disabled ?? {at:style.at|DIM};
    else if (selected) patch = focused ? props.focusStyle ?? node.theme.focus ?? {at:style.at|REVERSE}
      : props.selectedStyle ?? node.theme.selected;
    const text = tabs ? (selected ? '[' + item.text + ']' : ' ' + item.text + ' ')
      : (selected ? '> ' : '  ') + item.text;
    if (!tabs && width > 2) {
      write(selected ? '> ' : '  ', {x,y,w:2,style:patch});
      write(item.text, {x:x+2,y,w:width-2,style:patch,
        overflow:props.overflow ?? (selected && focused ? 'scroll' : 'clip'), scrollKey:i});
    } else write(text, {x, y, w:tabs ? item.width : width, style:patch});
    if (tabs) x += item.width + 1;
  }
}

export function paintWidget(node, focused, write) {
  const {type, props, label, state, area} = node;
  if (type === 'formError') {
    return write(node.message ?? '', {overflow:props.overflow ?? 'auto'});
  }
  if (type === 'table') return paintTable(node, focused, write);
  if (node.items) return paintItems(node, focused, write);
  if (type === 'editor') return paintEditor(node, focused, write);
  if (type === 'input') return paintInput(node, focused, write);
  if (type === 'progress') {
    const n = Math.round(Math.max(0, Math.min(1, props.value)) * area.w);
    write('', {w:n, fill:'█'});
    write('', {x:n, w:area.w-n, fill:'░'});
  } else if (type === 'button') {
    write('[ ' + label + ' ]', {align:'center'});
  } else if (type === 'checkbox') {
    write((state.checked ? '[x] ' : '[ ] ') + label);
  } else {
    write(label, {align:props.align, overflow:props.overflow ?? 'auto'});
  }
}

export function widgetStyle(node, focused) {
  if (node.disabled) return node.theme.disabled ?? {at:node.style.at|DIM};
  if (focused && !node.items && node.type !== 'table') return node.props.focusStyle ?? node.theme.focus ?? {at:node.style.at|REVERSE};
  if (node.type === 'input') return {at:node.style.at|UNDERLINE};
  return {};
}

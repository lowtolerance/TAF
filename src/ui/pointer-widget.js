import { charWidth } from '../term/width.js';
import { scrollEditor } from './editor.js';
import { selectTableRow, tableKey } from './table.js';

// Column and tab separators have no action. Match the sizes used by paint.
function columnAt(items, first, offset, size) {
  for (let i = first; i < items.length; i++) {
    const width = items[i][size];
    if (offset < width) return i;
    if (offset === width) break;
    offset -= width + 1;
  }
}

// Return the identity of the painted part for matching press and release.
// Zero is a valid item. Table rows retain their public source index.
export function pointerPart(node, col, row) {
  const {area, type, items} = node;
  if (node.disabled || node.interactive === false || col < area.left || col >= area.right ||
      row < area.top || row >= area.bottom) return;
  if (type === 'table') {
    if (node.header && row === area.top) {
      const i = columnAt(node.columns,node.firstColumn,col-area.left,'size');
      if (node.columns[i]?.sortable) return 'header:' + i;
      return;
    }
    const pos = node.itemTop + row - area.top - Number(node.header);
    if (pos < node.props.rows.length) return node.paintedOrder?.[pos] ?? pos;
    return;
  }
  if (items) {
    if (type === 'tabs' && row !== area.y) return;
    const i = type === 'tabs' ? columnAt(items,node.itemTop,col-area.left,'width')
      : node.itemTop + row - area.top;
    if (items[i] && !items[i].disabled) return i;
    return;
  }
  if (node.widget && type !== 'editor' && row !== area.y) return;
  return 'body';
}

function selectItem({state,items,area}, index) {
  if (index === state.sel) return true;
  state.sel = index;
  state.clamp(items.length,area.bottom-area.top);
  return {type:'change',value:index};
}

function placeInput({state,props,inputStart}, col) {
  const chars = state.units?.chars ?? [...state.value];
  let cursor = inputStart;
  while (cursor < chars.length) {
    col -= props.password ? 1 : state.units?.runs[cursor].cells ?? charWidth(chars[cursor]);
    if (col < 0) break;
    cursor++;
  }
  state.cursor = cursor;
  return true;
}

// Defer every mutation until the controller has routed the cancelable key.
export function pointerCommand(node, part, col, row) {
  const {type, state, area} = node;
  if (type === 'editor' || type === 'input') {
    const key = {name:'place',col:col-area.left,row:row-area.top};
    return type === 'editor' ? {key} : {key, apply:() => placeInput(node,col-area.left)};
  }
  if (type === 'table') {
    if (typeof part === 'string') {
      const key = {name:'char',ch:' '};
      return {key, apply() {
        state.column = Number(part.slice('header:'.length));
        return tableKey(node,key);
      }};
    }
    if (part !== state.sel) {
      const pos = node.itemTop + row - area.top - Number(node.header);
      return {key:{name:pos < state.list.sel ? 'up' : 'down'}, apply:() => selectTableRow(node,pos)};
    }
  }
  if (node.items && (type === 'tabs' || part !== state.sel)) {
    const name = type === 'tabs' ? (part < state.sel ? 'left' : 'right') : (part < state.sel ? 'up' : 'down');
    return {key:{name}, apply:() => selectItem(node,part), activate:type === 'menu'};
  }
  return {key:{name:'enter'}};
}

// Unlike arrow-key navigation, a wheel at the edge bubbles to an ancestor.
export function scrollWidget(node, deltaRows, focused) {
  const {type,state,items} = node;
  if (!node.interactive || node.disabled) return false;
  if (type === 'editor') return scrollEditor(node,deltaRows,focused);
  if (type === 'table') {
    const next = state.list.sel + deltaRows;
    if (next < 0 || next >= node.props.rows.length) return false;
    return selectTableRow(node,next);
  }
  if (type === 'list' || type === 'menu') {
    let next = state.sel + deltaRows;
    while (items[next]?.disabled) next += deltaRows;
    if (items[next]) return selectItem(node,next);
  }
  return false;
}

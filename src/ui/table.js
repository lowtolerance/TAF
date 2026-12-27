import { ListState } from './list.js';
import { literal } from './literal.js';
import { strWidth } from '../term/width.js';
import { BOLD, REVERSE, UNDERLINE } from '../term/screen.js';

export function measureTable(node) {
  const {columns, rows} = node.props;
  if (!Array.isArray(columns) || !columns.length || !Array.isArray(rows))
    throw new TypeError('A table needs columns and rows');
  node.interactive = rows.length > 0;
  let w = columns.length-1;
  node.columns = Array.from(columns, (spec,i) => {
    const column = typeof spec === 'string' ? {label:spec} : spec;
    if (typeof column?.label !== 'string') throw new TypeError('Invalid table column label');
    const label = literal(column.label);
    const {key=i, align='start', sortable=true, overflow} = column;
    const width = column.w ?? Math.max(4,strWidth(label)+2);
    const grow = column.grow ?? (column.w === undefined ? 1 : 0);
    if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(grow) || grow < 0)
      throw new RangeError('Invalid table column dimensions');
    if (!['start','center','end'].includes(align)) throw new TypeError('Invalid table alignment');
    if (typeof key !== 'string' && !Number.isSafeInteger(key)) throw new TypeError('Invalid column key');
    w += width;
    return {key, label, align, sortable, width, grow, overflow};
  });
  node.baseWidth = w;
  return {w,h:Math.max(1,rows.length)+(node.props.header === false ? 0 : 1)};
}

function cell(row, key) {
  if (row == null || typeof row !== 'object') throw new TypeError('Invalid table row');
  const value = Object.hasOwn(row,key) ? row[key] : null;
  if (value == null || typeof value === 'string' || typeof value === 'boolean' ||
      Number.isFinite(value)) return value ?? null;
  throw new TypeError('Expected text, a finite number, a boolean or null in a table cell');
}

function compare(a,b) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a !== typeof b) return typeof a < typeof b ? -1 : 1;
  return a < b ? -1 : 1;
}

// Only DataGrid owns immutable page arrays. Keep one permutation and its
// inverse for that page. Ordinary mutable Table rows still sort on each draw.
const gridOrders = new WeakMap();

// The public index always addresses the source rows. The viewport navigates
// positions in a private permutation. Unsorted tables read only visible rows.
function orderRows(node) {
  const {columns, state:s, props:{rows}} = node;
  s.order = null;
  s.list.sel = s.sel;
  if (s.sort) {
    const {column,direction} = s.sort;
    if (!Number.isSafeInteger(column) || !columns[column]?.sortable ||
        !['asc','desc'].includes(direction)) throw new RangeError('Invalid table sort');
    const key = columns[column].key;
    const grid = node.props.gridKeys;
    let cached = grid && gridOrders.get(rows);
    if (!cached || cached.key!==key || cached.direction!==direction) {
      const values = Array.from(rows,row => cell(row,key));
      const sign = direction === 'asc' ? 1 : -1;
      const order = values.map((_,i) => i).sort((a,b) => sign * compare(values[a],values[b]));
      cached = {key,direction,order};
      if (grid) {
        cached.positions = new Uint32Array(order.length);
        order.forEach((index,pos)=>{ cached.positions[index]=pos; });
        gridOrders.set(rows,cached);
      }
    }
    s.order = cached.order;
    s.list.sel = cached.positions?.[s.sel] ?? s.order.indexOf(s.sel);
  }
  s.list.clamp(rows.length, node.page);
}

export function initTable(node, previous) {
  const {props:p, area, columns} = node;
  const height = node.hiddenHeight ?? area.bottom-area.top;
  node.header = p.header !== false && height > 1;
  node.page = Math.max(1, height-Number(node.header));
  const sel = p.selected ?? previous?.sel ?? p.defaultSelected ?? 0;
  if (!Number.isSafeInteger(sel)) throw new RangeError('Invalid table selection');
  let sort = p.sort !== undefined ? p.sort : previous ? previous.sort : p.defaultSort ?? null;
  // A reconfigured table may remove the column a user sorted by.
  if (p.sort === undefined && previous?.sort && !columns[sort.column]?.sortable) sort = null;
  if (sort !== null && typeof sort !== 'object') throw new TypeError('Invalid table sort');
  const list = new ListState();
  list.top = previous?.list.top ?? 0;
  const column = Math.min(previous?.column ?? sort?.column ?? 0, columns.length-1);
  node.state = {list, column, sort:sort && {...sort}, sel:Math.min(p.rows.length-1,Math.max(0,sel))};
  orderRows(node);
}

export function tableKey(node, {name,ch}) {
  const {state:s, props:{rows}, columns} = node;
  if (node.props.resizeGridColumn && name==='char' && (ch==='+' || ch==='-')) {
    const column=columns[s.column];
    const current=column.size ?? column.width;
    const width=Math.max(1,Math.min(300,current+(ch==='+' ? 1 : -1)));
    node.props.resizeGridColumn(s.column,width);
    return true;
  }
  if (name === 'left' || name === 'right') {
    s.column = Math.max(0, Math.min(columns.length-1, s.column + (name === 'left' ? -1 : 1)));
    return true;
  }
  if (name === 'char' && ch === ' ' && columns[s.column].sortable) {
    const prev = s.sort?.column === s.column ? s.sort.direction : null;
    s.sort = prev === 'desc' ? null : {column:s.column, direction:prev ? 'desc' : 'asc'};
    orderRows(node);
    return {type:'sort', value:s.sort && {...s.sort}};
  }
  if (name === 'enter') return {type:'activate', value:s.sel};
  if (!s.list.key({name},rows.length,Math.max(2,node.page))) return false;
  return selectTableRow(node,s.list.sel);
}

export function selectTableRow(node, position) {
  const {state:s,props:{rows}} = node;
  s.list.sel = position;
  s.list.clamp(rows.length,node.page);
  const index = s.order ? s.order[s.list.sel] : s.list.sel;
  if (s.sel === index) return true;
  s.sel = index;
  return {type:'change', value:index};
}

function fitColumns({columns,baseWidth,state}, width) {
  const extra = Math.max(0,width-baseWidth);
  const weight = columns.reduce((sum,c) => sum+c.grow,0);
  let used = 0, share = 0;
  for (const column of columns) {
    used += column.grow;
    const next = weight ? Math.round(extra * (used/weight)) : 0;
    column.size = Math.min(width,column.width + next - share);
    share = next;
  }
  let first = state.column, remaining = width-columns[first].size;
  while (first && columns[first-1].size+1 <= remaining) remaining -= columns[--first].size+1;
  return first;
}

export function paintTable(node, focused, write) {
  const {props:p, columns, state:s, area, theme, style} = node;
  const width = area.right-area.left, height = area.bottom-area.top;
  const first = fitColumns(node,width);
  node.firstColumn = first;
  node.itemTop = s.list.top;
  node.paintedOrder = s.order;
  const x = area.left-area.x;
  for (let line = 0; line < height; line++) {
    const y = area.top-area.y+line;
    const header = node.header && line === 0;
    const pos = s.list.top + line - Number(node.header);
    const index = s.order ? s.order[pos] : pos;
    let ink;
    if (header) ink = p.headerStyle ?? theme.header ?? {at:style.at|BOLD};
    else if (!node.disabled && index === s.sel && s.sel >= 0) ink = focused
      ? p.focusStyle ?? theme.focus ?? {at:style.at|REVERSE}
      : p.selectedStyle ?? theme.selected ?? {at:style.at|UNDERLINE};
    const empty = !header && !p.rows.length && pos === 0;
    write(empty ? p.emptyText ?? 'No rows' : '', {x,y,w:width,style:ink});
    if (!header && pos >= p.rows.length) continue;
    let col = 0;
    for (let i = first; i < columns.length && col < width; i++) {
      const {key, size, label, align} = columns[i];
      const w = Math.min(size,width-col);
      let text, patch = ink;
      if (header) {
        const marker = s.sort?.column === i ? (s.sort.direction === 'asc' ? '^ ' : 'v ') : '';
        text = marker + label;
        if (focused && s.column === i) patch = {...ink, at:(ink?.at ?? style.at)|UNDERLINE};
      } else {
        text = String(cell(p.rows[index],key) ?? '');
      }
      const overflow = header ? 'clip' : columns[i].overflow ?? p.overflow ??
        (focused && index === s.sel ? 'scroll' : 'clip');
      write(text, {x:x+col,y,w,align,style:patch,overflow,scrollKey:[index,i]});
      col += size+1;
    }
  }
}

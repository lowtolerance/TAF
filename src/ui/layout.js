import { strWidth } from '../term/width.js';
import { normalize } from './node.js';
import { measureWidget } from './widgets.js';
import { literal } from './literal.js';

// Retain the logical origin even when part of a view is clipped. A child of a
// partially visible box must not move, re-center or grow to fit the visible part.
export function region(parent, { x = 0, y = 0, w = Math.max(0, parent.w - x), h = Math.max(0, parent.h - y) }) {
  if (![x,y,w,h].every(Number.isSafeInteger) || w < 0 || h < 0)
    throw new RangeError('Expected integer x, y and non-negative integer w, h');
  x += parent.x;
  y += parent.y;
  if (![x,y,x+w,y+h].every(Number.isSafeInteger)) throw new RangeError('Bounds overflow');
  return {
    x, y, w, h,
    left: Math.max(parent.left, x), right: Math.min(parent.right, x+w),
    top: Math.max(parent.top, y), bottom: Math.min(parent.bottom, y+h),
  };
}

export function surfaceFrame(props) {
  if (props.children.length) throw new TypeError('A surface cannot have children');
  const {cols, rows, ch, fg, bg, at} = props.frame ?? {};
  if (![cols,rows].every(n => Number.isSafeInteger(n) && n > 0)
      || !Array.isArray(ch) || ![ch,fg,bg,at].every(a =>
        (Array.isArray(a) || ArrayBuffer.isView(a)) && a.length === cols * rows))
    throw new TypeError('Invalid surface frame dimensions or arrays');
  return props.frame;
}

function size(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Expected a non-negative integer size');
  return n;
}

function offset(align, free) {
  if (align === 'center') return Math.floor(free / 2);
  if (align === 'end') return free;
  if (align === 'start') return 0;
  throw new TypeError('Invalid layout alignment');
}

// Keep the same sanitized glyphs and cell count through alignment and paint.
export function measureLine(text) {
  const value = literal(text);
  return {value, width:strWidth(value)};
}

// Measure once, bottom up. Adjacent literal children still form one text run.
function measure(children) {
  const nodes = [];
  for (let i = 0; i < children.length; i++) {
    let child = children[i];
    if (typeof child === 'string') {
      while (typeof children[i+1] === 'string') child += children[++i];
      child = {type:'text', props:{children:[child]}};
    }
    const {type, props} = child;
    const node = {type, props};
    let w = 0, h = 0;
    const vertical = type === 'column' || type === 'form';
    if (type === 'box' || type === 'row' || vertical) {
      node.children = measure(props.children);
      const padding = size(props.padding ?? 0);
      const gap = size(props.gap ?? 0);
      for (const item of node.children) {
        const dx = type === 'box' ? item.props.x ?? 0 : 0;
        const dy = type === 'box' ? item.props.y ?? 0 : 0;
        w = type === 'row' ? w + item.w : Math.max(w, item.w + dx);
        h = vertical ? h + item.h : Math.max(h, item.h + dy);
      }
      const gaps = Math.max(0, node.children.length-1) * gap;
      const edges = 2 * (padding + (type === 'box' ? 1 : 0));
      w += edges + (type === 'row' ? gaps : 0);
      h += edges + (vertical ? gaps : 0);
      if (type === 'box' && typeof props.title === 'string')
        w = Math.max(w, strWidth(literal(props.title))+6);
    } else if (type === 'surface') {
      if (props.onDrag !== undefined && (typeof props.onDrag !== 'function' || !props.id))
        throw TypeError('Expected an onDrag handler and a stable surface id');
      ({cols:w, rows:h} = surfaceFrame(props));
    } else if (type === 'text') {
      if (props.children.some(item => typeof item !== 'string'))
        throw new TypeError('A text node must contain only text');
      node.text = props.children.length === 1 ? props.children[0] : props.children.join('');
      node.lines = node.text.includes('\n')
        ? node.text.split(/\r?\n/).map(measureLine) : [measureLine(node.text)];
      for (const line of node.lines) w = Math.max(w, line.width);
      h = node.lines.length;
    } else {
      node.widget = true;
      ({w,h} = measureWidget(node));
    }
    node.w = size(props.w === undefined ? w : props.w);
    node.h = size(props.h === undefined ? h : props.h);
    node.grow = size(props.grow ?? 0);
    nodes.push(node);
  }
  return nodes;
}

// Reserve fixed and intrinsic sizes first. Flexible children start at zero
// unless given an explicit basis. Rounding cumulative shares preserves all cells.
function flow(node, area) {
  const row = node.type === 'row';
  const main = row ? 'w' : 'h', cross = row ? 'h' : 'w';
  const {gap = 0, align = 'stretch', justify = 'start'} = node.props;
  const items = node.children;
  let total = 0, used = Math.max(0, items.length-1) * gap;
  for (const item of items) {
    total = size(total + item.grow);
    item.basis = item.grow ? item.props[main] ?? 0 : item[main];
    used = size(used + item.basis);
  }
  const available = Math.max(0, area[main] - used);
  let pos = offset(justify, total ? 0 : available);
  let weight = 0, allocated = 0;
  for (const item of items) {
    weight += item.grow;
    const share = total ? Math.round(available * (weight / total)) : 0;
    const length = item.basis + share - allocated;
    allocated = share;
    const breadth = item.props[cross] ?? (align === 'stretch' ? area[cross] : Math.min(item[cross], area[cross]));
    const start = align === 'stretch' ? 0 : offset(align, Math.max(0, area[cross] - breadth));
    const slot = region(area, row
      ? {x:pos, y:start, w:length, h:breadth}
      : {x:start, y:pos, w:breadth, h:length});
    item.area = region(slot, {x:item.props.x, y:item.props.y, w:slot.w, h:slot.h});
    pos += length + gap;
  }
}

// A single geometry pass feeds both painting and focus traversal. The original
// absolute positioning rules apply at the root and inside a box.
export function layout(screen, tree, bounds, timelines, components) {
  const {cols:w, rows:h} = screen;
  const root = region({x:0, y:0, w, h, left:0, top:0, right:w, bottom:h}, bounds);
  const nodes = [];
  function visit(children, area, parent) {
    for (let i = 0; i < children.length; i++) {
      const node = children[i];
      const {props, type} = node;
      node.parent = parent;
      node.path = parent ? parent.path + '.' + i : '@' + i;
      node.disabled = !!(parent?.disabled || props.disabled);
      if (!node.area && props.center) {
        const w = Math.min(area.w, node.w), h = Math.min(area.h, node.h);
        node.area = region(area, {x:Math.floor((area.w-w)/2), y:Math.floor((area.h-h)/2), w, h});
      }
      node.area ??= region(area, props);
      const a = node.area;
      node.visible = a.left < a.right && a.top < a.bottom;
      nodes.push(node);
      if (!node.children) continue;
      const inset = (props.padding ?? 0) + (type === 'box' ? 1 : 0);
      const inner = region(a, {x:inset, y:inset, w:Math.max(0,a.w-2*inset), h:Math.max(0,a.h-2*inset)});
      if (type !== 'box') flow(node, inner);
      visit(node.children, inner, node);
    }
  }
  visit(measure(normalize(tree, timelines, components)), root);
  return {root,nodes};
}

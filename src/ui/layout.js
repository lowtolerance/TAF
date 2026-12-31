import { checkComposite } from './blend.js';
import { adapt, defaultBreakpoints, geometry } from './responsive.js';
import { size, offset, tracks, breadth, clamp } from './flow.js';
import { paragraphs, reflow } from './reflow.js';
import { strWidth } from '../term/width.js';
import { normalize } from './node.js';
import { measureWidget } from './widgets.js';
import { literal } from './literal.js';

// Retain the logical origin even when part of a view is clipped. A child of a
// partially visible box must not move, re-center or grow to fit the visible part.
export function region(parent, { x = 0, y = 0, w = Math.max(0, parent.w - x), h = Math.max(0, parent.h - y) }) {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) ||
      !Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 0 || h < 0)
    throw new RangeError('Expected integer x, y and non-negative integer w, h');
  x += parent.x;
  y += parent.y;
  const right = x+w, bottom = y+h;
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) ||
      !Number.isSafeInteger(right) || !Number.isSafeInteger(bottom)) throw new RangeError('Bounds overflow');
  return {
    x, y, w, h,
    left: Math.max(parent.left, x), right: Math.min(parent.right, right),
    top: Math.max(parent.top, y), bottom: Math.min(parent.bottom, bottom),
  };
}

export function surfaceFrame(props) {
  if (props.children.length) throw new TypeError('A surface cannot have children');
  const {cols, rows, ch, fg, bg, at} = props.frame ?? {};
  if (![cols,rows].every(n => Number.isSafeInteger(n) && n > 0)
      || !Array.isArray(ch) || ![ch,fg,bg,at].every(a =>
        (Array.isArray(a) || ArrayBuffer.isView(a)) && a.length === cols * rows))
    throw new TypeError('Invalid surface frame dimensions or arrays');
  if (props.frame.coverage !== undefined && props.frame.coverage?.length!==cols*rows)
    throw RangeError('Expected one coverage byte per source cell');
  if (props.mask !== undefined && (!(props.mask instanceof Uint8Array) || props.mask.length!==cols*rows))
    throw RangeError('Expected one mask byte per source cell');
  return props.frame;
}

// Keep the same sanitized glyphs and cell count through alignment and paint.
export function measureLine(text) {
  // Printable ASCII needs neither sanitization nor a width walk. Only these
  // strings have a guaranteed one-to-one mapping from indices to cells.
  if (typeof text==='string' && !/[^\x20-\x7e]/.test(text))
    return {value:text, width:text.length, ascii:true};
  const value = literal(text);
  return {value, width:strWidth(value), ascii:false};
}

// Measure once, bottom up. Adjacent literal children still form one text run.
function measure(children, scope) {
  const nodes = [];
  for (let i = 0; i < children.length; i++) {
    let child = children[i];
    if (typeof child === 'string') {
      while (typeof children[i+1] === 'string') child += children[++i];
      child = {type:'text', props:{children:[child]}};
    }
    const type = child.type;
    const props = adapt(child.props,scope);
    const node = {type,props};
    if (child.owner !== undefined) node.owner = child.owner;
    node.priority = size(props.priority ?? 0);
    node.shrink = size(props.shrink ?? 0);
    if (props.hidden !== undefined && typeof props.hidden !== 'boolean') throw TypeError('Expected boolean hidden');
    if (props.zIndex!==undefined && !Number.isSafeInteger(props.zIndex)) throw RangeError('Expected an integer zIndex');
    if (type==='layer' || type==='surface') checkComposite(props);
    if (scope.depth || type==='layer' || props.responsive || props.wrap || type==='stack') node.inspectSize = scope.size;
    let w = 0, h = 0;
    const overlay = type==='box' || type==='layer';
    if (overlay || type==='row' || type==='column' || type==='form' || type==='stack' || type==='container') {
      const direction = props.direction ?? (type==='row' ? 'row' : 'column');
      if (!['row','column'].includes(direction)) throw TypeError('Invalid layout direction');
      if (props.wrap !== undefined && typeof props.wrap !== 'boolean') throw TypeError('Expected boolean flow wrap');
      node.row = direction==='row';
      node.expand = child.expand;
      // Drop the cursor and previous frame as soon as expansion returns.
      if (node.expand) child.expand = undefined;
      node.children = measure(props.children,scope);
      const padding = size(props.padding ?? 0);
      const gap = size(props.gap ?? 0);
      let count = 0;
      for (const item of node.children) {
        if (item.props.hidden) continue;
        count++;
        if (item.reflows) node.reflows = true;
        const dx = overlay ? item.props.x ?? 0 : 0;
        const dy = overlay ? item.props.y ?? 0 : 0;
        w = node.row ? w + item.w : Math.max(w, item.w + dx);
        h = !node.row && !overlay ? h + item.h : Math.max(h, item.h + dy);
      }
      const gaps = Math.max(0,count-1) * gap;
      const edges = 2 * (padding + (type === 'box' ? 1 : 0));
      w += edges + (node.row ? gaps : 0);
      h += edges + (!node.row && !overlay ? gaps : 0);
      if (props.wrap && node.row) node.reflows = true;
      if (type === 'box' && typeof props.title === 'string')
        w = Math.max(w, strWidth(literal(props.title))+6);
    } else if (type === 'surface') {
      if (props.pointerEvents!==undefined && !['auto','none'].includes(props.pointerEvents))
        throw TypeError('Expected auto or none for pointerEvents');
      if (props.pointerEvents==='none' && (props.focusable || props.onPointer || props.onDrag || props.onKey || props.onKeyCapture))
        throw TypeError('Only passive surfaces may pass through pointer input');
      if (props.onDrag !== undefined && (typeof props.onDrag !== 'function' || !props.id))
        throw TypeError('Expected an onDrag handler and a stable surface id');
      ({cols:w, rows:h} = surfaceFrame(props));
    } else if (type === 'text') {
      if (props.children.some(item => typeof item !== 'string'))
        throw new TypeError('A text node must contain only text');
      node.text = props.children.length === 1 ? props.children[0] : props.children.join('');
      if (props.wrap && !['word','grapheme'].includes(props.wrap)) throw TypeError('Invalid text wrap mode');
      if (props.wrap) {
        node.reflows = true;
        node.paragraphs = paragraphs(node.text,props.encoding ?? scope.encoding);
      }
      node.lines = node.paragraphs ?? (node.text.includes('\n')
        ? node.text.split(/\r?\n/).map(measureLine) : [measureLine(node.text)]);
      for (const line of node.lines) w = Math.max(w, line.width);
      h = node.lines.length;
    } else {
      node.widget = true;
      ({w,h} = measureWidget(node));
    }
    node.contentW = w;
    node.contentH = h;
    node.w = clamp(node,'w',size(props.w===undefined ? w : props.w));
    node.h = clamp(node,'h',size(props.h===undefined ? h : props.h));
    node.grow = size(props.grow ?? 0);
    nodes.push(node);
  }
  return nodes;
}

// Resolve width before a vertical parent reserves the height of its prose
// and toolbars. Stop at a size boundary. No speculative JSX or feedback from
// the content to the allocation that supplied its query dimensions.
function prepare(node,width) {
  if (node.expand || !node.reflows || node.prepared===width) return;
  node.prepared = width;
  const {padding=0,gap=0,wrap} = node.props;
  let h = 0;
  if (node.paragraphs) {
    node.lines = reflow(node.paragraphs,width,wrap);
    node.contentW = 0;
    for (const line of node.lines) node.contentW = Math.max(node.contentW,line.width);
    h = node.lines.length;
  } else {
    const inset = padding + (node.type==='box' ? 1 : 0);
    const inner = Math.max(0,width-inset*2);
    if (node.type==='box' || node.type==='layer') {
      for (const child of node.children) {
        if (child.props.hidden) continue;
        const p = child.props;
        const available = Math.max(0,inner-(p.x ?? 0));
        prepare(child,p.center ? Math.min(inner,child.w) : clamp(child,'w',p.w ?? available));
        h = Math.max(h,child.h+(p.y ?? 0));
      }
    } else if (node.row) {
      node.tracks = tracks(node,inner);
      for (const line of node.tracks) {
        let height = 0;
        for (const child of line.items) {
          prepare(child,child.length);
          height = Math.max(height,child.h);
        }
        line.height = height;
        h += height;
      }
      h += Math.max(0,node.tracks.length-1)*gap;
    } else {
      let count = 0;
      for (const child of node.children) {
        if (child.props.hidden) continue;
        if (count++) h += gap;
        prepare(child,breadth(node,child,inner));
        h += child.h;
      }
    }
    h += inset*2;
  }
  node.contentH = h;
  if (node.props.h===undefined) node.h = clamp(node,'h',size(h));
}

function flow(node, area) {
  const {row} = node;
  const {gap=0,align='stretch',justify='start',wrap} = node.props;
  const lines = node.tracks ?? tracks(node,row ? area.w : area.h);
  let across = 0;
  let longest = 0;
  for (const line of lines) {
    let extent = row ? area.h : area.w;
    if (wrap && lines.length>1) {
      extent = line.height ?? 0;
      if (line.height===undefined)
        for (const item of line.items) extent = Math.max(extent,row ? item.h : item.w);
    }
    let pos = offset(justify,line.free);
    for (const item of line.items) {
      const length = item.length;
      const span = breadth(node,item,extent);
      const start = across + (align==='stretch' ? 0 : offset(align, Math.max(0,extent-span)));
      const slot = region(area,row
        ? {x:pos, y:start, w:length, h:span}
        : {x:start, y:pos, w:span, h:length});
      const {x,y} = item.props;
      item.area = x===undefined && y===undefined ? slot : region(slot,{x,y,w:slot.w,h:slot.h});
      pos += length + gap;
    }
    longest = Math.max(longest,pos-gap);
    across += extent + gap;
  }
  const edges = 2*(node.props.padding ?? 0);
  node.contentW = edges + (row ? longest : Math.max(0,across-gap));
  node.contentH = edges + (row ? Math.max(0,across-gap) : longest);
}

function absolute(node,area) {
  const p = node.props;
  if (p.center) {
    const w = Math.min(area.w,node.w);
    prepare(node,w);
    const h = Math.min(area.h,node.h);
    return region(area,{x:Math.floor((area.w-w)/2),y:Math.floor((area.h-h)/2),w,h});
  }
  const w = clamp(node,'w',p.w ?? Math.max(0,area.w-(p.x ?? 0)));
  const h = clamp(node,'h',p.h ?? Math.max(0,area.h-(p.y ?? 0)));
  return region(area,{x:p.x,y:p.y,w,h});
}

// A single geometry pass feeds painting, semantics, motion and input.
export function layout(screen, tree, bounds, timelines, components, encoding='utf8', client) {
  const {cols:w, rows:h} = screen;
  const root = region({x:0,y:0,w,h,left:0,top:0,right:w,bottom:h},bounds);
  const viewport = geometry(w,h);
  const outer = {viewport, size:root.w===w && root.h===h ? viewport : geometry(root.w,root.h),
    definitions:defaultBreakpoints, encoding, color:client?.color, depth:0};
  const nodes = [];
  let reordered = false;
  function visit(children, area, parent, scope) {
    for (let i=0; i<children.length; i++) {
      const node = children[i];
      const {props,type} = node;
      if (props.zIndex) reordered = true;
      node.parent = parent;
      node.path = parent ? parent.path+'.'+i : '@'+i;
      node.hidden = !!(parent?.hidden || props.hidden);
      // A tint below the glyph threshold must not activate an unseen control.
      // Preserve its allocation and any modal barrier while fading.
      if (parent?.alpha!==undefined || ((type==='layer' || type==='surface') && props.opacity!==undefined)) {
        node.alpha = Math.round((parent?.alpha ?? 255)*(props.opacity ?? 1));
        node.tint = node.alpha<128;
      }
      node.disabled = !!(node.hidden || parent?.disabled || props.disabled || node.tint);
      if (node.hidden) node.area = region(area,{w:0,h:0});
      node.area ??= absolute(node,area);
      const a = node.area;
      node.visible = a.left<a.right && a.top<a.bottom;
      nodes.push(node);
      prepare(node,a.w);
      if (!node.children) continue;
      const inset = (props.padding ?? 0) + (type==='box' ? 1 : 0);
      const inner = inset===0 ? a : region(a,{x:inset,y:inset,w:Math.max(0,a.w-2*inset),h:Math.max(0,a.h-2*inset)});
      let local = scope;
      if (node.expand) {
        if (scope.depth>=32) throw RangeError('Container nesting limit exceeded');
        const definitions = props.breakpoints ?? scope.definitions;
        node.inspectSize = geometry(inner.w,inner.h,definitions,client);
        local = {...scope,size:node.inspectSize,definitions,depth:scope.depth+1};
        const expand = node.expand;
        node.expand = undefined;
        node.children = measure(expand(local),local);
        // The outer basis is final. Only the inner flow can change.
        node.reflows = node.row && props.wrap || node.children.some(child=>child.reflows);
        prepare(node,a.w);
      }
      if (type!=='box' && type!=='layer') flow(node,inner);
      const start = nodes.length;
      visit(node.children,inner,node,local);
      if (type==='layer') node.descendants = nodes.length-start;
      if ((type==='box' || type==='layer') && node.inspectSize) {
        // Absolute children can wrap below their natural width. Only actual
        // allocations and the border count towards a panel's overflow.
        node.contentW = node.contentH = 2*inset;
        for (const item of node.children) {
          if (item.hidden) continue;
          node.contentW = Math.max(node.contentW,item.area.x-a.x+item.area.w+inset);
          node.contentH = Math.max(node.contentH,item.area.y-a.y+item.area.h+inset);
        }
      }
    }
  }
  const children = measure(normalize(tree,timelines,components,outer),outer);
  visit(children,root,undefined,outer);
  if (!reordered) return {root,nodes};
  // Leave source order, layout, stable paths and tab stops alone. Paint each
  // sibling's entire subtree together, including equal-depth siblings.
  const paintNodes = [];
  function stack(items) {
    const order = items.length<2 ? items : items.toSorted((a,b)=>(a.props.zIndex ?? 0)-(b.props.zIndex ?? 0));
    for (const item of order) {
      paintNodes.push(item);
      if (item.children) stack(item.children);
    }
  }
  stack(children);
  return {root,nodes,paintNodes};
}

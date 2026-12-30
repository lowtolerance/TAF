import { createSurface } from './composite.js';
import { blendWriter } from './blend.js';
import { surfaceSpan, preparedNarrow } from './surface.js';
// Views paint the current back buffer. Only the application owns flush and input.
import { DEFAULT, Screen } from '../term/screen.js';
import { charWidth, truncate } from '../term/width.js';
import { layout, measureLine, region } from './layout.js';
import { paintWidget, initWidget, widgetStyle } from './widgets.js';
import { bindForm } from './form.js';
import { inherit, createTheme, roleStyle } from './theme.js';

// Replace old double-width cells as a unit, including when a later sibling
// covers only the continuation. Never tear a pair crossing the caller's bounds.
function writer(screen, bounds, tracker, dx=0, dy=0) {
  const put = (x, y, glyph, fg, bg, at, width = 1, tint = false) => {
    const i = y * screen.cols + x;
    const left = x > 0 && screen.ch[i] === '';
    const right = x + width < screen.cols && screen.ch[i + width] === '';
    if ((left && x === bounds.left) || (right && x + width === bounds.right)) return false;
    const caret = tracker?.caret;
    if (caret && !tint && caret.y===y+dy && caret.x>=x+dx-Number(left) &&
        caret.x<x+dx+width+Number(right)) tracker.caret = undefined;
    if (left) screen.set(x - 1, y, ' ', screen.fg[i-1], screen.bg[i-1], screen.at[i-1]);
    if (right) screen.set(x + width, y, ' ', screen.fg[i+width], screen.bg[i+width], screen.at[i+width]);
    screen.set(x, y, glyph, fg, bg, at);
    if (width === 2) screen.set(x+1, y, '', fg, bg, at);
  };
  // Write blanks or printable ASCII only over complete spans. Fall back at
  // split wide glyphs and preserve custom writers, layers and caret occlusion.
  if (screen.set === Screen.prototype.set && !dx && !dy) {
    put.span = (left,right,y,fg,bg,at,value,from) => {
      const start=y*screen.cols+left, end=start+right-left;
      if ((value===undefined && right-left<8) || screen.ch[start]==='' || screen.ch[end]==='') return false;
      const caret=tracker?.caret;
      if (caret && caret.y===y && caret.x>=left && caret.x<right) tracker.caret=undefined;
      if (value!==undefined) {
        for (let i=start;i<end;i++) {
          screen.ch[i]=value[from++];
          screen.fg[i]=fg;
          screen.bg[i]=bg;
          screen.at[i]=at;
        }
        return true;
      }
      for (let i=start;i<end;i++) screen.ch[i]=' ';
      screen.fg.fill(fg,start,end);
      screen.bg.fill(bg,start,end);
      screen.at.fill(at,start,end);
      return true;
    };
  }
  return put;
}

// A layer's clip is also a boundary for repairing destination pairs. Keep
// absolute coordinates so descendants reuse the existing layout and motion.
function layerWriter(target,area,dx,dy,tracker) {
  const write = writer(target,{left:area.left-dx,right:area.right-dx},tracker,dx,dy);
  if (!dx && !dy) return write;
  return (x,y,g,f,b,a,w,tint)=>write(x-dx,y-dy,g,f,b,a,w,tint);
}

function line(put, area, y, {value,width:cells,runs,ascii}, {fg,bg,at}, align = 'start', offset = 0) {
  if (area.left >= area.right || y < area.top || y >= area.bottom) return;
  let x = area.x;
  if (align === 'center') x += Math.floor((area.w - cells) / 2);
  else if (align === 'end') x += area.w - cells;
  else if (align !== 'start') throw new TypeError('Invalid text alignment');
  x -= offset;
  if (ascii) {
    const left=Math.max(x,area.left), right=Math.min(x+cells,area.right);
    if (left>=right || put.span?.(left,right,y,fg,bg,at,value,left-x)) return;
    for (let col=left; col<right; col++) put(col,y,value[col-x],fg,bg,at);
    return;
  }
  if (runs) {
    for (const {display,cells} of runs) {
      if (x>=area.right) break;
      if (x>=area.left && x+cells<=area.right) put(x,y,display,fg,bg,at,cells);
      else if (x+cells>area.left) put(Math.max(x,area.left),y,' ',fg,bg,at);
      x += cells;
    }
    return;
  }
  for (const glyph of value) {
    if (x >= area.right) break;
    const width = charWidth(glyph);
    if (!width) continue;
    if (x >= area.left && x + width <= area.right) put(x, y, glyph, fg, bg, at, width);
    else if (x + width > area.left) put(Math.max(x, area.left), y, ' ', fg, bg, at);
    x += width;
  }
}

// Keep a single clock per view. No timers or input readers live in the painter.
function overflowLine(put, area, y, measured, style, align, mode, marquee, key) {
  const {value,width} = measured;
  // Ancestor clipping is not a text field: keep its logical origin intact.
  if (width <= area.w || area.w <= 0 || area.left !== area.x ||
      area.right !== area.x + area.w || mode === 'clip') {
    line(put, area, y, measured, style, align);
    return;
  }
  if (mode === 'ellipsis') {
    line(put, area, y, measureLine(truncate(value, area.w)), style, align);
    return;
  }
  if (mode !== 'scroll') throw new TypeError('Invalid text overflow mode');
  const offset = marquee?.(JSON.stringify(key), value, area.w, width) ?? 0;
  // The window may begin or end in a wide glyph. Blank both edges first,
  // then use the same bounded writer as normal text.
  for (let x = area.left; x < area.right; x++)
    put(x, y, ' ', style.fg, style.bg, style.at);
  line(put, area, y, measured, style, 'start', offset);
}

function text(put, area, lines, style, align, mode, marquee, id) {
  const bottom = Math.min(area.bottom, area.y + lines.length);
  for (let y = area.top; y < bottom; y++)
    overflowLine(put, area, y, lines[y - area.y], style, align, mode, marquee,
      [id, y-area.y]);
}

// Sample the eight border glyphs from Screen.box. Drawing just the visible
// portion keeps a very large clipped box as cheap as a screen-sized one.
const borders = new Map();
function border(kind) {
  if (!borders.has(kind)) {
    if (!['single','double','round','heavy','block'].includes(kind)) throw new TypeError('Invalid box kind');
    const sample = new Screen(3, 3);
    sample.box(0, 0, 3, 3, {}, {kind});
    borders.set(kind, sample.ch);
  }
  return borders.get(kind);
}

function box(put, area, props, style, kind, theme) {
  const glyphs = border(kind);
  const {x,y,w,h,left,right,top,bottom} = area;
  const {fg,bg,at} = style;
  for (let row = top; row < bottom; row++) {
    const v = row === y+h-1 ? 2 : row === y ? 0 : 1;
    const first=Math.max(left,x+1), end=Math.min(right,x+w-1);
    if (v===1 && props.fillInside!==false && put.span?.(first,end,row,DEFAULT,bg,0)) {
      if (left===x) put(left,row,glyphs[3],fg,bg,at);
      if (right===x+w) put(right-1,row,glyphs[5],fg,bg,at);
      continue;
    }
    for (let col = left; col < right; col++) {
      const u = col === x+w-1 ? 2 : col === x ? 0 : 1;
      if (v !== 1 || u !== 1) put(col, row, glyphs[v*3+u], fg, bg, at);
      else if (props.fillInside !== false) put(col, row, ' ', DEFAULT, bg, 0);
    }
  }
  if (props.title && w > 3) {
    if (typeof props.title !== 'string') throw new TypeError('Expected a string title');
    const title = region(area, {x:2, w:w-3, h:1});
    line(put, title, y, measureLine(' ' + props.title + ' '), inherit(inherit(style, theme.title ?? {}), props.titleStyle ?? {}));
  }
}

function surface(screen, put, area, props, dx=0, dy=0, fastPath=true) {
  const {frame,transparentSpaces} = props;
  const {cols, rows, ch, fg, bg, at} = frame;
  if (ch === screen.ch || fg === screen.fg || bg === screen.bg || at === screen.at)
    throw new TypeError('Use a separate surface or a snapshot of the destination');
  const right = Math.min(area.right, area.x + cols);
  const bottom = Math.min(area.bottom, area.y + rows);
  if (right<=area.left || bottom<=area.top) return;
  const composite = frame.coverage!==undefined || props.mask || props.palette ||
    (props.opacity!==undefined && props.opacity!==1) || (props.blend && props.blend!=='normal');
  const write = composite ? blendWriter(screen,put,area,props,dx,dy)
    : transparentSpaces === true ? (x,y,g,f,b,a,w) => { if (g !== ' ') put(x,y,g,f,b,a,w); } : put;
  const fast = fastPath && write === put && screen.set === Screen.prototype.set && preparedNarrow(frame);
  for (let y = area.top; y < bottom; y++) {
    const offset = y*screen.cols;
    // Preserve the normal wide-cell repair path at either clipped edge.
    if (fast && screen.ch[offset+area.left] !== '' && screen.ch[offset+right] !== '') {
      let src = (y-area.y)*cols+area.left-area.x;
      for (let i=offset+area.left; i<offset+right; i++,src++) {
        screen.ch[i] = ch[src];
        screen.fg[i] = fg[src];
        screen.bg[i] = bg[src];
        screen.at[i] = at[src];
      }
    } else surfaceSpan(frame,y-area.y,area.left-area.x,right-area.left,area.left,y,write);
  }
}

// Retained cell art uses the same Surface compositor without building a
// layout node for every visible tile. A band always spans complete rows.
export function surfacePainter(screen) {
  const put = writer(screen, {left:0,right:screen.cols});
  return (props,x,y,top,bottom) => {
    surface(screen,put,{x,y,left:Math.max(0,x),right:screen.cols,top:Math.max(top,y),bottom},props);
  };
}

// Both APIs use the same bounded writer, including widget backgrounds and
// selection highlights. Paint never flushes or advances the front buffer.
export function paint(screen, {root,nodes,paintNodes=nodes}, focused, theme = {}, marquee) {
  const tracker = focused && (focused.type==='input' || focused.type==='editor') ? {} : undefined;
  let put = writer(screen, root, tracker);
  const defaults = {fg:DEFAULT, bg:DEFAULT, at:0};
  let group, dx=0, dy=0, work=0;
  for (let index=0; index<=paintNodes.length; index++) {
    // An isolated group's children paint into only its visible area. Resolve
    // inner groups first and apply each group's opacity exactly once.
    while (group && index===group.end) {
      const {parent,target,write,x,y,area,props,isolated,previousCaret} = group;
      const frame = screen;
      screen = target;
      put = write;
      group = parent;
      dx = x;
      dy = y;
      if (isolated) {
        const inner = tracker?.caret;
        if (tracker) tracker.caret = previousCaret;
        surface(screen,layerWriter(screen,area,dx,dy,tracker),area,{...props,frame},dx,dy,false);
        if (inner) tracker.caret = inner;
      }
    }
    if (index===paintNodes.length) break;
    const node = paintNodes[index];
    const {type, props, area, parent} = node;
    if (type === 'formError') {
      const errors = node.form.errors;
      node.message = props.name ? errors.get(props.name) : errors.values().next().value;
    }
    const inherited = parent?.theme ?? theme;
    node.theme = props.theme ? createTheme(props.theme, inherited) : inherited;
    let style = parent?.style ?? defaults;
    if ((!parent || props.theme) && node.theme.base) style = inherit(style, node.theme.base);
    node.style = inherit(inherit(style, roleStyle(node)), props);
    if (node.widget || node === focused)
      node.style = inherit(node.style, widgetStyle(node, node === focused));
    if (node.type !== 'formError' && node.form?.errors.has(props.name))
      node.style = inherit(node.style, props.errorStyle ?? node.theme.error ?? {fg:9});
    style = node.style;
    if (type==='layer' && node.visible && node.descendants) {
      const {left,top,right,bottom} = area;
      const cols = right-left, rows = bottom-top;
      const isolated = !!props.palette || (props.opacity!==undefined && props.opacity!==1) ||
        (props.blend!==undefined && props.blend!=='normal');
      group = {parent:group,end:index+node.descendants+1,target:screen,write:put,x:dx,y:dy,
        isolated,props,area:{...area,x:left,y:top,w:cols,h:rows}};
      if (isolated) {
        work += cols*rows;
        if (work>262144) throw RangeError('Isolated layers exceed 262144 visible cells per paint');
        if (tracker) {
          group.previousCaret = tracker.caret;
          tracker.caret = undefined;
        }
        screen = createSurface(cols,rows);
        dx = left;
        dy = top;
      }
      put = layerWriter(screen,area,dx,dy,tracker);
    } else if (type === 'surface') {
      surface(screen, put, area, props, dx, dy, !tracker?.caret);
      if (props.onPointer || props.onDrag) {
        // A frame can resize in place. Retain the dimensions actually painted,
        // which may be smaller than the surface's allocated layout slot.
        node.pointerCols = props.frame.cols;
        node.pointerRows = props.frame.rows;
      }
    } else if (!node.visible) {
      continue;
    } else if (type === 'text') {
      text(put, area, node.lines, style, props.align, props.overflow ?? (marquee ? 'scroll' : 'clip'), marquee, node.id);
    } else if (type === 'box') {
      box(put, area, props, style, props.kind ?? screen.boxKindOf?.() ?? 'round', node.theme);
    } else if (node.widget) {
      const write = (value, {x=0, y=0, w=area.w, align, style:patch, fill=' ', overflow='clip', scrollKey,
        runs, from=0, to=runs?.length} = {}) => {
        const span = region(area, {x, y, w, h:1});
        if (span.top >= span.bottom || span.left >= span.right) return;
        const ink = inherit(style, patch ?? {});
        if (fill!==' ' || !put.span?.(span.left,span.right,span.y,ink.fg,ink.bg,ink.at)) {
          for (let col = span.left; col < span.right; col++)
            put(col, span.y, fill, ink.fg, ink.bg, ink.at);
        }
        // A measured run is atomic, including a joined emoji or a fallback.
        // The blank fill above covers any clipped half at either edge.
        if (runs) {
          let col = span.x;
          for (let i=from; i<to && col<span.right; i++) {
            const {cells,display} = runs[i];
            if (col>=span.left && col+cells<=span.right)
              put(col,span.y,display,ink.fg,ink.bg,ink.at,cells);
            col += cells;
          }
          return;
        }
        overflowLine(put, span, span.y, measureLine(value), ink, align,
          overflow === 'auto' ? (marquee ? 'scroll' : 'clip') : overflow, marquee,
          [node.id, x, y, scrollKey]);
      };
      const caret = paintWidget(node, node === focused, write);
      if (caret && tracker) tracker.caret = caret;
    }
  }
  return tracker?.caret;
}

/** Paint a stateless frame without taking ownership of input or the cursor. */
export function draw(screen, tree, bounds = {}) {
  const frame = layout(screen, tree, bounds);
  for (const node of frame.nodes) {
    if (node.widget) initWidget(node);
    bindForm(node);
  }
  paint(screen, frame);
}

/** Retain disjoint stateless regions on a dedicated screen. */
export function createRegions(layoutRegions) {
  let grid, regions, dirty = new Set();
  function invalidate(id) {
    if (id === undefined) { grid = undefined; return; }
    if (grid && !regions.has(id)) throw new RangeError('Unknown region');
    if (grid) dirty.add(id);
  }
  function render(screen) {
    if (grid !== screen.ch) {
      const next = new Map();
      for (const [id, spec] of Object.entries(layoutRegions(screen.cols, screen.rows))) {
        const {x,y,w,h,build} = spec;
        if (![x,y,w,h].every(Number.isSafeInteger) || x<0 || y<0 || w<1 || h<1 ||
            x+w>screen.cols || y+h>screen.rows || typeof build !== 'function')
          throw new RangeError('Invalid region: '+id);
        for (const r of next.values()) {
          if (x<r.x+r.w && r.x<x+w && y<r.y+r.h && r.y<y+h)
            throw new RangeError('Overlapping region: '+id);
        }
        next.set(id,{x,y,w,h,build});
      }
      screen.clear();
      grid = screen.ch;
      regions = next;
      dirty = new Set(next.keys());
    }
    const pending = dirty;
    dirty = new Set();
    try {
      for (const id of pending) {
        const r = regions.get(id);
        const tree = r.build();
        screen.fill(r.x,r.y,r.w,r.h,' ');
        draw(screen,tree,r);
      }
    } catch (error) {
      grid = undefined;
      throw error;
    }
    return pending.size;
  }
  return {invalidate,render};
}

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
function writer(screen, bounds) {
  return (x, y, glyph, fg, bg, at, width = 1) => {
    const i = y * screen.cols + x;
    const left = x > 0 && screen.ch[i] === '';
    const right = x + width < screen.cols && screen.ch[i + width] === '';
    if ((left && x === bounds.left) || (right && x + width === bounds.right)) return;
    if (left) screen.set(x - 1, y, ' ', screen.fg[i-1], screen.bg[i-1], screen.at[i-1]);
    if (right) screen.set(x + width, y, ' ', screen.fg[i+width], screen.bg[i+width], screen.at[i+width]);
    screen.set(x, y, glyph, fg, bg, at);
    if (width === 2) screen.set(x+1, y, '', fg, bg, at);
  };
}

function line(put, area, y, {value,width:cells,runs}, {fg,bg,at}, align = 'start', offset = 0) {
  if (area.left >= area.right || y < area.top || y >= area.bottom) return;
  let x = area.x;
  if (align === 'center') x += Math.floor((area.w - cells) / 2);
  else if (align === 'end') x += area.w - cells;
  else if (align !== 'start') throw new TypeError('Invalid text alignment');
  x -= offset;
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

function surface(screen, put, area, {frame,transparentSpaces}) {
  const {cols, rows, ch, fg, bg, at} = frame;
  if (ch === screen.ch || fg === screen.fg || bg === screen.bg || at === screen.at)
    throw new TypeError('Use a separate surface or a snapshot of the destination');
  const right = Math.min(area.right, area.x + cols);
  const bottom = Math.min(area.bottom, area.y + rows);
  const write = transparentSpaces === true
    ? (x,y,g,f,b,a,w) => { if (g !== ' ') put(x,y,g,f,b,a,w); } : put;
  const fast = write === put && screen.set === Screen.prototype.set && preparedNarrow(frame);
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

// Both APIs use the same bounded writer, including widget backgrounds and
// selection highlights. Paint never flushes or advances the front buffer.
export function paint(screen, {root,nodes}, focused, theme = {}, marquee) {
  const put = writer(screen, root);
  const defaults = {fg:DEFAULT, bg:DEFAULT, at:0};
  let cursor;
  for (const node of nodes) {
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
    if (type === 'surface') {
      surface(screen, put, area, props);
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
        for (let col = span.left; col < span.right; col++)
          put(col, span.y, fill, ink.fg, ink.bg, ink.at);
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
      if (caret) cursor = caret;
    }
  }
  return cursor;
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

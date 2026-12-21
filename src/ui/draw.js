// Views paint the current back buffer. Only the application owns flush and input.
import { DEFAULT, Screen } from '../term/screen.js';
import { charWidth, strWidth } from '../term/width.js';
import { normalize } from './node.js';

// Retain the logical origin even when part of a view is clipped. A child of a
// partially visible box must not move, re-center or grow to fit the visible part.
function region(parent, { x = 0, y = 0, w = Math.max(0, parent.w - x), h = Math.max(0, parent.h - y) }) {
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

function validColor(c) {
  return Number.isInteger(c) && ((c >= DEFAULT && c <= 255) || (c >= 0x1000000 && c <= 0x1ffffff));
}

function checkStyle(fg, bg, at) {
  if (!validColor(fg) || !validColor(bg) || !Number.isInteger(at) || at < 0 || at > 255)
    throw new RangeError('Invalid cell style');
}

function inherit(parent, {fg = parent.fg, bg = parent.bg, at = parent.at}) {
  checkStyle(fg, bg, at);
  return {fg, bg, at};
}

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

function line(put, area, y, value, {fg,bg,at}, align = 'start') {
  if (area.left >= area.right || y < area.top || y >= area.bottom) return;
  value = value.replace(/[\x00-\x1f\x7f-\x9f\ud800-\udfff]/gu, '?');
  let x = area.x;
  if (align === 'center') x += Math.floor((area.w - strWidth(value)) / 2);
  else if (align === 'end') x += area.w - strWidth(value);
  else if (align !== 'start') throw new TypeError('Invalid text alignment');
  for (const glyph of value) {
    if (x >= area.right) break;
    const width = charWidth(glyph);
    if (!width) continue;
    if (x >= area.left && x + width <= area.right) put(x, y, glyph, fg, bg, at, width);
    else if (x + width > area.left) put(Math.max(x, area.left), y, ' ', fg, bg, at);
    x += width;
  }
}

function text(put, area, value, style, align) {
  const lines = value.split(/\r?\n/);
  const bottom = Math.min(area.bottom, area.y + lines.length);
  for (let y = area.top; y < bottom; y++) line(put, area, y, lines[y - area.y], style, align);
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

function box(put, area, props, style, kind) {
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
    line(put, title, y, ' ' + props.title + ' ', inherit(style, props.titleStyle ?? {}));
  }
}

function surface(screen, put, area, {frame, children}) {
  if (children.length) throw new TypeError('A surface cannot have children');
  const {cols, rows, ch, fg, bg, at} = frame ?? {};
  if (![cols,rows].every(n => Number.isSafeInteger(n) && n > 0)
      || !Array.isArray(ch) || ![ch,fg,bg,at].every(a =>
        (Array.isArray(a) || ArrayBuffer.isView(a)) && a.length === cols * rows))
    throw new TypeError('Invalid surface frame dimensions or arrays');
  if (ch === screen.ch || fg === screen.fg || bg === screen.bg || at === screen.at)
    throw new TypeError('Use a separate surface or a snapshot of the destination');
  const right = Math.min(area.right, area.x + cols);
  const bottom = Math.min(area.bottom, area.y + rows);
  for (let y = area.top; y < bottom; y++) {
    for (let x = area.left; x < right; x++) {
      const i = (y-area.y) * cols + (x-area.x);
      const g = ch[i], f = fg[i], b = bg[i], a = at[i];
      if (typeof g !== 'string' || !/^[^\x00-\x1f\x7f-\x9f\ud800-\udfff]$/u.test(g) || charWidth(g) !== 1)
        throw new TypeError('Expected one printable single-cell surface glyph');
      checkStyle(f, b, a);
      put(x, y, g, f, b, a);
    }
  }
}

/** Paint in sibling order with cell offsets relative to the enclosing content area. */
export function draw(screen, tree, bounds = {}) {
  const {cols:w, rows:h} = screen;
  const root = region({x:0, y:0, w, h, left:0, top:0, right:w, bottom:h}, bounds);
  const put = writer(screen, root);

  function paint(nodes, parent, inherited) {
    for (let i = 0; i < nodes.length; i++) {
      if (typeof nodes[i] === 'string') {
        let value = nodes[i];
        while (typeof nodes[i+1] === 'string') value += nodes[++i];
        text(put, parent, value, inherited);
        continue;
      }
      const {type, props} = nodes[i];
      const area = region(parent, props);
      const style = inherit(inherited, props);
      if (type === 'surface') {
        surface(screen, put, area, props);
      } else if (type === 'text') {
        if (props.children.some(child => typeof child !== 'string'))
          throw new TypeError('A text node must contain only text');
        text(put, area, props.children.join(''), style, props.align);
      } else if (type === 'box') {
        if (area.left >= area.right || area.top >= area.bottom) continue;
        box(put, area, props, style, props.kind ?? screen.boxKindOf?.() ?? 'round');
        if (area.w > 2 && area.h > 2) {
          const inner = region(area, {x:1, y:1, w:area.w-2, h:area.h-2});
          paint(props.children, inner, style);
        }
      } else throw new TypeError('Unknown view type');
    }
  }
  paint(normalize(tree), root, {fg:DEFAULT, bg:DEFAULT, at:0});
}

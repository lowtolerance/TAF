// MCI codes: one interpreter for pipe codes, PCBoard @X codes and ANSI escapes.
//
// COLORS (allowed everywhere, including posts and chat)
//   |00-|15        foreground, DOS color order (01 blue, 04 red, 08-15 bright)
//   |16-|31        background (24-31 bright / iCE)
//   @Xbf           PCBoard: background nibble b, foreground nibble f (hex)
//   |#rrggbb       foreground, 24-bit          |%rrggbb   background, 24-bit
//   |{accent}      theme color                 |{bg:panel} theme background
//   |{b} |{i} |{u} |{r} |{blink}  attributes   |{/b} ... turn off     |{reset}
//   |$D##c         repeat character c ## times
//   |$X##c         repeat c up to column ##
//   ||             a literal |
//
// SYSTEM ONLY (menus, display files, config strings)
//   |UN handle  |UL level  |UC calls  |UP posts  |BN board name  |BT tagline  |SN sysop
//   |ND node  |NO online  |TU total users  |DA date  |DL long date  |TI time
//   |VI via (web/ssh/telnet)  |TE terminal  |CO cols  |RO rows
//   |MN new mail  |MU unread posts  |MR replies & mentions  |LC last caller  |LO your last call
//   |$L## |$R## |$C##  pad the NEXT info code left / right / centered to ## columns
//   |CL clear screen  |CR new line  |PA pause for a key
//   |[X## |[Y##  cursor to column / row (1-based)    |[A## |[B## |[C## |[D##  up/down/right/left

import { Painter, VGA } from './painter.js';
import { hex, DEFAULT, BOLD, DIM, ITALIC, UNDERLINE, BLINK, REVERSE } from './screen.js';
import { strWidth } from './width.js';

// 'dim' is a theme color, so the faint attribute is |{d} or |{faint}
const ATTRS = { b: BOLD, bold: BOLD, d: DIM, faint: DIM, i: ITALIC, italic: ITALIC, u: UNDERLINE, underline: UNDERLINE, r: REVERSE, reverse: REVERSE, blink: BLINK };
const INFO = new Set(['UN', 'UL', 'UC', 'UP', 'BN', 'BT', 'SN', 'ND', 'NO', 'TU', 'DA', 'DL', 'TI', 'VI', 'TE', 'CO', 'RO', 'MN', 'MU', 'MR', 'LC', 'LO']);
const isHex = (s) => /^[0-9a-fA-F]+$/.test(s);
// Pipe and @X codes number colors in DOS attribute order (1 = blue, 4 = red);
// the palette is in ANSI order (1 = red, 4 = blue).
// Menu template placeholders:
//   |!NNww    lightbar slot for item NN (01 = first item), ww columns wide: the item's label goes here
//   |&Kww     the same, picking the item by its hotkey K
//   |^NNww    highlight-only: the label is already in the art; the lightbar recolors the ww columns just
//             before this code (put it in empty space right after the text it lights up)
//   |*XXww    a live region: CK clock, DA date, LB/DS/BD label, description, badge of the selected item,
//             PR prompt, TS status message, HK key hints, NM menu title
//   |*OLwwhh  who's online, ww wide and hh rows tall
const SLOT = /^\|(?:![0-9]{4}|&[^\s|][0-9]{2}|\^[0-9]{4}|\*OL[0-9]{4}|\*[A-Z]{2}[0-9]{2})/;
function parseSlot(code) {
  const t = code[1];
  if (t === '!') return { type: 'item', n: Number(code.slice(2, 4)), w: Number(code.slice(4, 6)), code };
  if (t === '&') return { type: 'item', key: code[2], w: Number(code.slice(3, 5)), code };
  if (t === '^') return { type: 'region', n: Number(code.slice(2, 4)), w: Number(code.slice(4, 6)), code };
  if (code.startsWith('|*OL')) return { type: 'live', id: 'OL', w: Number(code.slice(4, 6)), h: Number(code.slice(6, 8)), code };
  return { type: 'live', id: code.slice(2, 4), w: Number(code.slice(4, 6)), h: 1, code };
}

export const DOS_TO_ANSI = [0, 4, 2, 6, 1, 5, 3, 7, 8, 12, 10, 14, 9, 13, 11, 15];

function pad(value, p) {
  if (!p) return value;
  const w = strWidth(value);
  if (w >= p.n) return value;
  const space = p.n - w;
  if (p.type === 'L') return value + ' '.repeat(space);
  if (p.type === 'R') return ' '.repeat(space) + value;
  const l = Math.floor(space / 2);
  return ' '.repeat(l) + value + ' '.repeat(space - l);
}

function sgr(p, params) {
  if (!params.length) params = [0];
  for (let i = 0; i < params.length; i++) {
    const n = params[i];
    if (n === 0) p.reset(), (p.at = p.classic ? 0 : p.base.at);
    else if (n === 1) p.at |= BOLD;
    else if (n === 2) p.at |= DIM;
    else if (n === 3) p.at |= ITALIC;
    else if (n === 4) p.at |= UNDERLINE;
    else if (n === 5 || n === 6) p.at |= BLINK;
    else if (n === 7) p.at |= REVERSE;
    else if (n === 22) p.at &= ~(BOLD | DIM);
    else if (n === 23) p.at &= ~ITALIC;
    else if (n === 24) p.at &= ~UNDERLINE;
    else if (n === 25) p.at &= ~BLINK;
    else if (n === 27) p.at &= ~REVERSE;
    else if (n >= 30 && n <= 37) p.fgIdx = n - 30;
    else if (n >= 90 && n <= 97) p.fgIdx = n - 90 + 8;
    else if (n === 39) { p.fgIdx = p.classic ? 7 : null; p.fg = p.base.fg; }
    else if (n >= 40 && n <= 47) p.bgIdx = n - 40;
    else if (n >= 100 && n <= 107) p.bgIdx = n - 100 + 8;
    else if (n === 49) { p.bgIdx = p.classic ? 0 : null; p.bg = p.base.bg; }
    else if (n === 38 || n === 48) {
      let c = null;
      if (params[i + 1] === 5) { const idx = params[i + 2] ?? 0; c = idx < 16 ? VGA[idx] : null; i += 2; if (c === null) continue; }
      else if (params[i + 1] === 2) { c = hex([params[i + 2], params[i + 3], params[i + 4]].map((v) => (v & 255).toString(16).padStart(2, '0')).join('')); i += 4; }
      if (c === null) continue;
      if (n === 38) { p.fgIdx = null; p.fg = c; } else { p.bgIdx = null; p.bg = c; }
    }
  }
}

/**
 * Interpret text into a painter starting at index i. Stops after |PA (returns the next index)
 * or at the end (returns -1).
 * opts: { mode: 'full' | 'colors' | 'none', ansi: bool, theme, values }
 */
export function paintFrom(p, text, i, opts = {}) {
  const { mode = 'full', ansi = false, theme = {}, values = {} } = opts;
  const full = mode === 'full';
  const pipes = mode !== 'none';
  let pending = null; // padding for the next info code
  const n = text.length;

  while (i < n) {
    const c = text[i];

    if (ansi && c === '\x1a') return -1; // DOS EOF: SAUCE follows
    if (ansi && c === '\x1b' && text[i + 1] === '[') {
      let j = i + 2;
      while (j < n && !/[@-~]/.test(text[j])) j++;
      const body = text.slice(i + 2, j), fin = text[j];
      const nums = body.replace(/^[?=>]/, '').split(';').map((s) => (s === '' ? undefined : Number(s)));
      const a = (k, d) => (Number.isFinite(nums[k]) ? nums[k] : d);
      switch (fin) {
        case 'm': sgr(p, nums.filter((v) => v !== undefined).length ? nums.map((v) => v ?? 0) : []); break;
        case 'H': case 'f': p.moveTo(a(1, 1) - 1, a(0, 1) - 1); break;
        case 'A': p.moveBy(0, -a(0, 1)); break;
        case 'B': p.moveBy(0, a(0, 1)); break;
        case 'C': p.moveBy(a(0, 1), 0); break;
        case 'D': p.moveBy(-a(0, 1), 0); break;
        case 'J': if (a(0, 0) === 2) p.clearScreen(); break;
        case 'K': p.clearEol(); break;
        case 's': p.saved = { x: p.x, y: p.y }; break;
        case 'u': p.moveTo(p.saved.x, p.saved.y); break;
      }
      i = j + 1;
      continue;
    }
    if (c === '\r') { p.x = 0; i++; if (!ansi && text[i] === '\n') { p.y++; i++; } continue; }
    if (c === '\n') { p.newline(); i++; continue; }
    if (c === '\t') { p.x = Math.min(p.width - 1, (Math.floor(p.x / 8) + 1) * 8); i++; continue; }
    if (ansi && c === '\x1b') { i++; continue; }

    // PCBoard @X codes
    if (pipes && c === '@' && text[i + 1] === 'X' && isHex(text.slice(i + 2, i + 4)) && text.length >= i + 4) {
      const v = parseInt(text.slice(i + 2, i + 4), 16);
      p.bgIdx = DOS_TO_ANSI[v >> 4]; p.fgIdx = DOS_TO_ANSI[v & 15];
      i += 4;
      continue;
    }

    if (pipes && c === '|') {
      const two = text.slice(i + 1, i + 3);
      if (text[i + 1] === '|') { p.put('|'); i += 2; continue; }
      if (/^\d\d$/.test(two)) {
        const v = Number(two);
        if (v < 16) { p.fgIdx = DOS_TO_ANSI[v]; p.at &= ~BOLD; i += 3; continue; }
        if (v < 32) { p.bgIdx = DOS_TO_ANSI[v - 16]; i += 3; continue; }
      }
      if ((text[i + 1] === '#' || text[i + 1] === '%') && isHex(text.slice(i + 2, i + 8)) && text.slice(i + 2, i + 8).length === 6) {
        const col = hex(text.slice(i + 2, i + 8));
        if (text[i + 1] === '#') { p.fgIdx = null; p.fg = col; } else { p.bgIdx = null; p.bg = col; }
        i += 8;
        continue;
      }
      if (text[i + 1] === '{') {
        const end = text.indexOf('}', i + 2);
        if (end > 0 && end - i < 24) {
          const name = text.slice(i + 2, end).trim().toLowerCase();
          const off = name.startsWith('/');
          const key = name.replace(/^\//, '');
          if (key === 'reset') { p.reset(); p.at = p.base.at; }
          else if (ATTRS[key] !== undefined) p.at = off ? p.at & ~ATTRS[key] : p.at | ATTRS[key];
          else if (key.startsWith('bg:') && theme[key.slice(3)] !== undefined) { p.bgIdx = null; p.bg = theme[key.slice(3)]; }
          else if (theme[key] !== undefined) { p.fgIdx = null; p.fg = theme[key]; }
          i = end + 1;
          continue;
        }
      }
      if (text[i + 1] === '$' && /^[DX]\d\d$/.test(text.slice(i + 2, i + 5)) && i + 5 < n) {
        const count = Number(text.slice(i + 3, i + 5));
        const chr = String.fromCodePoint(text.codePointAt(i + 5));
        const times = text[i + 2] === 'D' ? count : Math.max(0, count - 1 - p.x);
        for (let k = 0; k < times; k++) p.put(chr);
        i += 5 + chr.length;
        continue;
      }
      if (full && text[i + 1] === '$' && /^[LRC]\d\d$/.test(text.slice(i + 2, i + 5))) {
        pending = { type: text[i + 2], n: Number(text.slice(i + 3, i + 5)) };
        i += 5;
        continue;
      }
      if (full && text[i + 1] === '[' && /^[XYABCD]\d\d$/.test(text.slice(i + 2, i + 5))) {
        const v = Number(text.slice(i + 3, i + 5));
        const op = text[i + 2];
        if (op === 'X') p.moveTo(v - 1, p.y);
        else if (op === 'Y') p.moveTo(p.x, v - 1);
        else if (op === 'A') p.moveBy(0, -v);
        else if (op === 'B') p.moveBy(0, v);
        else if (op === 'C') p.moveBy(v, 0);
        else p.moveBy(-v, 0);
        i += 5;
        continue;
      }
      if (full && /^[A-Z]{2}$/.test(two)) {
        if (two === 'CL') { p.clearScreen(); i += 3; continue; }
        if (two === 'CR') { p.newline(); i += 3; continue; }
        if (two === 'PA') return i + 3;
        if (INFO.has(two)) {
          const v = values[two];
          p.write(pad(String(typeof v === 'function' ? v() : v ?? ''), pending));
          pending = null;
          i += 3;
          continue;
        }
      }
      // menu template placeholders (only when a template is being read; elsewhere they print as-is)
      if (opts.slot) {
        const m = text.slice(i).match(SLOT);
        if (m) {
          const code = m[0];
          opts.slot(parseSlot(code), p.x, p.y, p.colors());
          for (let k = 0; k < code.length; k++) p.put(' '); // the code keeps its width, so the art after it stays put
          i += code.length;
          continue;
        }
      }
      // not a code we know: print it as-is
      p.put('|');
      i++;
      continue;
    }

    const cp = text.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    p.put(ch);
    i += ch.length;
  }
  return -1;
}

/** Paint a whole string (ignores |PA). */
export function paint(p, text, opts) {
  let i = 0;
  while ((i = paintFrom(p, text, i, opts)) >= 0);
}

/**
 * Draw MCI text on one row of the screen without wrapping. Returns the x after the text.
 * opts: {mode, theme, values, base: {fg, bg, at}, width}
 */
export function drawMci(screen, x, y, text, opts = {}) {
  const p = new Painter(screen, { x0: x, y0: y, width: opts.width ?? screen.cols - x, height: 1, wrap: false, base: opts.base });
  paint(p, String(text), { mode: 'full', ...opts });
  return x + p.x;
}

/** Text with codes removed, as it would appear. */
export function stripMci(text, opts = {}) {
  let out = '';
  const target = { cols: 100000, rows: 1, set: (x, y, ch) => { if (ch) out += ch; } };
  const p = new Painter(target, { width: 100000, height: Infinity, wrap: false });
  p.newline = () => { out += '\n'; p.x = 0; p.y++; };
  paint(p, String(text), { mode: 'full', ...opts });
  return out;
}

export const mciWidth = (text, opts) => strWidth(stripMci(text, opts));

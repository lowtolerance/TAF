// Cell-grid screen with a diffing renderer.
// Apps draw into the back buffer; render() emits only what changed since the
// last frame, using the cheapest escapes the client's capability profile allows.

import { setCell, glyphWidth } from './cell.js';
import { measure } from './measure.js';
import { sgr, sameColor, colorSgr, PALETTE16 } from './caps.js';
import { indexedRGB } from './palette.js';
import { charWidth, strWidth } from './width.js';

export const DEFAULT = -1;
export const BOLD = 1, DIM = 2, ITALIC = 4, UNDERLINE = 8, BLINK = 16, REVERSE = 32;

export const rgb = (r, g, b) => 0x1000000 | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
export const hex = (s) => {
  const n = parseInt(s.replace('#', ''), 16);
  return rgb(n >> 16, (n >> 8) & 255, n & 255);
};
export const isRGB = (c) => c >= 0x1000000;
export const lerpColor = (a, b, t) => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return rgb(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
};

// A terminal font, not ANSI, owns the exact outlines. Prefer an explicit
// cell background for solid color and equivalent lower/right or smaller
// foreground masks for partial tiles. Never change the application's grid.
// The classic path deliberately keeps its original CP437 glyph bytes.
const complements = new Map(Object.entries({
  '▀':'▄','▌':'▐','▛':'▗','▜':'▖','▙':'▝','▟':'▘','▞':'▚',
}));
const quadrants = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█';
function coverage(code, glyph) {
  const mask=quadrants.indexOf(glyph);
  if (mask>0) return ((mask&1)+((mask>>1)&1)+((mask>>2)&1)+((mask>>3)&1))/4;
  if (code>=0x2581 && code<=0x2588) return (code-0x2580)/8;
  if (code>=0x2589 && code<=0x258f) return (0x2590-code)/8;
  if (code>=0x2591 && code<=0x2593) return (code-0x2590)/4;
  if (code===0x2594 || code===0x2595) return 1/8;
  // Unicode sextants omit the left/right/full masks, which already exist.
  if (code>=0x1fb00 && code<=0x1fb3b) {
    let bits=code-0x1fb00+1;
    if (bits>=21) bits++;
    if (bits>=42) bits++;
    let n=0; for (;bits;bits>>=1) n+=bits&1;
    return n/6;
  }
  return 0;
}
function blendTile(fg,bg,part) {
  fg=indexedRGB(fg,PALETTE16); bg=indexedRGB(bg,PALETTE16);
  const mix=shift=>Math.round(((fg>>shift)&255)*part+((bg>>shift)&255)*(1-part));
  return rgb(mix(16),mix(8),mix(0));
}
// Only the explicitly selected solid fallback changes line-art glyphs or
// averages subcell colors. Normal rendering never turns a box into ASCII.
function asciiLine(code) {
  if (code===0x2571) return '/';
  if (code===0x2572) return '\\';
  if (code===0x2573) return 'X';
  if ([0x2500,0x2501,0x2504,0x2505,0x2508,0x2509,0x254c,0x254d,0x2550,
       0x2574,0x2576,0x2578,0x257a,0x257c,0x257e].includes(code)) return '-';
  if ([0x2502,0x2503,0x2506,0x2507,0x250a,0x250b,0x254e,0x254f,0x2551,
       0x2575,0x2577,0x2579,0x257b,0x257d,0x257f].includes(code)) return '|';
  return '+';
}

// Compare a second encoding for spans of independent, single-width graphics.
// Each candidate writes exactly the same glyphs. Only ASCII escape overhead
// changes, so string lengths give an exact byte comparison in both encodings.
const colorRange = 0x2000000; // 24 bits plus the RGB flag
function groupedTiles(screen, dirty, caps, budget) {
  const {cols, pfg, pbg, pch} = screen;
  const groups = new Map();
  for (const i of dirty) {
    const key = pbg[i] * colorRange + pfg[i];
    let indices = groups.get(key);
    if (!indices) groups.set(key, indices = []);
    indices.push(i);
  }
  // High-entropy frames with thousands of distinct color pairs are better
  // left in scan order. Bound the secondary planner on very large grids.
  if (groups.size > 1024 || groups.size < 2) return null;
  const buckets = new Map(), starts = new Map();
  for (const group of groups.values()) {
    const i = group[0];
    starts.set(i, group);
    for (const c of [pfg[i], pbg[i] + colorRange]) {
      let list = buckets.get(c);
      if (!list) buckets.set(c, list = []);
      list.push(group);
    }
  }
  // Start with infrequent inks. Chain colors that can reuse one of the
  // current pair and prefer nearby runs. Limit work on popular backgrounds.
  const degree = i => buckets.get(pfg[i]).length + buckets.get(pbg[i] + colorRange).length;
  const seeds = [...groups.values()].sort((a,b) => degree(a[0]) - degree(b[0]));
  function next(group) {
    const i = group[0], last = group.at(-1), x = last % cols;
    let score = -Infinity, choice;
    for (const c of [pfg[i], pbg[i] + colorRange]) {
      const list = buckets.get(c);
      for (let k = list.length-1, scanned = 0; k >= 0 && scanned < 16; k--) {
        const other = list[k];
        if (other.used) {
          list[k] = list[list.length-1];
          list.pop();
          continue;
        }
        scanned++;
        const j = other[0], xx = j % cols, distance = Math.abs(j - last - 1);
        let saving = 0;
        if (j === last+1 && xx > 0) saving = 7;
        else if (xx === x+1 || j-xx === last-x) saving = distance === 1 || distance === cols ? 4 : 3;
        const rank = 2 * saving - degree(j);
        if (rank > score) { choice = other; score = rank; }
      }
    }
    if (!choice && x+1 < cols) {
      const adjacent = starts.get(last+1);
      if (adjacent && !adjacent.used) return adjacent;
    }
    return choice;
  }
  let out = '', cx = -1, cy = -1, fg = -1, bg = -1;
  for (let group of seeds) {
    while (group && !group.used) {
      group.used = true;
      const f = pfg[group[0]], b = pbg[group[0]];
      // A classic terminal uses intensity for bright foregrounds. Reset
      // when leaving that range rather than assuming SGR 22 support.
      if (fg < 0 || (caps.boldBright && fg >= 8 && f < 8)) out += sgr(f,b,0,caps);
      else {
        const parts = [];
        if (f !== fg) parts.push(caps.boldBright && fg >= 8 && f >= 8 ? String(30 + f - 8) : colorSgr(f,false,caps));
        if (b !== bg) parts.push(colorSgr(b,true,caps));
        out += '\x1b[' + parts.join(';') + 'm';
      }
      fg = f; bg = b;
      for (const i of group) {
        const x = i % cols, y = (i-x) / cols;
        if (cx !== x || cy !== y) {
          if (cx >= 0 && cy === y) out += move(x-cx, 'C', 'D');
          else if (cx === x) out += move(y-cy, 'B', 'A');
          else out += '\x1b[' + (y+1) + ';' + (x+1) + 'H';
        }
        out += pch[i];
        cx = x+1 < cols ? x+1 : -1;
        cy = y;
      }
      if (out.length >= budget) return null;
      group = next(group);
    }
  }
  return out;
}

function move(delta, forward, backward) {
  const count = Math.abs(delta);
  return '\x1b[' + (count === 1 ? '' : count) + (delta > 0 ? forward : backward);
}

// A moving sprite often leaves short, unchanged runs between its old
// and new positions. Replaying 1–3 identical ASCII cells can cost less
// than a cursor hop. Never cross a style change or a wide glyph.
function bridge(screen, i, gap, fg, bg, at) {
  let text = '';
  for (let j = i-gap; j < i; j++) {
    const glyph = screen.pch[j];
    if (screen.pfg[j] !== fg || screen.pbg[j] !== bg || screen.pat[j] !== at ||
        glyph?.length !== 1 || glyph < ' ' || glyph > '~') return '';
    text += glyph;
  }
  return text;
}

export class Screen {
  constructor(cols = 80, rows = 25) {
    this.resize(cols, rows);
  }

  resize(cols, rows) {
    this.cols = Math.max(1, cols | 0);
    this.rows = Math.max(1, rows | 0);
    const n = this.cols * this.rows;
    // back buffer (what apps draw)
    this.ch = new Array(n).fill(' ');
    this.fg = new Int32Array(n).fill(DEFAULT);
    this.bg = new Int32Array(n).fill(DEFAULT);
    this.at = new Uint8Array(n);
    // front buffer (what the client currently shows)
    this.pch = new Array(n).fill(null);
    this.pfg = new Int32Array(n);
    this.pbg = new Int32Array(n);
    this.pat = new Uint8Array(n);
    this.needsClear = true;
    this.cursor = { x: 0, y: 0, visible: false };
  }

  /** Copy of the back buffer, to put a screen back after an interruption. */
  snapshot() {
    return { cols: this.cols, rows: this.rows, ch: [...this.ch], fg: this.fg.slice(), bg: this.bg.slice(), at: this.at.slice() };
  }
  restore(s) {
    if (s.cols !== this.cols || s.rows !== this.rows) return; // resized meanwhile: the app redraws anyway
    this.ch = [...s.ch]; this.fg.set(s.fg); this.bg.set(s.bg); this.at.set(s.at);
  }

  /** Force the next render to repaint everything (e.g. after a door returns). */
  invalidate() {
    this.needsClear = true;
  }

  clear(style = {}) {
    this.fill(0, 0, this.cols, this.rows, ' ', style);
  }

  set(x, y, ch, fg = DEFAULT, bg = DEFAULT, at = 0) {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    setCell(this, x, y, ch, fg, bg, at);
  }

  get(x, y) {
    const i = y * this.cols + x;
    return { ch: this.ch[i], fg: this.fg[i], bg: this.bg[i], at: this.at[i] };
  }

  /** Write a string. style: {fg, bg, at}. fg may be a function (col index) => color for gradients. Returns x after the text. */
  put(x, y, text, style = {}) {
    const { fg = DEFAULT, bg = DEFAULT, at = 0 } = style;
    let i = 0, col = x;
    for (const ch of String(text)) {
      const w = charWidth(ch);
      if (w === 0) continue; // combining marks, ZWJ, variation selectors
      const f = typeof fg === 'function' ? fg(i, col) : fg;
      const b = typeof bg === 'function' ? bg(i, col) : bg;
      if (w === 2 && col === -1) this.set(0, y, ' ', f, b, at);
      else this.set(col, y, ch, f, b, at);
      col += w;
      i++;
    }
    return col;
  }

  /** Centered text on row y. */
  center(y, text, style = {}, x0 = 0, w = this.cols) {
    return this.put(x0 + Math.floor((w - strWidth(text)) / 2), y, text, style);
  }

  fill(x, y, w, h, ch = ' ', style = {}) {
    const { fg = DEFAULT, bg = DEFAULT, at = 0 } = style;
    // Only a whole-screen blank erases every wide pair unconditionally.
    // Keep partial fills and custom cell writers on the normal path.
    if (ch === ' ' && x === 0 && y === 0 && w === this.cols && h === this.rows &&
        this.set === Screen.prototype.set) {
      // The glyph buffer is a dense JS array. A simple store loop avoids
      // generic Array.fill overhead here. Colors and attributes are typed.
      const glyphs = this.ch;
      for (let i = 0; i < glyphs.length; i++) glyphs[i] = ' ';
      this.fg.fill(fg);
      this.bg.fill(bg);
      this.at.fill(at);
      return;
    }
    const step = charWidth(ch) === 2 ? 2 : 1;
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx += step) {
        if (step === 2 && xx === -1 && xx+1 < x+w) this.set(0, yy, ' ', fg, bg, at);
        else this.set(xx, yy, xx+step > x+w ? ' ' : ch, fg, bg, at);
      }
  }

  /** Box with optional title. kind: 'single' | 'double' | 'round' | 'heavy'. */
  box(x, y, w, h, style = {}, { kind = this.boxKindOf?.() ?? 'round', title = '', titleStyle = style, fillInside = true } = {}) {
    const B = BORDERS[kind] || BORDERS.single;
    if (fillInside) this.fill(x + 1, y + 1, w - 2, h - 2, ' ', { bg: style.bg });
    this.set(x, y, B[0], style.fg, style.bg, style.at);
    this.set(x + w - 1, y, B[2], style.fg, style.bg, style.at);
    this.set(x, y + h - 1, B[5], style.fg, style.bg, style.at);
    this.set(x + w - 1, y + h - 1, B[7], style.fg, style.bg, style.at);
    for (let i = 1; i < w - 1; i++) {
      this.set(x + i, y, B[1], style.fg, style.bg, style.at);
      this.set(x + i, y + h - 1, B[6], style.fg, style.bg, style.at);
    }
    for (let j = 1; j < h - 1; j++) {
      this.set(x, y + j, B[3], style.fg, style.bg, style.at);
      this.set(x + w - 1, y + j, B[4], style.fg, style.bg, style.at);
    }
    if (title) this.put(x + 2, y, ` ${title} `, titleStyle);
  }

  showCursor(x, y) {
    this.cursor = { x, y, visible: true };
  }
  hideCursor() {
    this.cursor.visible = false;
  }

  /** Diff back buffer against front buffer and return the escape string. */
  render(caps) {
    let out = '\x1b[?25l';
    const { cols, rows } = this;
    const art = caps.encoding==='utf8' && !caps.boldBright ? caps.cellArt ?? 'balanced' : 'native';
    const profile = [caps.encoding,caps.color,!!caps.boldBright,!!caps.avoidLastCell,art].join('/');
    // A new projection must not compare against the previous wire colors.
    if (this.renderProfile!==profile) { this.renderProfile=profile; this.invalidate(); }
    const compactMotion = !this.needsClear && caps.cellArt !== 'native';
    if (this.needsClear) {
      out += '\x1b[0m\x1b[2J';
      this.pch.fill(' ');
      this.pfg.fill(DEFAULT);
      this.pbg.fill(DEFAULT);
      this.pat.fill(0);
      this.needsClear = false;
      this.sentCursor = null;
    }
    let cx = -1, cy = -1; // known cursor position (-1 = unknown)
    let sFg = null, sBg = null, sAt = null; // last emitted style (null = unknown)
    // Truecolor cells that moved by only a few levels since they were last sent stay as sent:
    // invisible at animation speed, and most of what a glow or twinkle would otherwise resend.
    const tol = caps.color === 'truecolor' ? (this.tolerance ?? 0) : 0;
    const utf8 = caps.encoding === 'utf8';
    const boldBright = !!caps.boldBright;
    // Text, attributes and wide cells split tile runs. Reserve enough bytes
    // to re-establish an absolute cursor and complete style at each boundary.
    const tiles = [];
    let start = 0;
    const compact = final => {
      const budget = out.length - start - (final ? 0 : 80);
      if (tiles.length >= 16 && budget > 0) {
        const grouped = groupedTiles(this, tiles, caps, budget);
        if (grouped !== null) {
          out = out.slice(0, start) + grouped;
          cx = cy = -1;
          sFg = sBg = sAt = null;
        }
      }
      tiles.length = 0;
    };
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        // A saved or externally supplied grid can contain orphan continuations.
        // Diff those as spaces so the terminal clears any previous content.
        let glyph = this.ch[i] === '' && (x === 0 || glyphWidth(this.ch[i-1],true) !== 2)
          ? ' ' : this.ch[i];
        let fg=this.fg[i], bg=this.bg[i];
        const at=this.at[i];
        if (art!=='native') {
          const code=glyph.codePointAt(0);
          if (art==='solid' && code>=0x2500 && code<=0x257f && glyph.length===1)
            glyph=asciiLine(code);
          // Attributes and semantic default colors are intentionally not
          // rewritten, since reverse, underline, dim etc. may change meaning.
          if (!at && fg>=0 && (glyph.length===1 && code>=0x2580 && code<=0x259f ||
              glyph.length===2 && code>=0x1fb00 && code<=0x1fb3b)) {
            if (glyph==='█') { glyph=' '; bg=fg; }
            else if (bg>=0 && sameColor(fg,bg,caps)) { glyph=' '; }
            else if (bg>=0 && art==='solid') {
              const part=coverage(code,glyph);
              if (part) { bg=blendTile(fg,bg,part); glyph=' '; }
            } else if (bg>=0 && complements.has(glyph)) {
              glyph=complements.get(glyph); const swap=fg;fg=bg;bg=swap;
            }
          }
        }
        if (
          glyph === this.pch[i] &&
          at === this.pat[i] &&
          (fg === this.pfg[i] || sameColor(fg, this.pfg[i], caps, tol) || (glyph === ' ' && !(at & 40))) &&
          (bg === this.pbg[i] || sameColor(bg, this.pbg[i], caps, tol))
        ) continue;
        // Writing the bottom-right cell scrolls some classic terminals.
        if (caps.avoidLastCell && x === cols - 1 && y === rows - 1) continue;
        if (!at && fg >= 0 && bg >= 0 && fg < 0x2000000 && bg < 0x2000000 &&
            (!boldBright || (fg < 16 && bg < 8)) &&
            (glyph === ' ' || (glyph.length === 1 && glyph >= '▀' && glyph <= '▟')) &&
            this.pch[i]?.length === 1 && charWidth(this.pch[i]) === 1) {
          if (!tiles.length) start = out.length;
          tiles.push(i);
        } else if (tiles.length) compact(false);
        if (glyph === '' && utf8) {
          // right half of a wide char: the terminal fills it when the left half is drawn
          this.pch[i] = ''; this.pfg[i] = this.fg[i]; this.pbg[i] = this.bg[i]; this.pat[i] = this.at[i];
          continue;
        }
        if (cx !== x || cy !== y) {
          if (cy === y && cx >= 0 && x > cx) {
            const gap = x-cx;
            out += (compactMotion && gap <= 3 && bridge(this,i,gap,sFg,sBg,sAt)) || move(gap,'C','D');
          } else out += `\x1b[${y + 1};${x + 1}H`;
        }
        if (at !== sAt || sFg === null || (boldBright && !sameColor(fg, sFg, caps))) {
          // attributes changed (or bold-is-bright, where a color change can mean a bold change): full reset
          out += sgr(fg, bg, at, caps);
          sFg = fg; sBg = bg; sAt = at;
        } else {
          const parts = [];
          if (!sameColor(fg, sFg, caps)) { parts.push(colorSgr(fg, false, caps)); sFg = fg; }
          if (!sameColor(bg, sBg, caps)) { parts.push(colorSgr(bg, true, caps)); sBg = bg; }
          if (parts.length) out += `\x1b[${parts.join(';')}m`;
        }
        // A UTF-8 snapshot restored into a classic terminal still owes
        // exactly one display byte for its lead, plus any continuation.
        if (!utf8 && glyph.length>1)
          out += measure(glyph,{width:'grapheme',encoding:'cp437'})[0].display;
        else out += glyph === '' ? ' ' : glyph;
        this.pch[i] = glyph;
        this.pfg[i] = fg;
        this.pbg[i] = bg;
        this.pat[i] = at;
        const pair = x+1<cols && this.ch[i+1]==='';
        cx = x + (utf8 && (charWidth(glyph)===2 || pair && glyphWidth(glyph,true)===2) ? 2 : 1);
        if (utf8 && cx === x + 2 && x + 1 < cols) {
          // we just painted the continuation cell too; keep the front buffer in sync
          const j = i + 1;
          this.pch[j] = this.ch[j]; this.pfg[j] = this.fg[j]; this.pbg[j] = this.bg[j]; this.pat[j] = this.at[j];
        }
        cy = y;
        if (cx >= cols) cx = -1;
      }
    }
    if (tiles.length) compact(true);
    // nothing changed and the cursor is where it was: send nothing at all (an idle animation tick)
    const cursorKey = this.cursor.visible ? `${this.cursor.x},${this.cursor.y}` : '-';
    if (out === '\x1b[?25l' && cursorKey === this.sentCursor) return '';
    this.sentCursor = cursorKey;
    out += '\x1b[0m';
    if (this.cursor.visible) out += `\x1b[${this.cursor.y + 1};${this.cursor.x + 1}H\x1b[?25h`;
    return out;
  }
}

// [tl, top, tr, left, right, bl, bottom, br]
const BORDERS = {
  single: ['┌', '─', '┐', '│', '│', '└', '─', '┘'],
  double: ['╔', '═', '╗', '║', '║', '╚', '═', '╝'],
  round: ['╭', '─', '╮', '│', '│', '╰', '─', '╯'],
  // newschool: a half-block frame, ▄ along the top, ▀ along the bottom, half bars down the sides
  block: ['▄', '▄', '▄', '▐', '▌', '▀', '▀', '▀'],
  heavy: ['┏', '━', '┓', '┃', '┃', '┗', '━', '┛'],
};

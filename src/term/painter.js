// A Painter is a virtual cursor + current style writing into a cell grid
// (the live Screen, or an off-screen Canvas for tall ANSI art).
// Both the MCI code interpreter and the ANSI interpreter drive one.

import { charWidth } from './width.js';
import { setCell } from './cell.js';
import { PALETTE16 } from './caps.js';
import { rgb, DEFAULT, BOLD, BLINK, REVERSE } from './screen.js';

/** Classic color index (0-15) -> exact VGA RGB, so art looks right everywhere. */
export const VGA = PALETTE16.map(([r, g, b]) => rgb(r, g, b));

/** Off-screen grid that grows downward, for ANSI art taller than the screen. */
export class Canvas {
  constructor(cols = 80, rows = 25) {
    this.cols = cols;
    this.rows = 0;
    this.ch = []; this.fg = []; this.bg = []; this.at = [];
    this.ensure(rows);
  }
  ensure(rows) {
    while (this.rows < rows) {
      for (let x = 0; x < this.cols; x++) { this.ch.push(' '); this.fg.push(VGA[7]); this.bg.push(VGA[0]); this.at.push(0); }
      this.rows++;
    }
  }
  set(x, y, ch, fg, bg, at) {
    if (x < 0 || y < 0 || x >= this.cols) return;
    this.ensure(y + 1);
    setCell(this, x, y, ch, fg, bg, at);
  }
  /** Trim trailing blank rows. */
  trim() {
    while (this.rows > 1) {
      const s = (this.rows - 1) * this.cols;
      let blank = true;
      for (let i = s; i < s + this.cols; i++) if (this.ch[i] !== ' ' || this.bg[i] !== VGA[0]) { blank = false; break; }
      if (!blank) break;
      this.rows--;
      for (const a of [this.ch, this.fg, this.bg, this.at]) a.length = this.rows * this.cols;
    }
    return this;
  }
  /** Copy rows [top, top+h) to the screen at (dx, dy). */
  blit(screen, top, dx, dy, w, h) {
    for (let y = Math.max(0, -dy); y < h; y++) {
      const sy = top + y;
      const offset = (dy + y) * screen.cols + dx;
      let left = Math.max(0, -dx), right = Math.min(w, this.cols, screen.cols - dx);
      // Preserve a destination glyph that straddles either edge of the copy.
      if (screen.ch?.[offset + left] === '') left++;
      if (dx + right < screen.cols && screen.ch?.[offset + right] === '') right--;
      for (let x = left; x < right; x++) {
        if (sy < 0 || sy >= this.rows) { screen.set(dx + x, dy + y, ' ', VGA[7], VGA[0], 0); continue; }
        const i = sy * this.cols + x;
        const clipped = (x === left && this.ch[i] === '') ||
          (x + 1 === right && charWidth(this.ch[i]) === 2);
        screen.set(dx + x, dy + y, clipped ? ' ' : this.ch[i], this.fg[i], this.bg[i], this.at[i]);
      }
    }
  }
}

export class Painter {
  /**
   * target: anything with cols/rows/set(). Region: x0, y0, width, height (height Infinity for canvases).
   * base: the default style {fg, bg, at}. wrap: wrap at the right edge.
   */
  constructor(target, { x0 = 0, y0 = 0, width = target.cols - x0, height = Infinity, base = {}, wrap = true, classic = false, ice = true } = {}) {
    // classic: ANSI art semantics (reset = gray on black by palette index). ice: blink means bright background.
    Object.assign(this, { target, x0, y0, width, height, wrap, classic, ice });
    this.base = { fg: base.fg ?? DEFAULT, bg: base.bg ?? DEFAULT, at: base.at ?? 0 };
    this.x = 0; this.y = 0;
    this.saved = { x: 0, y: 0 };
    this.reset();
  }

  reset() {
    this.fg = this.base.fg; this.bg = this.base.bg; this.at = this.base.at;
    // palette-index state, so bold can mean bright fg and blink bright bg (iCE)
    this.fgIdx = this.classic ? 7 : null;
    this.bgIdx = this.classic ? 0 : null;
  }

  /** Effective colors, applying classic bold-bright and iCE blink-bright when using palette indexes. */
  colors() {
    let fg = this.fgIdx !== null ? VGA[(this.fgIdx & 7) + (this.at & BOLD || this.fgIdx > 7 ? 8 : 0)] : this.fg;
    let bg = this.bgIdx !== null ? VGA[(this.bgIdx & 7) + (this.ice && this.at & BLINK || this.bgIdx > 7 ? 8 : 0)] : this.bg;
    if (this.at & REVERSE) [fg, bg] = [bg === DEFAULT ? VGA[0] : bg, fg === DEFAULT ? VGA[7] : fg];
    return { fg, bg, at: this.at & ~(REVERSE | (this.ice ? BLINK : 0) | (this.fgIdx !== null ? BOLD : 0)) };
  }

  put(ch) {
    const w = charWidth(ch);
    if (w === 0 || w > this.width) return;
    if (this.x + w > this.width) {
      if (!this.wrap) return;
      this.newline();
    }
    if (this.y >= this.height) return;
    const { fg, bg, at } = this.colors();
    this.target.set(this.x0 + this.x, this.y0 + this.y, ch, fg, bg, at);
    if (w === 2) this.target.set(this.x0 + this.x + 1, this.y0 + this.y, '', fg, bg, at);
    this.x += w;
    if (this.x >= this.width && this.wrap) { this.x = 0; this.y++; } // ansilove-style immediate wrap
  }

  write(text) { for (const ch of String(text)) this.put(ch); }
  newline() { this.x = 0; this.y++; }
  moveTo(x, y) { this.x = Math.max(0, Math.min(this.width - 1, x)); this.y = Math.max(0, y); }
  moveBy(dx, dy) { this.moveTo(this.x + dx, this.y + dy); }

  clearScreen() {
    const h = Number.isFinite(this.height) ? this.height : (this.target.rows - this.y0);
    const { bg } = this.colors();
    for (let y = 0; y < h; y++) for (let x = 0; x < this.width; x++) this.target.set(this.x0 + x, this.y0 + y, ' ', this.base.fg, bg, 0);
    this.x = 0; this.y = 0;
  }

  clearEol() {
    const { bg } = this.colors();
    for (let x = this.x; x < this.width; x++) this.target.set(this.x0 + x, this.y0 + this.y, ' ', this.base.fg, bg, 0);
  }
}

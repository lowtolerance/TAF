// ANSI art: CP437 decoding (control-range glyphs too), SAUCE metadata, rendering to a Canvas.

import { decodeCP437 } from './cp437.js';
import { Canvas, Painter } from './painter.js';
import { paint } from './mci.js';

// In art files, bytes below 0x20 are glyphs (☺ ♥ ►...) except these controls.
const LOW = ' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼';
const CONTROL = new Set([0x0a, 0x0d, 0x1a, 0x1b, 0x09]);

export function decodeArt(buf) {
  let s = '';
  for (const b of buf) {
    if (b < 0x20 && !CONTROL.has(b)) s += b === 0 ? ' ' : LOW[b];
    else if (b === 0x7f) s += '⌂';
    else if (b < 0x80) s += String.fromCharCode(b);
    else s += decodeCP437(Buffer.from([b]));
  }
  return s;
}

const str = (buf) => decodeCP437(buf).replace(/\0/g, '').replace(/\s+$/, '');

/** Parse a SAUCE record (last 128 bytes). Returns {sauce, data} where data excludes SAUCE/comments/EOF. */
export function parseSauce(buf) {
  if (buf.length < 128 || buf.toString('latin1', buf.length - 128, buf.length - 121) !== 'SAUCE00') return { sauce: null, data: buf };
  const r = buf.subarray(buf.length - 128);
  const comments = r[104];
  const date = r.toString('latin1', 82, 90);
  const sauce = {
    title: str(r.subarray(7, 42)),
    author: str(r.subarray(42, 62)),
    group: str(r.subarray(62, 82)),
    date: /^\d{8}$/.test(date) ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}` : '',
    fileSize: r.readUInt32LE(90),
    dataType: r[94],
    fileType: r[95],
    width: r.readUInt16LE(96),
    height: r.readUInt16LE(98),
    ice: !!(r[105] & 1),
    font: str(r.subarray(106, 128)),
    comments: [],
  };
  let end = buf.length - 128;
  if (comments) {
    const start = end - 5 - comments * 64;
    if (start >= 0 && buf.toString('latin1', start, start + 5) === 'COMNT') {
      for (let k = 0; k < comments; k++) sauce.comments.push(str(buf.subarray(start + 5 + k * 64, start + 5 + (k + 1) * 64)));
      end = start;
    }
  }
  if (buf[end - 1] === 0x1a) end--;
  return { sauce, data: buf.subarray(0, end) };
}

/** Build a SAUCE record (for art made on this board). */
export function makeSauce({ title = '', author = '', group = '', date = new Date(), width = 80, height = 25, ice = true, fileSize = 0, comments = [] }) {
  const r = Buffer.alloc(128, 0x20);
  r.write('SAUCE00', 0, 'latin1');
  const field = (s, off, len) => r.write(String(s).slice(0, len).padEnd(len), off, 'latin1');
  field(title, 7, 35); field(author, 42, 20); field(group, 62, 20);
  const d = new Date(date);
  r.write(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`, 82, 'latin1');
  r.writeUInt32LE(fileSize, 90);
  r[94] = 1; r[95] = 1; // character / ANSi
  r.writeUInt16LE(width, 96); r.writeUInt16LE(height, 98);
  r.writeUInt16LE(0, 100); r.writeUInt16LE(0, 102);
  const lines = comments.slice(0, 255).map((c) => String(c).slice(0, 64).padEnd(64));
  r[104] = lines.length; r[105] = ice ? 1 : 0;
  r.fill(0, 106, 128);
  r.write('IBM VGA', 106, 'latin1');
  // comment lines go in a COMNT block just before the record
  const block = lines.length ? Buffer.from('COMNT' + lines.join(''), 'latin1') : Buffer.alloc(0);
  return Buffer.concat([Buffer.from([0x1a]), block, r]);
}

/** Render an .ans/.asc buffer to a Canvas. Returns {canvas, sauce, text, width}. */
export function renderArt(buf) {
  const { sauce, data } = parseSauce(Buffer.from(buf));
  const width = sauce?.width >= 40 && sauce.width <= 200 && sauce.dataType === 1 ? sauce.width : 80;
  const text = decodeArt(data);
  return { canvas: renderArtText(text, width), sauce, text, width };
}

/** Render already-decoded art text (or a prefix of it, for modem-speed playback). */
export function renderArtText(text, width = 80, trim = true) {
  const canvas = new Canvas(width, 1);
  // iCE colors on: blink is almost always meant as bright background in art, and real blink is unreliable anyway
  const p = new Painter(canvas, { width, classic: true, ice: true });
  paint(p, text, { mode: 'none', ansi: true });
  canvas.cursorRow = p.y;
  return trim ? canvas.trim() : canvas;
}

export const ART_EXT = /\.(ans|asc|ice|diz|nfo)$/i;

import { decodeCP437 } from '@lowtolerance/taf/term/cp437';
import { Screen } from '@lowtolerance/taf/term/screen';

export const WIDTH = 64, HEIGHT = 18, FRAMES = 160, FPS = 20;
export const MAX_BYTES = 140, MAX_PLOTS = 2048;

// Use the printable part of TAF's CP437 table. Encoding an arbitrary glyph
// instead would also accept lossy fallbacks and terminal control characters.
const glyphs = new Set(decodeCP437(Uint8Array.from({length:224}, (_, i) => i + 32)));
glyphs.delete('\x7f');

export function wrapFrame(f) {
  if (!Number.isSafeInteger(f)) throw new RangeError('Expected an integer frame number');
  return ((f % FRAMES) + FRAMES) % FRAMES;
}

const normalize = source => source.replace(/\r\n?/g, '\n');
export const byteLength = source => Buffer.byteLength(normalize(source), 'utf8');

/**
 * Register a reviewed sketch written as a synchronous draw({…}) {body}
 * method. Every byte inside the outer braces counts, including comments and
 * whitespace. Read the original method text for display only. Ship this file
 * and the catalog as plain JS so a compiler never rewrites the source.
 */
export function defineDemo({name, credit, parent, draw}) {
  if (typeof name !== 'string' || !name.trim() || typeof credit !== 'string' || !credit.trim())
    throw new TypeError('A demo needs a name and credit');
  const method = typeof draw === 'function' && Function.prototype.toString.call(draw);
  const match = method && /^draw\([^)]*\)\s*\{([\s\S]*)\}$/.exec(method);
  if (!match) throw new TypeError('Expected a synchronous draw({…}) {body} method');
  const source = normalize(match[1]);
  const bytes = byteLength(source);
  if (bytes > MAX_BYTES) throw new RangeError(`Demo exceeds ${MAX_BYTES} UTF-8 bytes`);
  return Object.freeze({version:1, name, credit, parent, source, bytes, draw});
}

/** Draw a whole, directly seekable frame. Use .snapshot() to keep a copy
 * when reusing a target. Only run trusted code. A plot limit cannot bound JS.
 */
export function renderFrame({draw}, frame, target = new Screen(WIDTH, HEIGHT)) {
  const f = wrapFrame(frame);
  if (!(target instanceof Screen) || target.cols !== WIDTH || target.rows !== HEIGHT)
    throw new RangeError(`Expected a ${WIDTH}×${HEIGHT} Screen`);
  target.clear({fg:7, bg:0});
  let plots = 0;
  function p(x, y, glyph, fg, bg = 0) {
    if (++plots > MAX_PLOTS) throw new RangeError('Plot limit exceeded');
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Expected finite coordinates');
    if (!glyphs.has(glyph)) throw new TypeError('Expected one printable CP437 glyph');
    if (!Number.isInteger(fg) || fg < 0 || fg > 15 || !Number.isInteger(bg) || bg < 0 || bg > 7)
      throw new RangeError('Expected palette indices fg 0–15 and bg 0–7');
    // Screen.set clips out-of-bounds cells after rounding.
    target.set(Math.round(x), Math.round(y), glyph, fg, bg, 0);
  }
  draw({w:WIDTH, h:HEIGHT, f, t:f/FPS, a:2*Math.PI*f/FRAMES, S:Math.sin, C:Math.cos, p});
  return target;
}

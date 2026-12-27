import { decodeCP437, encodeCP437 } from './cp437.js';

const heights = new Map([[2048,8],[3584,14],[4096,16]]);

// Raw 1-bit CP437 fonts: 256 glyphs, one byte per row, high bit on the left.
export function fontHeight(font) {
  const height = font instanceof Uint8Array ? heights.get(font.length) : undefined;
  if (!height) throw RangeError('Expected a raw 8x8, 8x14 or 8x16 font');
  return height;
}

function slotOf(key) {
  const bytes = encodeCP437(key);
  // Reject fallbacks. They would silently redraw a different character.
  if (bytes.length !== 1 || bytes[0] < 0x20 || decodeCP437(Uint8Array.from(bytes)) !== key)
    throw RangeError('Not a printable CP437 character: '+key);
  return bytes[0];
}

// Copy a font and redraw chosen characters. A dot or space is background.
export function patchFont(font, glyphs) {
  const height = fontHeight(font), next = Uint8Array.from(font);
  for (const [key,rows] of Object.entries(glyphs)) {
    const at = slotOf(key)*height;
    if (!Array.isArray(rows) || rows.length !== height ||
        !rows.every(row => typeof row === 'string' && /^[ -~]{8}$/.test(row)))
      throw RangeError('Expected '+height+' rows of 8 columns for '+key);
    rows.forEach((row,y) => {
      next[at+y] = [...row].reduce((bits,c) => bits<<1 | (c !== '.' && c !== ' '),0);
    });
  }
  return next;
}

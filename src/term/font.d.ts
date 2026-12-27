/** Cell height of a raw CP437 font of 2048, 3584 or 4096 bytes. Throws on other sizes. */
export function fontHeight(font:Uint8Array):8|14|16;
/** Copy a font and redraw chosen CP437 characters. Each glyph is one string of
 * eight columns per row. A dot or space is background and any other mark is ink. */
export function patchFont(font:Uint8Array, glyphs:Readonly<Record<string,readonly string[]>>):Uint8Array;

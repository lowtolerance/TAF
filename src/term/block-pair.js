// CP437 has bright ink but only eight paper colors. Cache the native combinations
// on demand, including an optional authored shadow for the lower bright color.
const pairs = [];
export function blockPair(top, bottom, shadow = bottom & 7) {
  if (!Number.isInteger(top) || top<0 || top>15 || !Number.isInteger(bottom) || bottom<0 || bottom>15 ||
      !Number.isInteger(shadow) || shadow<0 || shadow>7) throw RangeError('Expected ANSI 16 inks and an ANSI 0–7 shadow');
  const key = top | bottom<<4 | shadow<<8;
  return pairs[key] ??= Object.freeze(top===bottom ? {ch:'█',fg:top,bg:0} :
    bottom>=8 && top<8 ? {ch:'▄',fg:bottom,bg:top} :
    {ch:'▀',fg:top,bg:bottom>=8 ? shadow : bottom});
}

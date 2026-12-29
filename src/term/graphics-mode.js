const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 8192;
// Most Sixel terminals have 256 registers. A host can assert fewer.
export function sixelColors({sixelColors=256}) {
  return Number.isSafeInteger(sixelColors) && sixelColors >= 2 && sixelColors <= 256 ? sixelColors : 0;
}

// Host assertions only. Never infer graphics support from color depth or keyboard mode.
export function graphicsMode(caps = {}, request = 'text') {
  if (!caps || caps.graphicsDisabled || caps.plain || caps.cells || caps.encoding === 'cp437' || caps.color === 16) return 'text';
  if (caps.kittyGraphics === true && ['auto', 'kitty'].includes(request)) return 'kitty';
  if (caps.sixel === true && positive(caps.cellWidth) && positive(caps.cellHeight) && sixelColors(caps)
      && ['auto', 'sixel'].includes(request)) return 'sixel';
  return 'text';
}

export function isTransition(kind) {
  return kind === 'wipe' || kind === 'slide' || kind === 'cut' ||
    kind === 'wipeDown' || kind === 'slideDown' || kind === 'dissolve';
}

export function checkSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw RangeError('Expected an unsigned 32-bit seed');
}

// Each cell samples independently. Scrubbing or dropping frames cannot alter
// a later sample, and the compositor needs no random state or mask allocation.
export function noise(index, seed) {
  let n = (index ^ seed) + 0x9e3779b9;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
}

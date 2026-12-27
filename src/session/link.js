// Drain measures local writer pressure, not network RTT. No polling or probes.
export function linkBudget(limit, now = () => performance.now()) {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw RangeError('Expected positive linkBytesPerSecond');
  let level = 0, since, clean = 0, cost = 0;
  function recover(time) {
    if (!level) return;
    // Both duration and samples matter. An idle interval alone proves nothing.
    since ??= time;
    if (++clean >= 8 && time - since >= 2000) {
      level--;
      clean = 0;
      since = undefined;
    }
  }
  return {
    frame(bytes,writable) {
      if (limit && bytes) cost = cost ? (7*cost + bytes)/8 : bytes;
      if (level && writable) recover(now());
    },
    drain(ms) {
      if (ms < 80) {
        recover(now());
        return;
      }
      level = ms >= 300 ? 2 : Math.min(2,level+1);
      clean = 0;
      since = undefined;
    },
    fps(base) {
      const rate = cost ? Math.max(1,Math.floor(limit/cost)) : Infinity;
      return Math.min(base,level === 2 ? 3 : level ? 10 : Infinity,rate);
    },
    get quality() {
      return level === 2 ? 'slow' : level ? 'strained' : 'normal';
    },
    get bitmapBytes() {
      // At most a quarter second of configured output in one optional image.
      return level === 2 ? 0 : Math.min(level ? 32768 : Infinity,
        limit ? Math.floor(limit/4) : Infinity);
    },
  };
}

import {DeliveryRate} from '../transport/delivery.js';

// Drain measures local writer pressure, not network RTT. No polling or probes.
export function linkBudget(limit, now = () => performance.now(), adaptive = false) {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw RangeError('Expected positive linkBytesPerSecond');
  const delivery = adaptive ? new DeliveryRate() : undefined;
  const budget = () => Math.min(limit ?? Infinity, delivery?.budget || Infinity);
  let level = 0, retryAt = Infinity, since, clean = 0, cost = 0;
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
    adaptive,
    get estimate() { return delivery?.estimate ?? 0; },
    record(before,after) { delivery.record(now(), before, after); },
    frame(bytes,writable) {
      if ((limit || adaptive) && bytes) cost = cost ? (7*cost + bytes)/8 : bytes;
      if (level && writable) recover(now());
    },
    drain(ms,remaining) {
      delivery?.drain(ms,remaining);
      if (ms < 80) {
        recover(now());
        return;
      }
      level = ms >= 300 ? 2 : Math.min(2,level+1);
      retryAt = now() + 2000;
      clean = 0;
      since = undefined;
    },
    retryIndexed() {
      // A static block fallback may produce no more drain events. Allow
      // a bounded retry after a quiet interval on an unblocked writer.
      if (level === 2 && now() >= retryAt) {
        level = 1;
        clean = 0;
        since = undefined;
      }
    },
    fps(base) {
      const rate = cost ? Math.max(1,Math.floor(budget()/cost)) : Infinity;
      return Math.min(base,level === 2 ? 3 : level ? 10 : Infinity,rate);
    },
    get quality() {
      return level === 2 ? 'slow' : level ? 'strained' : 'normal';
    },
    // Indexed frames have a bounded size. Allow a recovery key under
    // moderate pressure, still respecting the quarter-second link budget.
    get indexedBytes() {
      return level === 2 ? 0 : Math.min(96*1024, Math.floor(budget()/4));
    },
    get bitmapBytes() {
      // At most a quarter second of configured output in one optional image.
      return level === 2 ? 0 : Math.min(level ? 32768 : Infinity,
        Math.floor(budget()/4));
    },
  };
}

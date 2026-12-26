// Keep the render path constant-time. Only a requested snapshot sorts samples.
export function createViewDiagnostics({capacity=120}={}) {
  if (!Number.isInteger(capacity) || capacity<1 || capacity>4096)
    throw RangeError('Expected a frame sample capacity between 1 and 4096');
  const times = new Float64Array(capacity);
  const totals = {frames:0, coalesced:0, yieldDue:0,
    started:0, active:0, completed:0, failed:0, cancelled:0};

  function onFrame({durationMs, coalesced, yieldDue}) {
    if (!Number.isFinite(durationMs) || durationMs<0) return;
    times[totals.frames % capacity] = durationMs;
    totals.frames++;
    if (coalesced === true) totals.coalesced++;
    if (yieldDue === true) totals.yieldDue++;
  }

  // Explicit wrapping leaves ui, its grants and its child boundary intact.
  function track(app) {
    if (typeof app !== 'function') throw TypeError('Expected an application');
    return async ui => {
      totals.started++;
      totals.active++;
      let outcome = 'failed';
      try {
        const result = await app(ui);
        outcome = 'completed';
        return result;
      } finally {
        totals.active--;
        totals[ui.signal?.aborted ? 'cancelled' : outcome]++;
      }
    };
  }

  function snapshot() {
    const sampled = Math.min(totals.frames,capacity);
    const sorted = times.slice(0,sampled).sort();
    return Object.freeze({...totals, sampled,
      p95Ms:sampled ? sorted[Math.ceil(sampled*0.95)-1] : 0,
      maxMs:sampled ? sorted[sampled-1] : 0});
  }
  return Object.freeze({onFrame,track,snapshot});
}

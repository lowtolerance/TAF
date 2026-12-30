// The view owns wakeups, input and rendering.
// Accumulate integer microseconds scaled by Hz, so 60 Hz needs no rounded period.
const second = 1_000_000;
export function createFixedStep({tickRate=60, maxFPS=30, maxSteps=8, update}={}) {
  for (const [name,value] of Object.entries({tickRate,maxFPS,maxSteps})) {
    if (!Number.isInteger(value) || value < 1 || value > 1000)
      throw RangeError(name+' must be an integer between 1 and 1000');
  }
  if (typeof update !== 'function') throw TypeError('Expected a synchronous update');
  const stepMs = 1000/tickRate;
  let last, tick = 0, debt = 0, paint = 0, paused = false, busy = false;
  let cadence = maxFPS;
  // Derive both deadlines from the same integer remainders used for advance.
  // Adding a floating period repeatedly can turn a 100 ms deadline into 101.
  function nextDelay() {
    return Math.ceil(Math.min((second-debt)/tickRate,(second-paint)/cadence)/1000);
  }
  function advance(nowMs, frameBudget=maxFPS) {
    if (busy) throw Error('Recursive advance');
    const now = Math.round(nowMs*1000);
    if (!Number.isFinite(nowMs) || nowMs < 0 || !Number.isSafeInteger(now) || now < last)
      throw RangeError('Expected a monotonic timestamp in milliseconds');
    const initial = last === undefined;
    const elapsed = initial ? 0 : now-last;
    if (elapsed > Math.floor((Number.MAX_SAFE_INTEGER-second)/1000))
      throw RangeError('Timestamp gap too large');
    last = now;
    let steps = 0, dropped = 0, render = false;
    if (!paused) {
      debt += elapsed*tickRate;
      const due = Math.floor(debt/second);
      steps = Math.min(due,maxSteps);
      dropped = due-steps;
      debt %= second;
      cadence = Math.min(maxFPS,frameBudget);
      paint += elapsed*cadence;
      render = initial || paint >= second;
      paint %= second;
      busy = true;
      try {
        for (let i=0;i<steps;i++) update(stepMs,++tick);
      } finally { busy = false; }
    }
    return {tick,steps,dropped,alpha:debt/second,render};
  }
  function setPaused(value) {
    if (busy) throw Error('Change pause state between advances');
    if (paused === value) return;
    paused = value;
    last = undefined;
    paint = 0;
  }
  return Object.freeze({advance,nextDelay,pause:()=>setPaused(true),resume:()=>setPaused(false)});
}

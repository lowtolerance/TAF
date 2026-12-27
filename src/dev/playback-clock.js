// One embedded caller's framework time. Keep deadlines in virtual milliseconds
// and arm one wall timer for the next deadline, never a periodic "tick" relay.
// Network timeouts, diagnostics and application-owned timers stay on real time.
export function playbackClock(host = {now:()=>performance.now(),setTimeout,clearTimeout}) {
  const timers = new Map(), pauses = new Set();
  let base = 0, wall = host.now(), rate = 1, alarm, closed = false;
  const now = () => base + (host.now()-wall)*rate;
  function next() {
    let at = Infinity;
    for (const timer of timers.values()) at = Math.min(at,timer.at);
    return at;
  }
  function schedule() {
    if (alarm!==undefined) host.clearTimeout(alarm);
    alarm = undefined;
    if (!rate || !timers.size) return;
    const wait = Math.ceil((next()-now())/rate);
    alarm = host.setTimeout(wake,Math.max(1,Math.min(0x7fffffff,wait)));
  }
  function wake() {
    // As with capture, timers started by a callback wait for another turn.
    const time = now();
    for (const [id,timer] of [...timers].sort((a,b)=>a[1].at-b[1].at)) {
      if (timer.at>time) break;
      if (timers.delete(id)) timer.fn();
    }
    schedule();
  }
  function speed(value,reason='pause') {
    const time = host.now();
    base += (time-wall)*rate;
    wall = time;
    const pausing = rate !== 0 && value === 0;
    rate = value;
    if (pausing) for (const reset of [...pauses]) reset(reason);
    schedule();
  }
  return {
    now,
    get stepping() { return rate===0; },
    onPause(reset) { pauses.add(reset); return () => pauses.delete(reset); },
    setTimeout(fn,ms) {
      if (closed) return;
      const id = Symbol();
      timers.set(id,{fn,at:now()+ms});
      schedule();
      return id;
    },
    clearTimeout(id) {
      if (timers.delete(id)) schedule();
    },
    speed,
    advance(ms) {
      // A direct step consumes the elapsed interval in one bounded wake.
      speed(0,'step');
      if (ms===undefined) base = timers.size ? Math.min(base+1000,Math.max(base,next())) : base+16;
      else base += ms;
      wake();
    },
    close() {
      closed = true;
      for (const reset of pauses) reset('close');
      pauses.clear();
      timers.clear();
      schedule();
    },
  };
}

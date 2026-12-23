// One timer per transport. Anchor to the previous deadline so drawing doesn't
// change the tempo. After a stall skip past missed steps instead of replaying.
export function createClock(tempo, hit, {
  now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout,
} = {}) {
  let timer, due, step;
  function tick() {
    const time = now();
    if (time >= due) {
      const interval = 15000 / tempo();
      const missed = Math.floor((time - due) / interval);
      step = (step + 1 + missed) % 16;
      due += interval * (1 + missed);
      hit(step);
    }
    timer = schedule(tick, Math.max(1, Math.ceil(due - now())));
  }
  return {
    get playing() { return timer !== undefined; },
    start() {
      if (timer !== undefined) return;
      step = -1;
      due = now();
      tick();
    },
    stop() {
      if (timer !== undefined) cancel(timer);
      timer = undefined;
    },
  };
}

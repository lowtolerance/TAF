// Simulation seconds, supplied by the room. No wall clock or per-view tick.
export function daylight(seconds) {
  if(!Number.isFinite(seconds)) throw new RangeError('Expected finite world time');
  const remainder=seconds%600;
  const t=remainder<0 ? (600+remainder)%600 : remainder||0;
  const phase=t<60 ? 'Dawn' : t<300 ? 'Day' : t<360 ? 'Dusk' : 'Night';
  const u=t<60 ? t/60 : t<300 ? 1 : t<360 ? (360-t)/60 : 0;
  return {seconds:t,phase,light:u*u*(3-2*u)};
}

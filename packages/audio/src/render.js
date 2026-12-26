import { Mixer } from './mixer.js';
import { encodeWav } from './sample.js';

/** Render a bank entry, or a list of timed events, to samples. */
export function render(bank, what, {rate = 48000, seconds, tail = 1} = {}) {
  const events = (typeof what === 'string' ? [{at:0,play:what}] : [...what]).sort((a,b) => a.at-b.at);
  const end = seconds ?? Math.max(...events.map(e => e.at+bank.get(e.play).seconds/(e.speed ?? 1)))+tail;
  const n = Math.ceil(end*rate), left = new Float32Array(n), right = new Float32Array(n), mixer = new Mixer(bank.assets,rate);
  let at = 0;
  for (let i = 0; i <= events.length; i++) {
    const to = Math.min(n,i < events.length ? Math.round(events[i].at*rate) : n);
    if (to > at) mixer.render(left.subarray(at,to),right.subarray(at,to));
    at = Math.max(at,to);
    if (i < events.length) { const {at:_,play,...options} = events[i]; mixer.start(i+1,play,{channel:bank.get(play).channel,...options}); }
  }
  return {left,right,rate};
}
export function renderWav(bank, what, options) {
  const {left,right,rate} = render(bank,what,options);
  return encodeWav(left,right,rate);
}

import { limits } from './bank.js';
import { channels, Mixer } from './mixer.js';
import { encodeWav } from './sample.js';

const between = (n,min,max) => Number.isFinite(n) && n >= min && n <= max;
const nonnegative = n => Number.isFinite(n) && n >= 0;

/** Render a bank entry, or a list of timed events, to samples. */
export function render(bank, what, {rate = 48000, seconds, tail = 1} = {}) {
  if (!Number.isInteger(rate) || !between(rate,8000,192000)) throw new RangeError('Render rate must be 8000 to 192000 Hz');
  if (!nonnegative(tail) || (seconds !== undefined && !nonnegative(seconds))) throw new RangeError('Expected a nonnegative render duration');
  const input = typeof what === 'string' ? [{at:0,play:what}] : what;
  if (!Array.isArray(input) || input.length > limits.events) throw new RangeError('Expected up to '+limits.events+' render events');

  // Validate the entire schedule before allocating either output channel.
  // Each event can only schedule an asset from this bank.
  const events = [];
  let end = 0;
  for (const event of input) {
    if (!event || !nonnegative(event.at)) throw new RangeError('Expected a nonnegative event time');
    const {play,delayMs = 0,gain = 1,pan = 0,speed = 1} = event;
    if (!between(delayMs,0,1000)) throw new RangeError('Invalid render delayMs');
    const at = event.at+delayMs/1000;
    const asset = bank.get(play);
    if (!asset) throw new TypeError('Unknown render asset');
    const {channel = asset.channel} = event;
    if (!channels.includes(channel) || !between(gain,0,4) || !between(pan,-1,1) || !between(speed,.25,4))
      throw new RangeError('Invalid render channel, gain, pan or speed');
    events.push({play,at,options:{channel,gain,pan,speed}});
    end = Math.max(end,at+asset.seconds/speed);
  }
  const frames = (seconds ?? (end+tail))*rate;
  // Summed fractional tick durations can fall just above a frame boundary.
  const n = Math.max(0,Math.ceil(frames-1e-6));
  if (!Number.isSafeInteger(n) || n > limits.frames)
    throw new RangeError('Render exceeds '+limits.frames+' stereo frames. Choose a shorter duration or lower rate.');
  const left = new Float32Array(n), right = new Float32Array(n), mixer = new Mixer(bank.assets,rate);
  let at = 0, voice = 0;
  for (const event of events.sort((a,b) => a.at-b.at)) {
    const to = Math.round(event.at*rate);
    if (to >= n) break;
    if (to > at) mixer.render(left.subarray(at,to),right.subarray(at,to));
    at = to;
    mixer.start(++voice,event.play,event.options);
  }
  if (at < n) mixer.render(left.subarray(at),right.subarray(at));
  return {left,right,rate};
}
export function renderWav(bank, what, options) {
  const {left,right,rate} = render(bank,what,options);
  return encodeWav(left,right,rate);
}

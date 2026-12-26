// A bank is the fixed list of sounds an app may play. IDs are the only thing
// an app, a caller or the wire can name. Nothing here reads a path or a URL.
import { channels } from './mixer.js';
import { checkPatch, patchSeconds } from './synth.js';
import { sampleOf } from './sample.js';
import { songOf } from './fm/player.js';
import { moduleOf, modulePosition, moduleTimeline } from './tracker/player.js';

const shared = {gain:[0,4,1], pan:[-1,1,0], fadeIn:[0,30,0], fadeOut:[0,30,.03], duck:[0,1,1], room:[0,1,0], echo:[0,1,0], priority:[-100,100,0]};
const extra = {synth:['loop'], sample:['loop','raw'], module:['loop','separation'], fm:['loop','voices']};
export const limits = Object.freeze({assets:1024, bytes:32*1024*1024});

/** With `onskip`, a sound that cannot be used is reported and left out, for files you did not make. */
export function defineBank(sounds, {onskip} = {}) {
  const assets = new Map();
  let total = 0;
  for (const [id,given] of Object.entries(sounds)) try {
    if (!/^[a-z][a-z0-9.-]{0,63}$/.test(id)) throw new TypeError('Sound ID '+JSON.stringify(id)+' must be lowercase letters, digits, dots and dashes');
    const kind = ['synth','sample','module','fm'].find(k => given?.[k] !== undefined);
    if (!kind) throw new TypeError(id+': give a synth, sample, module or fm');
    const asset = {id,kind}, source = given[kind];
    for (const [key,value] of Object.entries(given)) {
      if (key === kind || value === undefined) continue;
      if (key === 'channel') { if (!channels.includes(value)) throw new TypeError(id+': unknown channel '+value); }
      else if (extra[kind].includes(key)) { if (key === 'loop' && typeof value !== 'boolean') throw new TypeError(id+': loop must be true or false'); }
      else if (!shared[key]) throw new TypeError(id+': unknown field '+key);
      asset[key] = value;
    }
    for (const [key,[low,high,fallback]] of Object.entries(shared)) {
      asset[key] ??= key === 'fadeOut' && given.loop ? .4 : fallback;
      if (!Number.isFinite(asset[key]) || asset[key] < low || asset[key] > high) throw new RangeError(id+': '+key+' must be '+low+' to '+high);
    }
    asset.channel ??= kind === 'module' || kind === 'fm' ? 'music' : 'effects';
    asset.loop ??= false;
    if (asset.separation !== undefined && !(asset.separation >= 0 && asset.separation <= 1)) throw new RangeError(id+': separation must be 0 to 1');
    if (asset.voices !== undefined && asset.voices !== 9 && asset.voices !== 18) throw new RangeError(id+': voices must be 9 or 18');
    if (asset.raw && !(asset.raw.rate >= 1000 && asset.raw.rate <= 192000 && [8,16].includes(asset.raw.bits))) throw new TypeError(id+': raw needs a rate and 8 or 16 bits');
    try {
      if (kind === 'synth') asset.patch = checkPatch(source);
      else if (kind === 'fm') {
        // The song and its instruments travel as one file, split where noted.
        const {song, instruments} = source;
        if (!(song instanceof Uint8Array) || !(instruments instanceof Uint8Array)) throw new TypeError('fm needs the bytes of a song and its instruments');
        asset.data = new Uint8Array(song.length+instruments.length);
        asset.data.set(song); asset.data.set(instruments,song.length);
        asset.split = song.length;
        total += asset.data.length;
      } else {
        if (!(source instanceof Uint8Array)) throw new TypeError('expected the bytes of a file');
        // Own a tight copy, so a shared Buffer pool never travels with it.
        asset.data = Uint8Array.from(source);
        total += asset.data.length;
      }
      asset.seconds = kind === 'synth' ? patchSeconds(asset.patch) : kind === 'sample' ? sampleOf(asset).data[0].length/sampleOf(asset).rate : kind === 'fm' ? songOf(asset).song.seconds : moduleTimeline(moduleOf(asset)).seconds;
    } catch (error) { error.message = id+': '+error.message; throw error; }
    if (!(asset.seconds > 0)) throw new Error(id+': this sound is empty');
    assets.set(id,Object.freeze(asset));
  } catch (error) { if (!onskip) throw error; onskip(id,error); }
  if (!assets.size || assets.size > limits.assets) throw new RangeError('A bank holds 1 to '+limits.assets+' sounds');
  if (total > limits.bytes) throw new RangeError('A bank holds up to '+limits.bytes/1048576+' MiB of files');
  return Object.freeze({
    get:id => assets.get(id), has:id => assets.has(id), ids:Object.freeze([...assets.keys()]), assets,
    /** Everything but the file bytes, ready for JSON. */
    describe:() => [...assets.values()].map(({data,...asset}) => ({...asset,...data && {bytes:data.length}})),
    /** The order, pattern and row a module has reached. */
    position:(id,seconds) => assets.get(id)?.kind === 'module' ? modulePosition(moduleOf(assets.get(id)),seconds) : null,
  });
}
export const isBank = value => typeof value?.describe === 'function' && value.assets instanceof Map;

// A bank is the fixed list of sounds an app may play. IDs are the only thing
// an app, a caller or the wire can name. Nothing here reads a path or a URL.
import { channels } from './mixer.js';
import { checkPatch, patchSeconds } from './synth.js';
import { sampleOf } from './sample.js';
import { songOf } from './fm/player.js';
import { moduleOf, modulePosition, moduleTimeline } from './tracker/player.js';
import { trackerBudget } from './tracker/load.js';
import { readProject, renderProject } from './tracker/project.js';

const shared = {gain:[0,4,1], pan:[-1,1,0], fadeIn:[0,30,0], fadeOut:[0,30,.03], duck:[0,1,1], room:[0,1,0], echo:[0,1,0], priority:[-100,100,0]};
const extra = {synth:['loop'], sample:['loop','raw'], module:['loop','separation'], fm:['loop','voices']};
export const limits = Object.freeze({assets:1024, metadata:1<<20, bytes:32*1024*1024, frames:1<<24, events:4096});

// Native projects are rendered once, before any session starts. Positions
// need just one activity mask per row. Keep those off the wire and out of
// the PCM asset handed to the mixer.
const projectPCM = Object.freeze({bits:16,rate:22050});
function projectRows({patterns,bpm}) {
  const masks = new Uint8Array(patterns.length*32);
  patterns.forEach((cells,pattern) => cells.forEach((note,cell) => {
    if (note !== null) masks[pattern*32+(cell>>3)] |= 1<<(cell&7);
  }));
  return seconds => {
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    const step = Math.floor(seconds*bpm/15+1e-6)%masks.length;
    const order = step>>5, row = step&31;
    const hits = Array.from({length:8},(_,lane)=>masks[step]&(1<<lane) ? lane+1 : 0);
    return {order,pattern:order,row,hits};
  };
}

/** With `onskip`, a sound that cannot be used is reported and left out, for files you did not make. */
export function defineBank(sounds, {onskip} = {}) {
  const assets = new Map(), tracks = new Map(), positions = new Map(), budget = trackerBudget();
  // Only validated ASCII fields and numbers enter a descriptor. Charge
  // expanded synth events too, since they travel in the initial handshake.
  let total = 0, metadata = 2;
  function checkSize(size) {
    if (total+size > limits.bytes) throw new RangeError('A bank holds up to '+limits.bytes/1048576+' MiB of files');
  }
  for (const [id,given] of Object.entries(sounds)) try {
    if (assets.size >= limits.assets) throw new RangeError('A bank holds 1 to '+limits.assets+' sounds');
    if (!/^[a-z][a-z0-9.-]{0,63}$/.test(id)) throw new TypeError('Sound ID '+JSON.stringify(id)+' must be lowercase letters, digits, dots and dashes');
    const kind = ['synth','sample','module','fm'].find(k => given?.[k] !== undefined);
    if (!kind) throw new TypeError(id+': give a synth, sample, module or fm');
    const asset = {id,kind}, source = given[kind];
    for (const [key,value] of Object.entries(given)) {
      if (key === kind || value === undefined) continue;
      if (key === 'channel') { if (!channels.includes(value)) throw new TypeError(id+': unknown channel '+value); }
      else if (extra[kind].includes(key)) { if (key === 'loop' && typeof value !== 'boolean') throw new TypeError(id+': loop must be true or false'); }
      else if (!Object.hasOwn(shared,key)) throw new TypeError(id+': unknown field '+key);
      asset[key] = value;
    }
    for (const [key,[low,high,fallback]] of Object.entries(shared)) {
      asset[key] ??= key === 'fadeOut' && given.loop ? .4 : fallback;
      if (!Number.isFinite(asset[key]) || asset[key] < low || asset[key] > high) throw new RangeError(id+': '+key+' must be '+low+' to '+high);
    }
    asset.channel ??= kind === 'module' || kind === 'fm' ? 'music' : 'effects';
    asset.loop ??= false;
    if (asset.separation !== undefined && !(Number.isFinite(asset.separation) && asset.separation >= 0 && asset.separation <= 1)) throw new RangeError(id+': separation must be 0 to 1');
    if (asset.voices !== undefined && asset.voices !== 9 && asset.voices !== 18) throw new RangeError(id+': voices must be 9 or 18');
    if (asset.raw && !(Number.isFinite(asset.raw.rate) && asset.raw.rate >= 1000 && asset.raw.rate <= 192000 && [8,16].includes(asset.raw.bits))) throw new TypeError(id+': raw needs a rate and 8 or 16 bits');
    try {
      if (asset.raw) asset.raw = Object.freeze({rate:asset.raw.rate,bits:asset.raw.bits});
      let project;
      if (kind === 'synth') asset.patch = checkPatch(source);
      else if (kind === 'fm') {
        // The song and its instruments travel as one file, split where noted.
        const {song, instruments} = source;
        if (!(song instanceof Uint8Array) || !(instruments instanceof Uint8Array)) throw new TypeError('fm needs the bytes of a song and its instruments');
        checkSize(song.length+instruments.length);
        asset.data = new Uint8Array(song.length+instruments.length);
        asset.data.set(song); asset.data.set(instruments,song.length);
        asset.split = song.length;
      } else {
        if (!(source instanceof Uint8Array)) throw new TypeError('expected the bytes of a file');
        checkSize(source.length);
        if (kind === 'module') project = readProject(source);
        // Own a tight copy, so a shared Buffer pool never travels with it.
        if (!project) asset.data = Uint8Array.from(source);
      }
      if (project) {
        const {seconds,patterns} = project;
        checkSize(Math.round(seconds*projectPCM.rate)*2);
        asset.kind = 'sample';
        asset.raw = projectPCM;
        asset.data = renderProject(project);
        asset.seconds = seconds;
        tracks.set(id,Object.freeze({format:'TAF-Tracker',title:'',channels:8,seconds,
          orders:patterns.length,patterns:patterns.length,instruments:8}));
        positions.set(id,projectRows(project));
      } else if (kind === 'module') {
        const module = moduleOf(asset,budget), {seconds,loopAt} = moduleTimeline(module,budget);
        asset.seconds = seconds;
        asset.loopAt = loopAt;
        const {format,title,channels,orders,patterns,instruments} = module;
        tracks.set(id,Object.freeze({format,title,channels,seconds,
          orders:orders.length,patterns:patterns.length,instruments:instruments.length-1}));
        positions.set(id,time=>modulePosition(module,time));
      } else if (kind === 'sample') {
        const {data,rate} = sampleOf(asset);
        asset.seconds = data[0].length/rate;
      } else if (kind === 'synth') asset.seconds = patchSeconds(asset.patch);
      else asset.seconds = songOf(asset).song.seconds;
    } catch (error) { error.message = id+': '+error.message; throw error; }
    if (!Number.isFinite(asset.seconds) || asset.seconds <= 0) throw new Error(id+': this sound is empty');
    const size = JSON.stringify(descriptor(asset)).length+1;
    if (metadata+size > limits.metadata) throw new RangeError('Audio bank metadata exceeds 1 MiB');
    metadata += size;
    total += asset.data?.length ?? 0;
    assets.set(id,Object.freeze(asset));
  } catch (error) {
    if (!onskip) throw error;
    tracks.delete(id);
    positions.delete(id);
    onskip(id,error);
  }
  if (!assets.size) throw new RangeError('A bank holds 1 to '+limits.assets+' sounds');
  function descriptor({data,...asset}) { return data ? {...asset,bytes:data.length} : asset; }
  return Object.freeze({
    get:id => assets.get(id), has:id => assets.has(id), ids:Object.freeze([...assets.keys()]), assets,
    /** Everything but the file bytes, ready for JSON. */
    describe:() => [...assets.values()].map(descriptor),
    /** Safe metadata without sample or pattern data. */
    trackInfo:id => tracks.get(id) ?? null,
    /** The order, pattern and row a module has reached. */
    position:(id,seconds) => positions.get(id)?.(seconds) ?? null,
  });
}
export const isBank = value => typeof value?.describe === 'function' && value.assets instanceof Map;

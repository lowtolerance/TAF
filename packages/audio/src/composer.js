// Small XM 1.04 authoring surface. No file access or audio device. The writer
// only emits note, instrument and key-off cells, with linear frequency tables.
const maxRows = 64*256, off = 97;
const pitches = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
const waves = {
  sine:t => Math.sin(t*Math.PI*2), triangle:t => 1-4*Math.abs(t-.5),
  square:t => t<.5 ? 1 : -1, saw:t => 2*t-1,
};

function fields(obj,allowed,name) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw TypeError('Expected '+name);
  for (const key of Object.keys(obj)) if (!allowed.includes(key)) throw TypeError('Unknown '+name+' field '+key);
}
function integer(value,min,max,name) {
  if (!Number.isInteger(value) || value<min || value>max) throw RangeError(name+' must be an integer from '+min+' to '+max);
  return value;
}
function label(value,max,name) {
  if (typeof value!=='string' || !value.trim() || value.length>max || /[^ -~]/.test(value))
    throw TypeError(name+' needs up to '+max+' printable ASCII characters');
  return value;
}

function pitch(text,octave=true) {
  const match = typeof text==='string' && /^([A-Ga-g])([#b]?)([0-7]?)$/.exec(text);
  if (!match || !!match[3]!==octave) throw TypeError(octave ? 'Expected a note C0 to B7, . or -' : 'Expected a pitch class without an octave');
  const n = pitches[match[1].toUpperCase()] + (match[2]==='#' ? 1 : match[2]==='b' ? -1 : 0);
  return octave ? integer(12*Number(match[3])+n+1,1,96,'XM note') : (n+12)%12;
}

function sequence(text,step,id) {
  if (typeof text!=='string' || text.length>maxRows*8) throw TypeError(id+': expected bounded note text');
  const notes=[];
  for (const [token] of text.matchAll(/[^\s|]+/g)) {
    if ((notes.length+1)*step>maxRows) throw RangeError(id+': too many rows');
    try { notes.push(token==='.' ? 0 : token==='-' ? off : pitch(token)); }
    catch (error) { throw TypeError(id+', token '+(notes.length+1)+': '+error.message); }
  }
  if (!notes.length) throw TypeError(id+': expected at least one row');
  return notes;
}

function sound(wave,sample) {
  if (sample===undefined) {
    if (wave===undefined) wave='sine';
    if (typeof wave!=='string' || !Object.hasOwn(waves,wave)) throw TypeError('Unknown waveform');
    // One cycle, tuned so A4 plays at 440 Hz to the nearest XM fine step.
    const data=Float32Array.from({length:64},(_,i)=>waves[wave](i/64));
    sample={data,rate:64*440*2**(-9/12),loop:true};
  } else {
    if (wave!==undefined) throw TypeError('Choose a sample or a waveform');
    fields(sample,['data','rate','root','loop'],'sample');
  }
  const {data,rate,root='C4',loop=false}=sample;
  if (!(data instanceof Float32Array || data instanceof Int16Array)) throw TypeError('A mono sample needs Float32Array or Int16Array data');
  integer(data.length,2,1<<20,'Sample length');
  if (!Number.isFinite(rate) || rate<1000 || rate>192000) throw RangeError('Sample rate must be 1000 to 192000 Hz');
  if (data instanceof Float32Array && !data.every(x=>x>=-1 && x<=1)) throw RangeError('Float sample values must be between -1 and 1');
  if (typeof loop!=='boolean') throw TypeError('Sample loop must be true or false');
  const units = Math.round(128*(49-pitch(root)+12*Math.log2(rate/8363)));
  const relative = integer(Math.round(units/128),-96,95,'Sample relative pitch');
  return {data,loop,relative,fine:units-relative*128};
}

function prepare(score) {
  fields(score,['title','speed','bpm','parts'],'score');
  const {title='TAF',speed=6,bpm=125,parts}=score;
  label(title,20,'Title');
  integer(speed,1,31,'Speed');
  integer(bpm,32,255,'BPM');
  if (!Array.isArray(parts) || !parts.length || parts.length>32) throw RangeError('Expected 1 to 32 parts');
  const ids=new Set(), lanes=[];
  let rows=0, frames=0;
  for (const part of parts) {
    fields(part,['id','notes','step','volume','pan','wave','sample'],'part');
    const {id,step=1,volume=32,pan=128}=part;
    label(id,22,'Part ID');
    if (ids.has(id)) throw TypeError('Duplicate part '+id);
    ids.add(id);
    integer(step,1,256,'Rows per token');
    integer(volume,0,64,'Volume');
    integer(pan,0,255,'Pan');
    const notes=sequence(part.notes,step,id), sample=sound(part.wave,part.sample);
    rows=Math.max(rows,notes.length*step);
    frames+=sample.data.length;
    if (frames>(8<<20)) throw RangeError('Score exceeds the tracker sample budget');
    lanes.push({id,step,volume,pan,notes,...sample});
  }
  if (rows*speed*2.5/bpm>3600) throw RangeError('A score cannot exceed one hour');
  return {title,speed,bpm,ids,lanes,rows,channels:lanes.length+(lanes.length%2)};
}

function selection(value,max,check) {
  if (value===undefined) return;
  if (!Array.isArray(value) || value.length>max) throw TypeError('Invalid arrangement selection');
  const set=new Set();
  for (const item of value) set.add(check(item));
  return set;
}

function write(score,arrangement,budget) {
  fields(arrangement,['include','exclude','pitches'],'arrangement');
  const {title,speed,bpm,ids,lanes,rows,channels}=score;
  const known=id=>{
    if (!ids.has(id)) throw TypeError('Unknown part in arrangement');
    return id;
  };
  const include=selection(arrangement.include,32,known), exclude=selection(arrangement.exclude,32,known);
  const mask=selection(arrangement.pitches,12,name=>pitch(name,false));
  const active=lanes.map(({id})=>(!include || include.has(id)) && !exclude?.has(id));
  budget.cells-=channels*rows;
  for (const [i,lane] of lanes.entries()) if (active[i]) budget.samples-=lane.data.length;
  if (budget.cells<0 || budget.samples<0) throw RangeError('Variants exceed the tracker bank budget');

  // Preserve the channel, instrument number and timeline of every part,
  // including muted ones. A filtered attack releases any previous note.
  const patterns=Math.ceil(rows/64);
  const bytes=336+patterns*9+channels*rows*3+lanes.reduce((sum,lane,i)=>sum+(active[i]?303+lane.data.length*2:29),0);
  const out=new Uint8Array(bytes), v=new DataView(out.buffer);
  const word=(at,n)=>v.setUint16(at,n,true), long=(at,n)=>v.setUint32(at,n,true);
  const text=(at,s)=>{for (let i=0;i<s.length;i++) out[at+i]=s.charCodeAt(i);};
  text(0,'Extended Module: ');
  text(17,title.padEnd(20));
  out[37]=26;
  text(38,'TAF Audio'.padEnd(20));
  word(58,0x104);
  long(60,276);
  [patterns,0,channels,patterns,lanes.length,1,speed,bpm].forEach((n,i)=>word(64+2*i,n));
  let at=336;
  for (let pattern=0;pattern<patterns;pattern++) {
    out[80+pattern]=pattern;
    const start=at, count=Math.min(64,rows-pattern*64);
    long(start,9);
    word(start+5,count);
    at+=9;
    for (let row=pattern*64;row<pattern*64+count;row++) for (let c=0;c<channels;c++) {
      const lane=lanes[c];
      let note=0;
      if (active[c] && row%lane.step===0) {
        const index=row/lane.step;
        note=lane.notes[index] ?? (index===lane.notes.length ? off : 0);
        if ((!row && !note) || (note && note!==off && mask && !mask.has((note-1)%12))) note=off;
      }
      out[at++]=!note ? 0x80 : note===off ? 0x81 : 0x83;
      if (note) out[at++]=note;
      if (note && note!==off) out[at++]=c+1;
    }
    word(start+7,at-start-9);
  }

  for (const [i,{id,data,volume,pan,loop,relative,fine}] of lanes.entries()) {
    text(at+4,id);
    if (!active[i]) { long(at,29); at+=29; continue; }
    long(at,263);
    word(at+27,1);
    long(at+29,40);
    at+=263;
    long(at,data.length*2);
    if (loop) long(at+8,data.length*2);
    out.set([volume,fine,16+(loop?1:0),pan,relative],at+12);
    text(at+18,id);
    at+=40;
    // XM stores signed 16-bit PCM as little-endian deltas modulo 65536.
    const floating=data instanceof Float32Array;
    let previous=0;
    for (const x of data) {
      const current=floating ? Math.max(-32768,Math.min(32767,Math.round(x*32768))) : x;
      word(at,current-previous);
      previous=current;
      at+=2;
    }
  }
  return out.slice(0,at);
}

export function composeXM(score,arrangement={}) {
  return write(prepare(score),arrangement,{cells:1<<20,samples:8<<20});
}

export function composeVariants(score,arrangements) {
  if (!arrangements || typeof arrangements!=='object' || Array.isArray(arrangements)) throw TypeError('Expected named arrangements');
  const keys=Object.keys(arrangements);
  if (!keys.length || keys.length>64) throw RangeError('Expected 1 to 64 arrangements');
  const prepared=prepare(score), budget={cells:1<<20,samples:8<<20};
  return Object.fromEntries(keys.map(id=>{
    if (!/^[a-z][a-z0-9.-]{0,63}$/.test(id)) throw TypeError('Expected a sound bank ID');
    return [id,write(prepared,arrangements[id],budget)];
  }));
}

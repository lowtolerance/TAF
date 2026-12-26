// MOD, S3M and XM files become one shape: orders, patterns of cells and
// instruments with ready-to-play samples. Effects become named operations.
const latin = (b,at,n) => String.fromCharCode(...b.subarray(at,at+n)).replace(/\0[\s\S]*$/,'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').trimEnd();
export const OFF = 255, CUT = 254;

// A small packed file can expand into many empty patterns. S3M sample
// pointers may alias the same bytes. Charge decoded work across a bank.
export function trackerBudget() {
  return {cells:1<<20, samples:8<<20, playedCells:2<<20};
}
export function charge(budget, key, count) {
  if (count > budget[key]) throw new Error('Tracker module exceeds the '+key+' budget');
  budget[key] -= count;
}

export function loadModule(bytes, budget = trackerBudget()) {
  const head = latin(bytes,0,17), tag = latin(bytes,1080,4);
  let module;
  try {
    if (head === 'Extended Module:') module = loadXm(bytes,budget);
    else if (latin(bytes,44,4) === 'SCRM') module = loadS3m(bytes,budget);
    else if (modChannels(tag)) module = loadMod(bytes,modChannels(tag),budget);
  } catch (error) {
    if (error instanceof RangeError) throw new Error('This module is cut short or damaged');
    throw error;
  }
  if (!module) throw new Error('Not a MOD, S3M or XM module');
  if (!module.orders.length) throw new Error('This module has no song');
  return module;
}
function modChannels(tag) {
  if (['M.K.','M!K!','FLT4','4CHN','M&K!'].includes(tag)) return 4;
  if (['CD81','OKTA','OCTA'].includes(tag)) return 8;
  const m = /^(\d)CHN$|^(\d\d)C[HN]$/.exec(tag), n = m && Number(m[1] ?? m[2]);
  return n >= 1 && n <= 32 ? n : 0;
}

// A ping-pong loop is unrolled and the start of the loop is copied past its
// end, so the inner loop of the player only ever reads forward.
function prepare(pcm, start, length, mode) {
  let end = Math.min(pcm.length,start+length);
  if (!mode || start < 0 || end-start < 1) { start = end = 0; mode = 0; }
  let data;
  if (mode === 2) {
    const span = end-start;
    data = new Float32Array(end+span+4);
    data.set(pcm.subarray(0,end),1);
    for (let i = 0; i < span; i++) data[end+1+i] = pcm[end-1-i];
    end += span;
  } else { data = new Float32Array((mode ? end : pcm.length)+4); data.set(pcm.subarray(0,mode ? end : pcm.length),1); }
  data[0] = data[1];
  if (mode) for (let i = 0; i < 3; i++) data[end+1+i] = data[start+1+i%(end-start)];
  return {data, length:mode ? end : pcm.length, loop:mode ? start : -1, end};
}
const pcm8 = (b,at,n,signed) => { const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = (signed ? b[at+i]<<24>>24 : b[at+i]-128)/128 || 0; return out; };

function loadMod(b, count, budget) {
  const word = at => b[at]<<8|b[at+1], instruments = [null];
  if (b[950] > 128) throw new Error('This MOD has too many orders');
  const orders = [...b.subarray(952,952+b[950])];
  const patterns = Math.max(...b.subarray(952,1080))+1;
  let at = 1084+patterns*64*count*4, inRange = count === 4;
  if (at > b.length) throw new RangeError();
  charge(budget,'cells',patterns*64*count);
  for (let i = 0; i < 31; i++) {
    const h = 20+i*30, size = word(h+22)*2, start = word(h+26)*2, loop = word(h+28)*2;
    if (at+size > b.length) throw new RangeError();
    charge(budget,'samples',size);
    const fine = b[h+24]<<28>>28;
    const sample = {...prepare(pcm8(b,at,size,true),start,loop,loop > 2 ? 1 : 0),name:latin(b,h,22),volume:Math.min(64,b[h+25]),pan:null,fine,relative:0};
    instruments.push({name:sample.name,map:null,samples:[sample]});
    at += size;
  }
  const list = [];
  for (let p = 0, q = 1084; p < patterns; p++) {
    const rows = [];
    for (let r = 0; r < 64; r++) {
      const row = [];
      for (let c = 0; c < count; c++, q += 4) {
        const period = (b[q]&15)<<8|b[q+1], inst = (b[q]&0xf0)|b[q+2]>>4, fx = b[q+2]&15, arg = b[q+3];
        if (period && (period < 113 || period > 856)) inRange = false;
        row.push(cell(0,inst,-1,...extended(fx,arg,true),period));
      }
      rows.push(row);
    }
    list.push(rows);
  }
  const restart = b[951] < orders.length ? b[951] : 0;
  return {format:'MOD', title:latin(b,0,20), channels:count, orders, patterns:list, instruments, restart, speed:6, tempo:125, global:64, mix:.5,
    pans:Array.from({length:count},(_,i) => [0,3].includes(i%4) ? 0 : 255), limits:inRange, tuning:'mod'};
}
const cell = (note, inst, vol, fx, arg, period = 0, vfx = '', varg = 0) =>
  note || inst || vol >= 0 || fx || period || vfx ? {note,inst,vol,fx,arg,period,vfx,varg} : null;

const plain = ['arp','up','down','tone','vib','toneVol','vibVol','trem','pan','offset','volSlide','jump','vol','break'];
const special = ['','fineUp','fineDown','','vibWave','finetune','loop','tremWave','pan16','retrig','fineVolUp','fineVolDown','cut','delay','patternDelay',''];
function extended(fx, arg, mod) {
  if (fx < 14) return fx || arg ? [plain[fx],arg] : ['',0];
  if (fx === 14) return [special[arg>>4],arg&15];
  if (fx === 15) return arg ? [arg < 32 ? 'speed' : 'tempo',arg] : ['',0];
  if (mod) return ['',0];
  const more = {16:'global',17:'globalSlide',20:'keyOff',21:'envelope',25:'panSlide',27:'multi',29:'tremor'}[fx];
  if (more) return [more,arg];
  if (fx === 33 && arg>>4 === 1) return ['xfineUp',arg&15];
  if (fx === 33 && arg>>4 === 2) return ['xfineDown',arg&15];
  return ['',0];
}

function loadXm(b, budget) {
  const v = new DataView(b.buffer,b.byteOffset,b.byteLength), u16 = at => v.getUint16(at,true), u32 = at => v.getUint32(at,true);
  if (u16(58) < 0x104) throw new Error('This XM is older than version 1.04');
  const count = u16(68), linear = (u16(74)&1) === 1, total = u16(70), instrumentCount = u16(72);
  if (count < 1 || count > 64 || total > 256 || instrumentCount > 256) throw new Error('This XM has an invalid header');
  let at = 60+u32(60);
  const speed = u16(76) || 6, tempo = u16(78) || 125, orderCount = u16(64);
  if (orderCount > 256 || at < 80+orderCount || at > b.length || speed > 255 || tempo < 32 || tempo > 255)
    throw new Error('This XM has an invalid header');
  const patterns = [];
  for (let p = 0; p < total; p++) {
    const rows = u16(at+5), size = u16(at+7), header = u32(at);
    if (header < 9 || rows < 1 || rows > 1024) throw new Error('This XM has an invalid pattern');
    let q = at+header;
    at = q+size;
    if (at > b.length) throw new RangeError();
    charge(budget,'cells',rows*count);
    patterns.push(Array.from({length:rows},() => Array.from({length:count},() => {
      if (!size) return null;
      let mask = v.getUint8(q++), note = 0, inst = 0, vol = 0, fx = 0, arg = 0;
      if (!(mask&128)) { note = mask; mask = 30; }
      if (mask&1) note = v.getUint8(q++);
      if (mask&2) inst = v.getUint8(q++);
      if (mask&4) vol = v.getUint8(q++);
      if (mask&8) fx = v.getUint8(q++);
      if (mask&16) arg = v.getUint8(q++);
      if (q > at) throw new Error('This XM pattern is cut short');
      const x = vol&15, op = {6:'volDown',7:'volUp',8:'fineVolDown',9:'fineVolUp',10:'vibSpeed',11:'vib',12:'pan16',13:'panLeft',14:'panRight',15:'tone'}[vol>>4] ?? '';
      return cell(note === 97 ? OFF : note > 97 ? 0 : note,inst,vol >= 16 && vol <= 80 ? vol-16 : -1,...extended(fx,arg),0,op,op === 'tone' ? x*16 : x);
    })));
  }
  const empty = Array.from({length:64},() => new Array(count).fill(null));
  const orders = [...b.subarray(80,80+orderCount)].map(n => { if (!patterns[n]) patterns[n] = empty; return n; });
  const instruments = [null];
  for (let i = 0; i < instrumentCount; i++) {
    const base = at, size = u32(at), n = size >= 29 ? u16(at+27) : 0, inst = {name:latin(b,at+4,22),map:null,samples:[]};
    if (size < 29 || at+size > b.length || n > 32 || (n && size < 241)) throw new Error('This XM has an invalid instrument');
    at += size;
    if (n) {
      const headers = u32(base+29), points = (from,k) => Array.from({length:Math.min(12,k)},(_,j) => [u16(from+j*4),Math.min(64,u16(from+j*4+2))]);
      if (headers < 40 || at+headers*n > b.length) throw new Error('This XM has invalid sample headers');
      const envelope = (from,k,o) => { const type = b[base+o+(o === 227 ? 6 : 4)]; const list = points(from,k);
        return type&1 && list.length ? {points:list,sustain:type&2 ? b[base+o] : -1,loop:type&4 && b[base+o+1] < b[base+o+2] ? [b[base+o+1],b[base+o+2]] : null} : null; };
      inst.map = b.slice(base+33,base+129);
      inst.volume = envelope(base+129,b[base+225],227);
      inst.panning = envelope(base+177,b[base+226],230);
      inst.vibrato = {type:b[base+235],sweep:b[base+236],depth:b[base+237],rate:b[base+238]};
      inst.fadeout = u16(base+239);
      const list = Array.from({length:n},(_,k) => { const h = at+k*headers;
        return {size:u32(h),start:u32(h+4),span:u32(h+8),volume:Math.min(64,b[h+12]),fine:v.getInt8(h+13),type:b[h+14],pan:b[h+15],relative:v.getInt8(h+16),name:latin(b,h+18,22)}; });
      at += n*headers;
      for (const s of list) {
        const unit = s.type&16 ? 2 : 1, k = s.size/unit;
        if (!Number.isInteger(k) || at+s.size > b.length) throw new RangeError();
        charge(budget,'samples',s.type&2 ? 2*k : k);
        const pcm = new Float32Array(k);
        for (let j = 0, old = 0; j < k; j++) {
          old = unit === 2 ? (old+u16(at+j*2))<<16>>16 : (old+b[at+j])<<24>>24;
          pcm[j] = old/(unit === 2 ? 32768 : 128);
        }
        at += s.size;
        inst.samples.push({...prepare(pcm,s.start/unit|0,s.span/unit|0,Math.min(2,s.type&3)),name:s.name,volume:s.volume,pan:s.pan,fine:s.fine,relative:s.relative});
      }
    }
    instruments.push(inst);
  }
  return {format:'XM', title:latin(b,17,20), channels:count, orders, patterns, instruments, restart:u16(66) < orders.length ? u16(66) : 0,
    speed, tempo, global:64, mix:.5, pans:new Array(count).fill(128), limits:false, tuning:linear ? 'linear' : 'amiga'};
}

function loadS3m(b, budget) {
  const v = new DataView(b.buffer,b.byteOffset,b.byteLength), u16 = at => v.getUint16(at,true), u32 = at => v.getUint32(at,true);
  const count = u16(32), instrumentCount = u16(34), patternCount = u16(36), unsigned = u16(42) === 2;
  const lists = 96+count, map = new Array(32).fill(-1), pans = [], stereo = b[51]&128;
  if (count > 256 || instrumentCount > 255 || patternCount > 256 || lists+(instrumentCount+patternCount)*2 > b.length)
    throw new Error('This S3M has an invalid header');
  for (let i = 0; i < 32; i++) if (b[64+i] < 16) {
    map[i] = pans.length;
    pans.push(stereo ? b[64+i] < 8 ? 0x30 : 0xc0 : 128);
  }
  if (!pans.length) throw new Error('This S3M has no sampled channels');
  if (b[53] === 252) for (let i = 0; i < 32; i++) {
    const p = b[lists+(instrumentCount+patternCount)*2+i];
    if (map[i] >= 0 && p&32) pans[map[i]] = (p&15)*17;
  }
  const orders = [...b.subarray(96,96+count)], end = orders.indexOf(255), instruments = [null];
  if (end >= 0) orders.length = end;
  for (let i = 0; i < instrumentCount; i++) {
    const h = u16(lists+i*2)*16, name = latin(b,h+48,28);
    if (h+80 > b.length) throw new RangeError();
    if (!h || b[h] !== 1) { instruments.push({name,map:null,samples:[]}); continue; }
    if (b[h+30]) throw new Error('Packed S3M samples are not supported');
    const at = (b[h+13]<<16|u16(h+14))*16, wide = Boolean(b[h+31]&4), n = u32(h+16);
    if (at+n*(wide ? 2 : 1) > b.length) throw new RangeError();
    charge(budget,'samples',n);
    const pcm = wide ? Float32Array.from({length:n},(_,j) => (unsigned ? u16(at+j*2)-32768 : v.getInt16(at+j*2,true))/32768) : pcm8(b,at,n,!unsigned);
    const start = u32(h+20), stop = u32(h+24);
    instruments.push({name,map:null,samples:[{...prepare(pcm,start,stop-start,b[h+31]&1),name,volume:Math.min(64,b[h+28]),pan:null,fine:0,relative:12*Math.log2((u32(h+32) || 8363)/8363)}]});
  }
  charge(budget,'cells',patternCount*64*pans.length);
  const patterns = Array.from({length:patternCount},(_,p) => {
    const rows = Array.from({length:64},() => new Array(pans.length).fill(null));
    let at = u16(lists+(instrumentCount+p)*2)*16;
    if (!at) return rows;
    // Writers disagree about including the length word in the size.
    const end = at+2+u16(at);
    at += 2;
    for (let r = 0; r < 64;) {
      if (at >= end) throw new Error('This S3M pattern is cut short');
      const what = v.getUint8(at++);
      if (!what) { r++; continue; }
      let note = 0, inst = 0, vol = -1, fx = 0, arg = 0;
      if (what&32) { const n = v.getUint8(at++); inst = v.getUint8(at++); note = n === 254 ? CUT : n === 255 ? 0 : (n>>4)*12+(n&15)+1; }
      if (what&64) { vol = v.getUint8(at++); if (vol > 64) vol = -1; }
      if (what&128) { fx = v.getUint8(at++); arg = v.getUint8(at++); }
      const c = map[what&31];
      if (c >= 0) rows[r][c] = cell(note,inst,vol,...s3mEffect(fx,arg));
    }
    return rows;
  });
  const empty = Array.from({length:64},() => new Array(pans.length).fill(null));
  for (const n of orders) if (n < 254 && !patterns[n]) patterns[n] = empty;
  return {format:'S3M', title:latin(b,0,28), channels:pans.length, orders:orders.filter(n => n < 254), patterns, instruments, restart:0,
    speed:b[49] || 6, tempo:b[50] >= 32 ? b[50] : 125, global:Math.min(64,b[48]), mix:.5, pans, limits:false, tuning:'amiga', fast:Boolean(u16(38)&64) || u16(40) === 0x1300};
}
const letters = {A:'speed',B:'jump',C:'break',D:'sVol',E:'sDown',F:'sUp',G:'tone',H:'vib',I:'sTremor',J:'sArp',K:'sVibVol',L:'sToneVol',O:'offset',Q:'sMulti',R:'trem',S:'sSpecial',T:'tempo',U:'fineVib',V:'global',X:'panX'};
const s3mEffect = (fx, arg) => fx ? [letters[String.fromCharCode(64+fx)] ?? '',arg] : ['',0];
export const s3mSpecial = ['','','finetune','vibWave','tremWave','','','','pan16','','','loop','cut','delay','patternDelay',''];

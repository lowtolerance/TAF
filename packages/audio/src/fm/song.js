// MUS (Doom), standard MIDI and SCI0 songs become one list of timed events.
// Instrument banks from the same games become one list of FM voices.
const text = (b,at,n) => String.fromCharCode(...b.subarray(at,at+n));
const damaged = () => new Error('This song is cut short or damaged');
const LIMIT = 500000;

export function loadSong(b) {
  let song;
  if (text(b,0,4) === 'MUS\x1a') song = mus(b);
  else if (text(b,0,4) === 'MThd') song = midi(b);
  else if (b.length > 34 && b[0] === 0x84 && b[1] === 0) song = sci(b.subarray(2));
  else if (b.length > 34 && b[0] === 0) song = sci(b);
  else throw new Error('Not a MUS, MIDI or SCI0 song');
  if (!song.events.some(e => e.type === 'on')) throw new Error('This song has no notes');
  if (!(song.seconds > 0)) throw damaged();
  return song;
}
const reader = b => { let at = 0; return {
  get at() { return at; }, set at(n) { at = n; }, get more() { return at < b.length; },
  byte() { if (at >= b.length) throw damaged(); return b[at++]; },
  number() { let n = 0; for (let i = 0; i < 4; i++) { const x = this.byte(); n = n*128+(x&127); if (!(x&128)) return n; } throw damaged(); },
}; };

function mus(b) {
  const r = reader(b), events = [], level = new Array(16).fill(100);
  r.at = b[6]|b[7]<<8;
  let ticks = 0;
  for (let count = 0; count < LIMIT; count++) {
    const what = r.byte(), ch = what&15, seconds = ticks/140, add = (type,a = 0,b = 0) => events.push({at:seconds,type,ch,a,b,drum:ch === 15});
    switch (what>>4&7) {
      case 0: add('off',r.byte()&127); break;
      case 1: { const n = r.byte(); if (n&128) level[ch] = r.byte()&127; add('on',n&127,level[ch]); break; }
      case 2: add('bend',(r.byte()-128)/64); break;
      case 3: { const n = r.byte(); if (n === 10 || n === 11) add('silence'); else if (n === 14) add('reset'); break; }
      case 4: { const n = r.byte(), v = r.byte()&127; if (n === 0) add('program',v); else if (n === 3) add('volume',v); else if (n === 8) add('hold',v); break; }
      case 5: break;
      case 6: return {format:'MUS',events,seconds:ticks/140,loopAt:0};
      default: throw damaged();
    }
    if (what&128) ticks += r.number();
  }
  throw damaged();
}

function midi(b) {
  const v = new DataView(b.buffer,b.byteOffset,b.byteLength);
  if (b.length < 14) throw damaged();
  const count = v.getUint16(10), division = v.getUint16(12), raw = [];
  if (division&0x8000 || !division) throw new Error('SMPTE-timed MIDI is not supported');
  let at = 8+v.getUint32(4), last = 0;
  for (let t = 0; t < count && at+8 <= b.length; t++) {
    const size = v.getUint32(at+4), track = b.subarray(at+8,at+8+size), r = reader(track), kind = text(b,at,4);
    at += 8+size;
    if (kind !== 'MTrk') { t--; continue; }
    let ticks = 0, status = 0;
    while (r.more) {
      ticks += r.number();
      let x = r.byte();
      if (x < 128) { if (!status) throw damaged(); r.at--; x = status; }
      if (x === 0xff) {
        const type = r.byte(), n = r.number();
        if (type === 0x51 && n === 3) raw.push({ticks,type:'tempo',a:r.byte()<<16|r.byte()<<8|r.byte()});
        else { if (/^loopstart$/i.test(text(track,r.at,Math.min(n,12)))) raw.push({ticks,type:'mark'}); r.at += n; }
        if (type === 0x2f) break;
        continue;
      }
      if (x === 0xf0 || x === 0xf7) { r.at += r.number(); continue; }
      if (x > 0xf0) throw damaged();
      status = x;
      const ch = x&15, a = r.byte()&127, second = (x>>4 === 12 || x>>4 === 13) ? 0 : r.byte()&127, add = (type,p = a,q = second) => raw.push({ticks,type,ch,a:p,b:q,drum:ch === 9});
      if (x>>4 === 9 && second) add('on'); else if (x>>4 === 9 || x>>4 === 8) add('off');
      else if (x>>4 === 12) add('program'); else if (x>>4 === 14) add('bend',((second<<7|a)-8192)/4096,0);
      else if (x>>4 === 11) {
        if (a === 7) add('volume',second); else if (a === 11) add('expression',second); else if (a === 64) add('hold',second);
        else if (a === 111) raw.push({ticks,type:'mark'}); else if (a === 120 || a === 123) add('silence'); else if (a === 121) add('reset');
      }
      if (raw.length > LIMIT) throw damaged();
    }
    last = Math.max(last,ticks);
  }
  raw.sort((x,y) => x.ticks-y.ticks);           // stable, so a track keeps its order
  let tempo = 500000, from = 0, seconds = 0, loopAt = 0;
  const events = [], time = ticks => seconds+(ticks-from)/division*tempo/1e6;
  for (const {ticks,...e} of raw) {
    if (e.type === 'tempo') { seconds = time(ticks); from = ticks; tempo = e.a || 500000; }
    else if (e.type === 'mark') loopAt = time(ticks);
    else events.push({at:time(ticks),...e});
  }
  return {format:'MIDI',events,seconds:time(last),loopAt};
}

// Each SCI0 channel says which sound cards should play it. Bit 2 is AdLib.
function sci(b) {
  const r = reader(b), events = [], plays = Array.from({length:16},(_,i) => i !== 15 && (b[2+i*2]&4) !== 0);
  r.at = 33;
  let ticks = 0, status = 0, loopAt = 0;
  for (let count = 0; count < LIMIT; count++) {
    let wait; while ((wait = r.byte()) === 0xf8) ticks += 240;
    ticks += wait;
    let x = r.byte();
    if (x < 128) { if (!status) throw damaged(); r.at--; x = status; }
    if (x === 0xfc) return {format:'SCI0',events,seconds:ticks/60,loopAt};
    if (x === 0xf0) { while (r.byte() !== 0xf7); continue; }
    if (x > 0xf0) throw damaged();
    status = x;
    const kind = x>>4, ch = x&15, a = r.byte(), second = kind === 12 || kind === 13 ? 0 : r.byte();
    if (x === 0xcf) { if (a === 127) loopAt = ticks/60; continue; }
    if (!plays[ch]) continue;
    const add = (type,p = a,q = second) => events.push({at:ticks/60,type,ch,a:p,b:q,drum:false});
    if (kind === 9 && second) add('on'); else if (kind === 9 || kind === 8) add('off');
    else if (kind === 12) add('program'); else if (kind === 14) add('bend',((second<<7|a)-8192)/4096,0);
    else if (kind === 11) { if (a === 7) add('volume',second); else if (a === 64) add('hold',second); else if (a === 123) add('silence'); }
  }
  throw damaged();
}

// --- Instruments -------------------------------------------------------
// A voice: {mod, car, link, offset}. Each operator holds the bytes for the
// 20, 40, 60, 80 and E0 registers.
export function loadInstruments(b) {
  if (text(b,0,8) === '#OPL_II#') return genmidi(b);
  const s = b[0] === 0x89 && b[1] === 0 ? b.subarray(2) : b;
  if (s.length === 1344 || s.length === 2690 || s.length === 5382) return sciPatch(s);
  throw new Error('Not a GENMIDI lump or an SCI0 AdLib patch');
}
function genmidi(b) {
  if (b.length < 8+175*36) throw new Error('This GENMIDI lump is cut short');
  const op = at => ({mode:b[at],speed:b[at+1],hold:b[at+2],form:b[at+3]&3,level:(b[at+4]&0xc0)|(b[at+5]&63)});
  const voice = at => ({mod:op(at),car:op(at+7),link:b[at+6]&15,offset:(b[at+14]|b[at+15]<<8)<<16>>16});
  const all = Array.from({length:175},(_,i) => {
    const at = 8+i*36, flags = b[at]|b[at+1]<<8;
    return {fixed:flags&1 ? b[at+3] : -1,voices:flags&4 ? [voice(at+4),voice(at+20)] : [voice(at+4)],fine:(b[at+2]-128)/64};
  });
  return {kind:'GENMIDI',find:(program,drum,note) => drum ? note >= 35 && note <= 81 ? all[128+note-35] : null : all[program]};
}
function sciPatch(b) {
  const list = [], bit = (x,n) => x ? 1<<n : 0;
  for (let at = 0; at+28 <= b.length && list.length < 190; at += 28) {
    if (at === 1344 && b[at] === 0xab && b[at+1] === 0xcd) at += 2;
    const op = (o,form) => ({mode:bit(b[o+9],7)|bit(b[o+10],6)|bit(b[o+5],5)|bit(b[o+11],4)|(b[o+1]&15),level:(b[o]&3)<<6|(b[o+8]&63),
      speed:(b[o+3]&15)<<4|(b[o+6]&15),hold:(b[o+4]&15)<<4|(b[o+7]&15),form:form&3});
    list.push({fixed:-1,fine:0,voices:[{mod:op(at,b[at+26]),car:op(at+13,b[at+27]),link:(b[at+2]&7)<<1|(b[at+12] ? 0 : 1),offset:0}]});
  }
  return {kind:'SCI0',find:program => list[program] ?? null};
}

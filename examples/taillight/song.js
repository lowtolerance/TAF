// Song data, packing, editing helpers and the bundled track.
import { CHANNELS, KINDS, KNOBS, OFF } from './engine.js';

export const ROWS = 64;
export const EFFECTS = 'HBVMNRDX';
export const EFFECT_HELP = {
  H:'Hammer-on: slide to the note without a new pluck. Higher is slower',
  B:'Bend up by quarter tones. B2 is a semitone, B4 a full step',
  V:'Vibrato depth', M:'Palm mute. MF is tightest', N:'Natural harmonic',
  R:'Tremolo pick: R2 plucks twice in the row', D:'Delay the note by sixteenths of a row',
  X:'Choke the note after sixteenths of a row',
};
const NAMES = ['C-','C#','D-','D#','E-','F-','F#','G-','G#','A-','A#','B-'];
export const noteName = n => !n ? '···' : n === OFF ? '===' : NAMES[n%12]+(Math.floor(n/12)-1);

export const blankPattern = (rows = ROWS) => ({rows, tracks:Array.from({length:CHANNELS},() => new Array(rows).fill(null))});
export const cell = (n=0,i=0,v=null,f='',a=0) => ({n,i,v,f,a});
export const isBlank = c => !c || (!c.n && !c.i && c.v === null && !c.f);

const inst = (name,kind,decay,bright,pick,drive,level,pan,echo,room) =>
  ({name,kind,decay,bright,pick,drive,level,pan,echo,room});

export function pack(song) {
  return {format:'taillight/1', title:song.title, bpm:song.bpm, channels:song.channels, insts:song.insts, order:song.order,
    patterns:song.patterns.map(p => ({rows:p.rows, tracks:p.tracks.map(t => t.flatMap((c,r) =>
      isBlank(c) ? [] : [[r,c.n,c.i,c.v,c.f,c.a]]))}))};
}

// Saved songs are untrusted input. Rebuild every field inside its range.
export function unpack(data) {
  if (data?.format !== 'taillight/1') throw new Error('Not a Taillight song');
  const int = (v,lo,hi,or) => Number.isInteger(v) && v >= lo && v <= hi ? v : or;
  const text = (v,max,or) => typeof v === 'string' ? [...v].slice(0,max).join('') : or;
  const list = (v,max) => Array.isArray(v) ? v.slice(0,max) : [];
  const patterns = list(data.patterns,64).map(p => {
    const out = blankPattern(int(p?.rows,16,64,ROWS));
    list(p?.tracks,CHANNELS).forEach((t,ch) => {
      for (const c of list(t,64)) {
        if (!Array.isArray(c) || int(c[0],0,out.rows-1,-1) < 0) continue;
        const f = typeof c[4] === 'string' && c[4].length === 1 && EFFECTS.includes(c[4]) ? c[4] : '';
        out.tracks[ch][c[0]] = cell(int(c[1],0,108,0),int(c[2],0,9,0),int(c[3],0,15,null),f,int(c[5],0,15,0));
      }
    });
    return out;
  });
  if (!patterns.length) patterns.push(blankPattern());
  const order = list(data.order,99).map(o => ({p:int(o?.p,0,patterns.length-1,0), name:text(o?.name,14,'Section'), sky:int(o?.sky,0,4,0)}));
  const base = demo();
  return {
    title:text(data.title,40,'Untitled'), bpm:int(data.bpm,40,240,120),
    channels:base.channels.map((name,i) => text(data.channels?.[i],5,name)),
    insts:base.insts.map((def,i) => {
      const src = data.insts?.[i] ?? def, out = {name:text(src.name,14,def.name), kind:KINDS.includes(src.kind) ? src.kind : def.kind};
      for (const [k] of KNOBS) out[k] = Number.isFinite(src[k]) ? Math.max(0,Math.min(1,src[k])) : def[k];
      return out;
    }),
    order:order.length ? order : [{p:0,name:'Section',sky:0}], patterns,
  };
}

// "Overpass Lights". Three fretting-hand strings keep a 3-3-2 picking figure
// ringing across changing bass notes. Everything else rides on that.
export function demo() {
  const BASS=0, LOW=1, MID=2, HIGH=3, LEAD=4, WALL=5, KICK=6, SNARE=7;
  const song = {
    title:'Overpass Lights', bpm:126,
    channels:['BASS','STR 4','STR 2','STR 1','LEAD','WALL','KICK','SN/HH'],
    insts:[
      inst('Low string','pluck',.50,.42,.22,.22,.50,.50,.00,.10),
      inst('Finger L',  'pluck',.62,.62,.30,.00,.78,.28,.22,.42),
      inst('Finger R',  'pluck',.60,.72,.18,.00,.76,.72,.26,.42),
      inst('Chime',     'pluck',.80,.86,.34,.00,.95,.58,.60,.62),
      inst('Wall',      'pluck',.55,.62,.20,.62,.32,.40,.34,.62),
      inst('Swell',     'bow',  .50,.34,.70,.18,.44,.50,.40,.80),
      inst('Kick',      'kick', .42,.40,.50,.30,.74,.50,.00,.06),
      inst('Snare',     'snare',.55,.55,.50,.00,.80,.52,.04,.40),
      inst('Hat',       'hat',  .40,.66,.50,.00,.36,.64,.00,.12),
    ],
    order:[], patterns:[],
  };
  // bass, low, mid, high, passing tone on the top string
  const D=[38,57,62,66,69], Bm=[35,57,62,66,64], G=[31,59,62,66,67], A=[33,57,61,64,69],
        DF=[30,57,62,69,66], Em=[28,55,59,66,64];
  const verse = [D,Bm,G,A], chorus = [G,DF,Bm,A], rest = [Em,G,Bm,A];
  const add = make => { const p = blankPattern(); make((ch,r,...c) => { p.tracks[ch][r] = cell(...c); }); return song.patterns.push(p)-1; };

  const picking = (put,chords,loud,from=0) => chords.forEach((c,bar) => {
    const soft = r => Math.min(15,Math.max(3,loud+(r%16 === 0 ? 3 : r%8 === 6 ? 1 : 0)+((r*7+bar*3)%3)-1));
    const at = (ch,i,n,s,f,a) => { const r = bar*16+s; if (r >= from) put(ch,r,n,i,soft(r),f,a); };
    for (const s of [0,6,12]) at(LOW,2,c[1],s);
    for (const s of [2,5,8,11,14]) at(MID,3,c[2],s);
    for (const s of [3,7,9,13]) at(HIGH,2,c[3],s);
    at(HIGH,2,c[4],15,'H',2);
  });
  const pulse = (put,chords,loud,mute) => chords.forEach((c,bar) => {
    for (let s = 0; s < 16; s += 2) {
      const push = s === 6 || s === 12, up = s === 14 ? 12 : 0;
      put(BASS,bar*16+s,c[0]+up,1,Math.min(15,loud+(s === 0 ? 3 : push ? 2 : 0)),mute ? 'M' : '',mute ? 9 : 0);
    }
  });
  const kick = (put,steps,loud) => { for (let bar = 0; bar < 4; bar++) for (const s of steps) put(KICK,bar*16+s,38,7,s ? loud-1 : loud); };
  const beat = (put,loud,ride) => {
    for (let r = 0; r < 64; r += 2) put(SNARE,r,ride && r%4 === 2 ? 66 : 60,9,r%4 ? loud-1 : loud-4);
    for (let r = 4; r < 64; r += 8) put(SNARE,r,60,8,loud+2);
    put(SNARE,55,60,8,loud-6); put(SNARE,62,60,8,loud-3); put(SNARE,63,62,8,loud-1);
  };
  const line = (put,ch,i,notes) => { for (const [r,n,v,f,a] of notes) put(ch,r,n,i,v,f,a); };

  const onramp = add(put => { picking(put,verse,6); line(put,BASS,1,[[32,31,7],[48,33,8]]); });
  const merge = add(put => { picking(put,verse,8); pulse(put,verse,7,true); kick(put,[0,8],9);
    line(put,LEAD,4,[[0,81,8,'N'],[22,78,7,'N'],[32,79,8,'N'],[54,76,9,'N']]); });
  const cruise = add(put => { picking(put,verse,9); pulse(put,verse,9,false); kick(put,[0,6,10],12); beat(put,9,false);
    line(put,LEAD,4,[[0,69,11],[6,74,10],[8,76,10,'H',3],[14,78,11],[24,76,8],[28,74,9],
      [32,71,11],[38,74,10],[40,76,10,'H',3],[48,73,11],[54,76,12,'V',5],[60,69,8]]); });
  const over = add(put => { picking(put,chorus,10); pulse(put,chorus,12,false); kick(put,[0,3,6,10],14); beat(put,12,true);
    const top = [78,78,81,78,  78,76,74,76,  74,74,78,81,  76,76,73,76];
    for (let r = 0; r < 64; r++) put(WALL,r,top[r>>2],5,r%4 ? 9 : 12,'R',2);
    line(put,LEAD,4,[[0,83,13],[6,81,12],[12,78,12],[16,86,14],[22,85,12],[28,81,12],
      [32,83,14],[38,81,12],[44,78,13],[48,81,14],[52,83,12,'H',4],[56,81,12,'H',4],[60,76,12]]); });
  const stop = add(put => {
    rest.forEach((c,bar) => {
      put(WALL,bar*16,c[3]-12+(bar === 1 ? 0 : 0),6,9);
      put(BASS,bar*16,c[0]+12,1,8);
      line(put,LOW,2,[[bar*16+0,c[1],8],[bar*16+10,c[1],5]]);
      line(put,MID,3,[[bar*16+3,c[2],7],[bar*16+12,c[2],5]]);
      line(put,HIGH,2,[[bar*16+6,c[3],8],[bar*16+8,c[4],6,'H',5]]);
    });
    line(put,LEAD,4,[[8,83,8,'N'],[20,86,7,'N'],[30,81,8,'N'],[40,78,9,'N'],[52,76,10],[56,78,9,'H',6],[60,76,8,'H',6]]);
  });
  const climb = add(put => { picking(put,rest,9); pulse(put,rest,9,true);
    for (let bar = 0; bar < 4; bar++) for (const s of bar < 2 ? [0,8] : [0,4,8,12]) put(KICK,bar*16+s,38,7,9+bar);
    for (let r = 16; r < 64; r += r < 32 ? 4 : r < 48 ? 2 : 1) put(SNARE,r,60,8,3+Math.floor((r-16)/4.4),r >= 56 ? 'R' : '',r >= 56 ? 2 : 0);
    for (let r = 32; r < 64; r++) put(WALL,r,r < 48 ? 71 : 73,5,3+Math.floor((r-32)/3.2),'R',2);
    line(put,LEAD,4,[[0,71,9],[12,74,9],[16,74,10],[28,76,10],[32,78,11],[44,76,11],[48,81,13,'B',2],[56,85,14,'V',6]]); });
  const open = add(put => { picking(put,chorus,11); pulse(put,chorus,13,false); kick(put,[0,4,8,12],14); beat(put,12,true);
    const top = [83,83,81,78,  81,81,78,86,  86,86,83,78,  81,81,85,88];
    for (let r = 0; r < 64; r++) put(WALL,r,top[r>>2],5,r%4 ? 10 : 13,'R',2);
    line(put,LEAD,4,[[0,86,14],[8,83,12],[14,85,12,'H',3],[16,86,14],[24,81,12],[30,83,12,'H',3],
      [32,90,14],[40,86,12],[48,88,14],[56,85,14,'B',2]]); });
  const exit = add(put => { picking(put,[D,Bm,G],7); put(BASS,0,38,1,12); put(BASS,16,35,1,10); put(BASS,32,31,1,9);
    put(WALL,0,66,6,8); put(WALL,32,62,6,6);
    line(put,BASS,1,[[48,38,9]]); line(put,LOW,2,[[48,57,8]]); line(put,MID,3,[[49,62,7]]); line(put,HIGH,2,[[50,66,7]]);
    line(put,LEAD,4,[[0,81,9,'N'],[32,83,8,'N'],[52,86,7,'N']]); });
  song.order = [[onramp,'On-ramp',0],[merge,'Merge',0],[cruise,'Cruise',1],[over,'Overpass',2],[cruise,'Cruise',1],
    [stop,'Rest stop',3],[climb,'Climb',3],[over,'Overpass',2],[open,'Open road',4],[exit,'Exit',4]]
    .map(([p,name,sky]) => ({p,name,sky}));
  return song;
}

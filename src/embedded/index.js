// Device capabilities for the Studio simulator and tethered cell hosts.
// Geometry is in physical pixels. Incomplete cells at the edges are unused.
import {classicColor,PALETTE16} from '../term/caps.js';
import {encodeCP437,decodeCP437} from '../term/cp437.js';
import {BOLD,REVERSE} from '../term/screen.js';

const keys = Object.freeze({
  up:'up', down:'down', left:'left', right:'right', select:'enter', back:'escape',
  next:'tab', previous:'backtab', cw:'down', ccw:'up',
});
const buttons = Object.freeze(Object.keys(keys));
const minimal = Object.freeze(['up','down','select','back']);

function profile(id,label,width,height,cellWidth,cellHeight,maxFPS,{mono=false,pointer=false,rgb=false}={}) {
  const display = Object.freeze({
    encoding:rgb ? 'utf8' : 'cp437', color:rgb ? 'truecolor' : 16, pointer, drag:pointer, maxFPS,
  });
  return Object.freeze({
    id,label,width,height,cellWidth,cellHeight,cols:Math.floor(width/cellWidth),rows:Math.floor(height/cellHeight),
    bytesPerCell:rgb ? 8 : id==='lcd' ? 1 : 2, mono, reducedMotion:mono, controls:mono ? minimal : buttons, display,
  });
}

export const deviceProfiles = Object.freeze([
  profile('esp32s3','ESP32-S3',320,240,8,16,20),
  profile('oled','OLED',128,64,6,8,10,{mono:true}),
  profile('square','Square TFT',240,240,8,16,20,{pointer:true}),
  profile('tft','Wide TFT',480,320,8,16,30,{pointer:true}),
  profile('eink','E-paper',296,128,8,16,1,{mono:true}),
  profile('linux','Linux',640,480,8,16,60,{pointer:true,rgb:true}),
  profile('lcd','LCD',80,16,5,8,5,{mono:true}),
]);

export function deviceProfile(id) {
  const found = deviceProfiles.find(p=>p.id===id);
  if (!found) throw RangeError('Unknown TAF device profile');
  return found;
}

export function deviceKey(control) {
  if (typeof control!=='string' || !Object.hasOwn(keys,control)) return;
  return control==='previous' ? {name:'backtab',shift:true} : {name:keys[control]};
}

const glyphs = Array.from({length:256},(_,i)=>decodeCP437([i]));
const brightness = PALETTE16.map(([r,g,b])=>0.299*r+0.587*g+0.114*b);

// Project only after layout. Keep all cell indexes, including the second
// half of a wide character, stable for pointer events and cursor placement.
export function simulateFrame(frame,profile) {
  const {cols,rows,ch,fg,bg,at,cursor}=frame;
  const size=cols*rows;
  if (!deviceProfiles.includes(profile) || cols!==profile.cols || rows!==profile.rows ||
      [ch,fg,bg,at].some(plane=>plane.length!==size)) throw RangeError('Frame does not match device');
  const out={...frame,ch:ch.slice(),fg:fg.slice(),bg:bg.slice(),at:at.slice()};
  if (cursor) out.cursor={...cursor};
  if (profile.display.encoding==='utf8') return out;
  for (let i=0;i<size;i++) {
    const c=ch[i] || ' ';
    const code=c.length===1 && c>=' ' && c<='~' ? c.charCodeAt(0) : encodeCP437(c)[0];
    out.ch[i]=code<32 || code===127 ? ' ' : glyphs[code];
    // A character LCD has one global color pair and a limited glyph ROM.
    if (profile.id==='lcd') {
      if (code>126) out.ch[i]='?';
      out.fg[i]=0;
      out.bg[i]=15;
      out.at[i]=0;
      continue;
    }
    let ink=fg[i]<0 ? 7 : classicColor(fg[i]);
    let paper=bg[i]<0 ? 0 : classicColor(bg[i]);
    if (at[i]&BOLD) ink|=8;
    if (profile.mono) {
      // Preserve contrast for colored labels on equally dark backgrounds.
      const bright = brightness[paper]>=128;
      ink = ink===paper ? Number(bright)*15 : Number(!bright)*15;
      paper = Number(bright)*15;
      if (profile.id==='eink') { ink=15-ink; paper=15-paper; }
    }
    if (at[i]&REVERSE) [ink,paper]=[paper,ink];
    if (cursor?.visible && cursor.y*cols+cursor.x===i) {
      if (ink===paper) paper=ink^15;
      else [ink,paper]=[paper,ink];
    }
    out.fg[i]=ink;
    out.bg[i]=paper;
    out.at[i]=0;
  }
  if (out.cursor) out.cursor.visible=false;
  return out;
}

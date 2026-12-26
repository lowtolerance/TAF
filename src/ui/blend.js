import {REVERSE} from '../term/screen.js';
import {checkStyle} from './theme.js';
import {PALETTE16} from '../term/caps.js';
import {indexedRGB} from '../term/palette.js';

export function checkComposite({opacity,blend,palette}) {
  if (opacity!==undefined && (!Number.isFinite(opacity) || opacity<0 || opacity>1))
    throw RangeError('Expected opacity between zero and one');
  if (blend!==undefined && !['normal','screen','multiply','add'].includes(blend))
    throw TypeError('Unknown blend mode');
  if (palette!==undefined) {
    if (!Array.isArray(palette) || palette.length>256) throw TypeError('Expected up to 256 palette colors');
    for (const color of palette) checkStyle(color,-1,0);
  }
}

export function coverageByte(value) {
  if (!Number.isInteger(value) || value<0 || value>255) throw RangeError('Expected a coverage byte');
  return value;
}

const mix = (a,b,t)=>Math.round((a*(255-t)+b*t)/255);

function channel(dst,src,alpha,coverage,mode) {
  const blended = mode==='multiply' ? Math.round(dst*src/255)
    : mode==='screen' ? 255-Math.round((255-dst)*(255-src)/255)
    : mode==='add' ? Math.min(255,dst+src) : src;
  return mix(dst,coverage===255 ? blended : mix(src,blended,coverage),alpha);
}

function color(dst,src,alpha,coverage,mode) {
  if (!coverage || (mode==='normal' && (alpha===255 || src===dst))) return src;
  // Unknown defaults have no stable RGB representation. Choose the same
  // side as the glyph instead of inventing a background for the terminal.
  if (dst<0 || src<0) return alpha>=128 ? src : dst;
  dst = indexedRGB(dst,PALETTE16);
  src = indexedRGB(src,PALETTE16);
  const r = channel(dst>>16 & 255,src>>16 & 255,alpha,coverage,mode);
  const g = channel(dst>>8 & 255,src>>8 & 255,alpha,coverage,mode);
  const b = channel(dst & 255,src & 255,alpha,coverage,mode);
  return 0x1000000 | r<<16 | g<<8 | b;
}

// Called only for surfaces using composition. Coordinates are global, even
// when the visible destination is a smaller offscreen group.
export function blendWriter(screen,put,area,props,dx,dy) {
  const {frame,mask,opacity=1,blend='normal',palette,transparentSpaces} = props;
  const {cols,coverage} = frame;
  const remap = c=>palette && c>=0 && c<palette.length ? palette[c] : c;
  const sample = i=>Math.round((coverage ? coverageByte(coverage[i]) : 255)*(mask ? mask[i]/255 : 1)*opacity);
  return (x,y,g,fg,bg,at,width)=>{
    if (transparentSpaces===true && g===' ') return;
    const src = (y-area.y)*cols+(x-area.x);
    const alpha = width===2 ? Math.min(sample(src),sample(src+1)) : sample(src);
    if (!alpha) return;
    fg = remap(fg);
    bg = remap(bg);
    if (alpha===255 && blend==='normal') return put(x,y,g,fg,bg,at,width);
    const i = (y-dy)*screen.cols+x-dx;
    // Below half coverage preserve the destination glyph and attributes.
    // A single tint sample may never restyle only half a wide glyph.
    function write(offset,span) {
      const dest = i+offset, under = screen.coverage?.[dest] ?? 255;
      const out = alpha+Math.round(under*(255-alpha)/255);
      const weight = Math.round(255*alpha/out);
      // The lead chooses the winner for a wide source. If two narrow
      // destinations win, tint each separately, without splitting the source.
      if (span===2 && weight<128 && screen.ch[dest+1]!=='') {
        write(0,1);
        write(1,1);
        return;
      }
      const replace = weight>=128 && span===width;
      if (!replace && !under) return;
      if (!replace) {
        if (screen.ch[dest]==='') return;
        if (x+offset-dx+1<screen.cols && screen.ch[dest+1]==='' && span!==2) return;
      }
      // A space exposes its background, or its foreground in reverse video.
      const blank = screen.ch[dest]===' ' && !(screen.at[dest] & REVERSE);
      const f = color(blank ? screen.bg[dest] : screen.fg[dest],fg,weight,under,blend);
      const b = color(screen.bg[dest],bg,weight,under,blend);
      if (put(x+offset,y,replace ? g : screen.ch[dest],f,b,replace ? at : screen.at[dest],span,!replace)===false) return;
      if (screen.coverage) {
        screen.coverage[dest] = out;
        if (span===2) screen.coverage[dest+1] = out;
      }
    }
    write(0,width);
  };
}

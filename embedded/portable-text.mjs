import {charWidth} from '@lowtolerance/taf/term/width';
import {encodeCP437} from '@lowtolerance/taf/term/cp437';

// Inlined in generated apps. Keep scalar indexes independent of UTF-16.
export function pvText(s,start=0,end=160) {
  let out='',i=0,bytes=0;
  for (const ch of s) {
    if (i>=end) break;
    if (i++<start) continue;
    const c=ch.codePointAt(0);
    bytes+=c<128?1:c<2048?2:c<65536?3:4;
    if (bytes>160) break;
    out+=ch;
  }
  return out;
}
export function pvCase(s,upper) {
  return Array.from(s,ch=>{
    const b=ch.codePointAt(0)-(upper?32:0);
    return (b>=65&&b<=90)||(b>=192&&b<=214)||(b>=216&&b<=222)||
      (b>=913&&b<=929)||(b>=931&&b<=939)||(b>=1040&&b<=1071)
      ? String.fromCodePoint(b+(upper?0:32)):ch;
  }).join('');
}
export function pvCompare(a,b) {
  const x=Array.from(a),y=Array.from(b);
  for (let i=0;i<Math.min(x.length,y.length);i++)
    if (x[i]!==y[i]) return x[i].codePointAt(0)-y[i].codePointAt(0);
  return x.length-y.length;
}
export function pvLine(s,width,row) {
  let line=0,col=0,out='';
  for (let ch of s) {
    let n=charWidth(ch);
    if (n>width) { ch='?'; n=1; }
    if (col+n>width) { line++; col=0; }
    if (line>row) break;
    if (line===row && (n||col)) out+=ch;
    col+=n;
  }
  return out;
}

// Derive target width and fallback tables from the desktop renderer.
let cached;
export function nativeText() {
  if (cached) return cached;
  const ranges=[],glyphs=[];
  let prev=1,start=0;
  for (let c=32;c<=0x40000;c++) {
    const ch=String.fromCodePoint(c),width=charWidth(ch);
    if (width!==prev) {
      if (prev!==1) ranges.push('{'+start+','+(c-1)+','+prev+'}');
      start=c;
      prev=width;
    }
    if (c>=160&&c<=65535) {
      const glyph=encodeCP437(ch)[0];
      if (glyph!==63) glyphs.push('{'+c+','+glyph+'}');
    }
  }
  return cached=`static const struct { unsigned lo,hi,w; } pv_widths[] = {${ranges.join(',')}};
static const struct { uint16_t scalar; uint8_t glyph; } pv_glyphs[] = {${glyphs.join(',')}};
static inline unsigned pv_width(unsigned c) {
    if (c<768) return 1;
    for (unsigned i=0;i<sizeof pv_widths/sizeof *pv_widths;i++) {
        if (c<pv_widths[i].lo) break;
        if (c<=pv_widths[i].hi) return pv_widths[i].w;
    }
    return 1;
}
static inline char pv_glyph(unsigned c) {
    if (c<127) return (char)c;
    unsigned l=0,r=sizeof pv_glyphs/sizeof *pv_glyphs;
    while (l<r) {
        unsigned m=(l+r)/2;
        if (pv_glyphs[m].scalar==c) return (char)pv_glyphs[m].glyph;
        if (pv_glyphs[m].scalar<c) l=m+1;
        else r=m;
    }
    return '?';
}
typedef struct { unsigned width,row,y,x; char cells[41]; } pv_line;
static inline void pv_append(pv_line *line,const char *text) {
    while (*text && line->y<=line->row) {
        unsigned c=pv_next(&text),n=pv_width(c);
        if (!n) continue;
        if (n>line->width) { n=1; c='?'; }
        if (line->x+n>line->width) { line->x=0; line->y++; }
        if (line->y==line->row) {
            line->cells[line->x]=pv_glyph(c);
            if (n==2) line->cells[line->x+1]=' ';
        }
        line->x+=n;
    }
}
`;
}

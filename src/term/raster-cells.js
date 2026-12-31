// Only generated RGB565 artwork goes through this path. A Surface, label or
// hand-painted cell keeps its own glyph, style and exact color indices.
import {nearest16,nearest256} from './caps.js';
import {blockPair} from './block-pair.js';
import {shade} from './palette-fit.js';

const masks=[' ','▘','▝','▀','▖','▌','▞','▛','▗','▚','▐','▜','▄','▙','▟','█'];
const rgb=(r,g,b)=>0x1000000 | r<<16 | g<<8 | b;
const distance=(a,b)=>((a>>16)-(b>>16))**2+((a>>8&255)-(b>>8&255))**2+((a&255)-(b&255))**2;

// Partition each footprint at integer boundaries. For an odd width the larger
// side contributes proportionally to the row average. Never read row padding.
export function rasterCells({width,height,pitch=width,pixels},w,h,offset,
    {color,quadrants=false,linear=true,solid=false,history},put) {
  const classic=color===16, indexed=color===256;
  const split=width>=2*w, shrink=width>w || height>h;
  const size=w*Math.ceil((h+offset)/2);
  let saved;
  if (history) {
    const key=[color,width,height,w,h,offset].join('/');
    if (history.key!==key) {
      history.key=key;
      history.last=shrink && (classic||indexed) ? new Int32Array(size*2) : null;
    }
    saved=history.last;
  }
  // Keep the last accepted color through small changes around a palette
  // boundary. Compare to that anchor, so a slow fade can never get stuck.
  function stable(i,c) {
    const prior=saved[i];
    if (prior && distance(prior,c)<=36) return prior;
    return saved[i]=c;
  }
  const r=new Float64Array(4),g=new Float64Array(4),b=new Float64Array(4),n=new Int32Array(4);
  const q=new Int32Array(4);
  function mean(red,green,blue,count) {
    if (linear) return rgb(Math.round(Math.sqrt(red/count)*255/31),
      Math.round(Math.sqrt(green/count)*255/63),Math.round(Math.sqrt(blue/count)*255/31));
    return rgb(Math.round(red*255/31/count),Math.round(green*255/63/count),Math.round(blue*255/31/count));
  }
  function sample(i,x0,x1,y0,y1) {
    let a=0,d=0,e=0;
    for (let y=y0;y<y1;y++) for (let x=y*pitch+x0,end=y*pitch+x1;x<end;x++) {
      const p=pixels[x], red=p>>11, green=p>>5&63, blue=p&31;
      a+=linear?red*red:red; d+=linear?green*green:green; e+=linear?blue*blue:blue;
    }
    r[i]=a;g[i]=d;b[i]=e;n[i]=(x1-x0)*(y1-y0);
    return q[i]=mean(a,d,e,n[i]);
  }
  const merge=(i,j)=>mean(r[i]+r[j],g[i]+g[j],b[i]+b[j],n[i]+n[j]);
  function stripe(i,x,y) {
    const x0=Math.floor(x*width/w), x1=Math.max(x0+1,Math.floor((x+1)*width/w));
    const y0=Math.floor(y*height/h), y1=Math.max(y0+1,Math.floor((y+1)*height/h));
    if (!split) return sample(i,x0,x1,y0,y1);
    const mid=(x0+x1)>>1;
    sample(i,x0,mid,y0,y1);
    sample(i+1,mid,x1,y0,y1);
    return merge(i,i+1);
  }
  function ink(c) {return classic?nearest16(c):indexed?nearest256(c):c;}
  for (let y=-offset,row=0;y<h;y+=2,row++) for (let x=0;x<w;x++) {
    const k=2*(row*w+x);
    if (y<0 || y+1===h) {
      put(x,row,y<0?'▄':'▀',ink(stripe(0,x,Math.max(0,y))),-1);
      continue;
    }
    let a=stripe(0,x,y), d=stripe(2,x,y+1), vertical=false;
    if (split && quadrants) {
      let mask=0, light=0;
      for (const c of q) light+=2*(c>>16&255)+4*(c>>8&255)+(c&255);
      let ar=0,ag=0,ab=0,an=0,dr=0,dg=0,db=0,dn=0;
      for(let i=0;i<4;i++){
        const c=q[i], v=4*(2*(c>>16&255)+4*(c>>8&255)+(c&255));
        if (v>light || (v===light && i<2)) {
          mask|=1<<i;ar+=r[i];ag+=g[i];ab+=b[i];an+=n[i];
        } else {dr+=r[i];dg+=g[i];db+=b[i];dn+=n[i];}
      }
      put(x,row,masks[mask],ink(mean(ar,ag,ab,an)),ink(mean(dr,dg,db,dn)));
      continue;
    }
    // A vertical edge must be coherent across both halves. Diagonal noise
    // and checkerboards tie and retain their correctly averaged row colors.
    if (split && distance(q[0],q[1])+distance(q[2],q[3]) >
        distance(q[0],q[2])+distance(q[1],q[3])+768) {
      a=merge(0,2); d=merge(1,3); vertical=true;
    }
    if (saved) {a=stable(k,a);d=stable(k+1,d);}
    const f=ink(a), paper=ink(d);
    if (classic) {
      // W3's VGA shade fitter gives soft reductions more than sixteen tones.
      // Keep edges and one-to-one pixels separate from that approximation.
      if (shrink && f===paper && distance(a,d)<1200) {
        const s=shade(((a>>16&255)+(d>>16&255))/2,((a>>8&255)+(d>>8&255))/2,((a&255)+(d&255))/2);
        put(x,row,s.ch,s.fg,s.bg);
      } else {
        const cell=blockPair(f,paper);
        const ch=vertical && f!==paper ? cell.ch==='▄'?'▐':'▌' : cell.ch;
        put(x,row,ch,cell.fg,cell.bg);
      }
    } else if (solid && f===paper) put(x,row,'█',f,-1);
    else put(x,row,vertical?'▌':'▀',f,paper);
  }
}

// Screen owns encoding, wide-cell retirement, diffing and corner avoidance.
export function blocks(screen,frame,cw,ch,caps,hud,compact,history) {
  const {width,height} = frame;
  const available = screen.rows - (hud && screen.rows>2 ? 1 : 0);
  const fit = Math.min(screen.cols*cw/width,available*ch/height);
  const cols = Math.max(1,Math.round(width*fit/cw));
  const rows = Math.max(1,Math.round(height*fit/ch));
  const left = Math.floor((screen.cols-cols)/2), top = Math.floor((available-rows)/2);
  const classic = caps.encoding==='cp437' || caps.color===16;
  const quad = !classic && !compact && caps.encoding==='utf8' && !caps.cells && width>=2*cols;
  screen.clear();
  screen.hideCursor();
  rasterCells(frame,cols,rows*2,0,{
    color:classic || compact ? 16 : caps.color, quadrants:quad, history,
  },(x,y,g,f,b)=>screen.set(left+x,top+y,g,f,b));
  if (available < screen.rows) {
    if (typeof hud === 'function') hud(screen,available);
    else screen.put(0,available,hud.slice(0,screen.cols-1).replace(/[\x00-\x1f\x7f-\x9f]/g,' '),{fg:15,bg:0});
  }
}

export function validFrame(frame) {
  if (!frame) return false;
  const {pixels,width,height,pitch=width} = frame;
  return Number.isSafeInteger(width) && width>0 && width<=8192 &&
    Number.isSafeInteger(height) && height>0 && height<=8192 && width*height <= 524288 &&
    pixels instanceof Uint16Array && Number.isSafeInteger(pitch) && pitch >= width &&
    pixels.length >= (height-1)*pitch + width;
}

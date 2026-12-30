// The instrument, drawn as an RGB565 picture. TAF shows it as pixels in a
// page or a graphics terminal and as half blocks everywhere else.
import {SHAPE_EVERY} from './string.js';
import {strings,lost} from './engine.js';

const pack=(r,g,b)=>(r>>3)<<11|(g>>2)<<5|b>>3;
const mix=(a,b,t)=>a+(b-a)*t;
const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
const hash=(x,y=0)=>{ const n=Math.sin(x*127.1+y*311.7)*43758.5453; return n-Math.floor(n); };
const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
const smooth=x=>{ const i=Math.floor(x), f=x-i; return mix(hash(i),hash(i+1),f*f*(3-2*f)); };

export function layout(width,height) {
  const nut=Math.round(width*0.045), saddle=Math.round(width*0.925), lane=height/6.5;
  return {width,height,nut,saddle,length:saddle-nut,lane,rows:strings.map((_,i)=>lane*(0.75+i))};
}

function soundboard({width:w,height:h,nut,saddle}) {
  const pixels=new Uint16Array(w*h), cx=w*0.47, cy=h*0.5, hole=Math.min(w*0.3,h*0.27);
  const teal=[29,104,104], ivory=[243,229,196], black=[30,17,13], red=[166,53,33];
  for(let y=0;y<h;y++) {
    for(let x=0;x<w;x++) {
      const sum=[0,0,0];
      for(const [ox,oy] of [[-0.25,-0.25],[0.25,-0.25],[-0.25,0.25],[0.25,0.25]]) shade(x+ox,y+oy).forEach((n,i)=>sum[i]+=clamp(n,0,255)/4);
      // Ordered dither hides the steps of 16-bit color.
      const d=(bayer[(y&3)*4+(x&3)]/16-0.47);
      pixels[y*w+x]=pack(...sum.map((n,i)=>clamp(n+d*(i===1?4:8)+(i===1?2:4),0,255)));
    }
  }
  return pixels;
  function shade(x,y) {
      // Spruce grain runs with the strings, tighter towards the middle.
      const v=y/h, band=y*(1.1-0.35*Math.abs(v-0.5)*2)*520/h;
      const bend=2.4*Math.sin(x/w*2.3+v*3);
      const g=(band+bend)/5.2, line=g-Math.floor(g);
      const grain=(line<0.24 ? (0.24-line)*0.6*(0.45+0.55*hash(Math.floor(g))) : 0)+0.055*smooth(band*0.9+bend)+0.03*hash(Math.floor(x/8),Math.floor(y));
      const light=1.06-0.34*Math.hypot(x/w-0.36,(v-0.3)*0.8);
      let c=[226,165,88].map((n,i)=>n*light*(1-grain*[0.75,1.05,1.3][i]));
      const dx=x-cx, dy=y-cy, d=Math.hypot(dx,dy)/hole;
      if(d<1.42) {
        const a=Math.atan2(dy,dx);
        if(d<1) {
          // Looking in: the far brace and the back, faintly lit from above.
          const depth=0.35+0.65*clamp((dy/hole+1)/2), edge=clamp((1-d)*hole/7);
          const brace=Math.abs(dx/hole+0.28)<0.09 ? 1.5 : 1;
          c=[62,30,17].map(n=>n*depth*brace*(0.4+0.6*edge));
        } else if(d<1.035) c=[120,70,34];
        else if(d>1.1 && d<1.36) {
          const ring=(d-1.1)/0.26;
          if(ring<0.1||ring>0.9) c=black;
          else if(ring<0.2||ring>0.8) c=ivory;
          else {
            const n=72, u=((a/Math.PI+1)/2*n)%1, z=(ring-0.2)/0.6, tooth=Math.abs(u-0.5)*2;
            c=z<tooth ? teal : z<tooth+0.22 ? ivory : z>0.93 ? black : red;
          }
          c=c.map(n=>n*light*0.97);
        }
      }
      if(x<nut) { const s=x/nut; c=ivory.map(n=>n*(0.72+0.3*Math.sin(s*Math.PI))); }
      else if(x<nut+5) c=c.map(n=>n*(0.62+0.07*(x-nut)));
      if(x>=saddle) {
        const s=(x-saddle)/(w-saddle), g2=smooth(y*0.35+x*0.02)*0.35;
        c=s<0.17 ? ivory.map(n=>n*(1-Math.abs(s/0.17-0.4)*0.35)) : [74,37,27].map(n=>n*(0.78+g2)*(s<0.22?0.6:1));
      } else if(x>saddle-6) c=c.map(n=>n*(0.6+0.065*(saddle-x)));
      return c;
  }
}

export function createPainter() {
  let board, plan, frame, body, shine;
  const wound=[199,120,52], steel=[205,208,205];

  function dot(x,y,r,colour,alpha=1) {
    const {pixels,width:w,height:h}=frame;
    for(let j=Math.max(0,Math.floor(y-r));j<=Math.min(h-1,Math.ceil(y+r));j++)
      for(let i=Math.max(0,Math.floor(x-r));i<=Math.min(w-1,Math.ceil(x+r));i++) {
        const d=Math.hypot(i-x,j-y), a=clamp(r-d+0.5)*alpha;
        if(a<=0) continue;
        const c=typeof colour==='function' ? colour((i-x)/r,(j-y)/r,d/r) : colour;
        blend(j*w+i,c[0],c[1],c[2],c[3]===undefined ? a : a*c[3]);
      }
  }
  function blend(at,r,g,b,a) {
    const p=frame.pixels[at];
    frame.pixels[at]=pack(clamp(mix((p>>11)*8.226,r,a),0,255),clamp(mix((p>>5&63)*4.048,g,a),0,255),clamp(mix((p&31)*8.226,b,a),0,255));
  }
  function box(x0,y0,x1,y1,colour) {
    for(let y=Math.max(0,Math.round(y0));y<Math.min(frame.height,y1);y++)
      for(let x=Math.max(0,Math.round(x0));x<Math.min(frame.width,x1);x++) {
        const c=colour((x-x0)/(x1-x0),(y-y0)/(y1-y0));
        blend(y*frame.width+x,c[0],c[1],c[2],c[3]??1);
      }
  }
  const brass=(u,v,d)=>{ const l=clamp(0.62-0.38*(u*0.5+v)-0.25*d*d); return [90+165*l,52+160*l,14+110*l]; };

  // Height of the string at x, in shape units, for one recorded moment.
  function heights(note,pos,out) {
    const k=Math.min(note.ready-1,Math.max(0,pos))/SHAPE_EVERY, i=Math.floor(k), f=k-i, w=note.width;
    const next=(i+1)*SHAPE_EVERY<note.ready ? i+1 : i;
    out[0]=out[note.n+1]=0;
    for(let b=0;b<note.n;b++) out[b+1]=mix(note.shapes[i*w+b],note.shapes[next*w+b],f)/16384;
    const m=i*w+note.n, q=next*w+note.n;
    return note.shapes[m+1]===-32767 ? undefined
      : {x:mix(note.shapes[m],note.shapes[q],f)/512,y:mix(note.shapes[m+1],note.shapes[q+1],f)/2048};
  }

  const line=new Float64Array(64);
  function drawString(s,voice,prep,engine,frameMs) {
    const {width:w,height:h,nut,length,lane,rows}=plan, y0=rows[s], tone=s>=2 ? wound : steel;
    const thick=Math.max(1.5,h/520*(1.7+s*0.72)), scale=lane*1.12;
    const pos=voice ? engine.time-voice.start : -1, live=voice && pos>=0 && voice.note.ready>2;
    const fret=engine.frets[s], left=nut+length*lost(fret);
    const across=engine.rate*11025*frameMs/1000;
    const shots=live ? Math.max(1,Math.min(12,Math.round(across/3))) : 1;
    body.fill(0); shine.fill(0);
    const top=Math.max(0,Math.floor(y0-lane)), bottom=Math.min(h-1,Math.ceil(y0+lane)), tall=bottom-top+1;
    let marble;
    for(let shot=0;shot<shots;shot++) {
      if(live) { const m=heights(voice.note,pos-across*shot/shots,line); if(!shot) marble=m; }
      const span=live ? voice.note.n+1 : 1, level=live ? voice.level*scale : 0;
      const fade=live ? Math.min(1,(voice.note.total-pos)/900) : 1;
      for(let x=nut;x<nut+length;x++) {
        const u=(x-left)/(nut+length-left)*span;
        let y=y0, slope=0;
        if(live && u>0) { const i=Math.min(span-1,Math.floor(u)), d=line[i+1]-line[i];
          y-=clamp((line[i]+d*(u-i))*level*fade,-lane*0.95,lane*0.95); slope=d*level*fade*span/(nut+length-left); }
        const half=thick/2*Math.min(4,Math.hypot(1,slope));
        const a=Math.max(top,Math.floor(y-half)), b=Math.min(bottom,Math.ceil(y+half));
        for(let j=a;j<=b;j++) {
          const c=clamp(Math.min(j+0.5-(y-half),y+half-j+0.5));
          body[(j-top)*w+x]+=c/shots;
          if(j<y+0.2) shine[(j-top)*w+x]+=c/shots*clamp(1-Math.abs(j-(y-half*0.35))/(half*0.75+0.3));
        }
      }
    }
    const drop=Math.round(h/85);
    for(let j=0;j<tall;j++) for(let x=nut;x<nut+length;x++) {
      const c=body[j*w+x];
      if(c>0.004 && j+top+drop<h) blend((j+top+drop)*w+x,24,10,4,Math.min(1,c)**0.8*0.36);
    }
    for(let j=0;j<tall;j++) for(let x=nut;x<nut+length;x++) {
      const at=j*w+x, c=body[at];
      if(c<0.004) continue;
      const k=clamp(shine[at]/c)*0.85, wrap=s>=2 && shots<3 && (x+j)%3===0 ? 0.8 : 1;
      blend((j+top)*w+x,mix(tone[0]*wrap,255,k),mix(tone[1]*wrap,246,k),mix(tone[2]*wrap,218,k),Math.min(1,c)**0.62);
    }
    const heightAt=u=>{ if(!live) return y0; const i=clamp(Math.floor(u),0,voice.note.n); return y0-clamp(mix(line[i],line[i+1],u-i)*voice.level*scale,-lane*0.95,lane*0.95); };
    if(live && marble) heights(voice.note,pos,line);
    // The rigid bodies themselves, once time is slow enough to see them.
    const beads=clamp((-Math.log2(engine.rate)-3.5)/2);
    if(live && beads>0) {
      heights(voice.note,pos,line);
      const step=(nut+length-left)/(voice.note.n+1), r=Math.min(step*0.36,thick*0.75+1.6);
      for(let i=1;i<=voice.note.n;i++) dot(left+i*step,heightAt(i),r,brass,beads);
    }
    if(fret) { dot(left,y0+2,lane*0.12,[20,8,3],0.35); dot(left,y0,lane*0.115,(u,v,d)=>brass(u,v,d)); }
    if(prep) {
      const span=live ? voice.note.n+1 : 40, step=(nut+length-left)/span, at=clamp((prep.at-lost(fret))/(1-lost(fret)),0.06,0.94);
      const u=at*span, x=left+u*step, size=Math.max(4,lane*0.17);
      if(prep.kind==='weight') {
        const y=heightAt(u);
        box(x-1,y,x+1,y+size*0.9,()=>[40,32,28]);
        dot(x+3,y+size*2+4,size*1.15,[20,8,3],0.35);
        dot(x,y+size*1.75,size*1.15,(a,b,d)=>{ const l=clamp(0.6-0.45*(a*0.5+b)-0.25*d*d); return [48+165*l,54+165*l,62+168*l]; });
      } else if(prep.kind==='bar') {
        const wide=Math.max(size*1.3,1.4*step), y=y0+thick/2+lane*0.03;
        box(x-wide+3,y+5,x+wide+3,y+size*1.25+5,()=>[20,8,3,0.32]);
        box(x-wide,y,x+wide,y+size*1.25,(a,b)=>{ const l=0.35+0.65*Math.exp(-(((b-0.28)/0.2)**2)); return [70+175*l,78+170*l,84+165*l]; });
      } else {
        const r=size*1.1; let mx=x, my=y0-thick/2-r;
        if(live && marble) {
          const v=clamp(marble.x,0,span);
          mx=left+v*step; my=heightAt(v)-thick/2-r-clamp((marble.y-1.02-mix(line[Math.floor(v)],line[Math.min(span,Math.floor(v)+1)],v%1))*scale*0.4,0,lane*0.6);
        }
        dot(mx+4,my+7,r,[20,8,3],0.3);
        dot(mx,my,r,(a,b,d)=>{
          const swirl=Math.sin(a*3+Math.sin(b*4+mx*0.05)*1.6)>0.45, glint=Math.hypot(a+0.36,b+0.42)<0.24;
          if(glint) return [255,255,255,0.95];
          const l=0.5+0.5*clamp(a*0.5+b*0.7+0.3)-0.35*d**4;
          return swirl ? [250*l+40,120*l+20,60*l,0.95] : [40*l+20,150*l+30,190*l+40,0.9];
        });
      }
    }
  }

  return {
    draw(engine,width,height,frameMs) {
      if(!frame || frame.width!==width || frame.height!==height) {
        plan=layout(width,height); board=soundboard(plan);
        frame={width,height,pixels:new Uint16Array(width*height)};
        const tall=Math.ceil(plan.lane*2)+3;
        body=new Float32Array(width*tall); shine=new Float32Array(width*tall);
      }
      frame.pixels.set(board);
      for(let s=5;s>=0;s--) {
        const {rows,saddle,lane}=plan;
        dot(saddle+(width-saddle)*0.62,rows[s],lane*0.1,(a,b,d)=>d<0.35 ? [60,40,30] : [238,224,194]);
        drawString(s,engine.voices[s],engine.prep[s],engine,frameMs);
      }
      return frame;
    },
  };
}

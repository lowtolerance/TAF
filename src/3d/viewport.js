// Each cell has two square depth samples. A material describes its terminal
// marks independently from its optional bitmap texture. No terminal I/O here.
import {createRenderer,createGeometryPass} from './scene.js';
import {PALETTE16,nearest16} from '../term/caps.js';
import {indexedRGB} from '../term/palette.js';
import {decodeCP437} from '../term/cp437.js';

const inks=Array.from({length:256},(_,i)=>indexedRGB(i,PALETTE16)&0xffffff);
const legal=new Set(decodeCP437(Array.from({length:256},(_,i)=>i)).slice(32));
const rgb=c=>c>=0x1000000?c&0xffffff:inks[c];
const byte=v=>Math.max(0,Math.min(255,Math.round(v)));
const channels=(r,g,b)=>0x1000000 | byte(r)<<16 | byte(g)<<8 | byte(b);
function checkGlyph(ch) {
  if(!legal.has(ch)||ch==='\x7f') throw TypeError('Expected one printable CP437 character');
  return ch;
}
function valid(value,max) {
  if(!Number.isInteger(value)||value<0||value>max) throw RangeError('Invalid material ink');
  return value;
}
function ink(tier,classic,indexed,rich) {
  valid(classic,15);
  if(tier==='ansi16') return classic;
  const index=indexed==null?classic:valid(indexed,255);
  if(tier==='indexed256') return index;
  return 0x1000000 | (rich==null?inks[index]:valid(rich,0xffffff));
}
function legacy(material) {
  // Compatibility for numeric solids. Resolve a single swatch once per
  // material, before lighting. A bitmap is never read by a cell viewport.
  const c=material.color??0xffffff;
  const base=nearest16(c), r=c>>16&255,g=c>>8&255,b=c&255;
  const cube=v=>v<48?0:Math.max(1,Math.round((v-55)/40));
  const cubeInk=k=>16+36*cube(r*k)+6*cube(g*k)+cube(b*k);
  return {
    ansi16:{base,shade:base&7,light:base|8},
    indexed256:{base:cubeInk(.8),shade:cubeInk(.45),light:cubeInk(1)},
    truecolor:{base:c,shade:channels(r*.5,g*.5,b*.5)&0xffffff,light:channels(r*1.3,g*1.3,b*1.3)&0xffffff},
  };
}

function recipe(material,tier) {
  const art=material.ansi16 ? material : legacy(material);
  const a=art.ansi16, b=tier!=='ansi16' ? art.indexed256 : null;
  const c=tier==='truecolor'?art.truecolor:null;
  const key=name=>ink(tier,a[name]??a.base,b?.[name],c?.[name]);
  const base=key('base');
  const variant={...a,...b,...c};
  const marks=[c,b,a].find(v=>v?.pattern!=null||v?.glyph!=null);
  const pattern=marks?.pattern;
  const light=variant.light==null?base:key('light');
  const contrast=color=>{
    const c=rgb(color);
    return ink(tier,((c>>16&255)*299+(c>>8&255)*587+(c&255)*114)>128000?0:15);
  };
  if(pattern!=null && (!Array.isArray(pattern)||!pattern.length||!pattern[0]?.length||
      !pattern.every(row=>typeof row==='string'&&row.length===pattern[0].length&&[...row].every(checkGlyph))))
    throw TypeError('Expected rectangular CP437 motif');
  return {
    base,light,shade:variant.shade==null?base:key('shade'),
    edge:variant.edge==null?null:key('edge'),pen:variant.ink==null?null:key('ink'),contrast,
    glyph:marks?.glyph==null?null:checkGlyph(marks.glyph),pattern,
    range:variant.range??Infinity,flat:material.emissive===1,
  };
}
function tint(from,to,mix,l,i) {
  const a=1-mix;
  return channels(
    (a*(from>>16&255)+mix*(to>>16&255))*(1+.16*l[i]),
    (a*(from>>8&255)+mix*(to>>8&255))*(1+.16*l[i+1]),
    (a*(from&255)+mix*(to&255))*(1+.16*l[i+2]));
}
function colorAt(style,i,ambient,samples,rich,fade) {
  if(style.flat) return style.base;
  const {light,normals}=samples,j=i*3;
  const v=ambient*normals[4*i+3]+(light[j]+light[j+1]+light[j+2])/3-fade;
  if(!rich) return v<.39?style.shade:v>.92?style.light:style.base;
  return v<.65 ? tint(style.shade,style.base,Math.max(0,v/.65),light,j)
    : tint(style.base,style.light,Math.min(1,(v-.65)*1.35),light,j);
}

function projection(camera,cols,rows) {
  const {x=0,y=0,z=0,yaw=0,pitch=0,roll=0,fov=Math.PI/2,aspect=cols/(2*rows)}=camera;
  const c=Math.cos(yaw),s=Math.sin(yaw),p=Math.cos(pitch),h=Math.sin(pitch);
  const cr=Math.cos(roll),sr=Math.sin(roll),scale=.5/Math.tan(fov/2);
  return (item,dy=0)=>{
    const u=item.x-x,v=item.y+dy-y,w=item.z-z,a=u*c-w*s,b=u*s+w*c;
    const d=b*p+v*h,k=v*p-b*h;
    return {x:cols*(.5+(a*cr+k*sr)*scale/d),y:rows*(.5-(k*cr-a*sr)*scale*aspect/d),
      size:rows*scale*aspect/d,d};
  };
}
// A tiny negative coordinate can round to one after wrapping.
const tile=(v,n)=>Number.isFinite(v)?Math.min(n-1,Math.floor((v-Math.floor(v))*n)):0;
function motif(style,uv,i) {
  if(!style.pattern) return style.glyph;
  const row=style.pattern[tile(uv[2*i+1],style.pattern.length)];
  return row[tile(uv[2*i],row.length)];
}

// Frames and sample planes are owned by this viewport and reused on each draw.
export function createViewport3D({tier='ansi16',cols=80,rows=25,width=480,height=270}={}) {
  if(tier==='graphics') return createRenderer(width,height);
  if(!['ansi16','indexed256','truecolor'].includes(tier)) throw RangeError('Unknown 3D tier');
  if(![cols,rows].every(n=>Number.isInteger(n)&&n>0) || cols*rows>262144)
    throw RangeError('Invalid 3D grid');
  const raster=createGeometryPass(cols,rows*2,true),n=cols*rows;
  const classic=tier==='ansi16',rich=tier==='truecolor';
  const chars=new Array(n),fg=new Uint32Array(n),bg=new Uint32Array(n);
  const front=new Int32Array(n),back=new Int32Array(n);
  const colors=new Int32Array(2*n),occupied=new Uint8Array(n);
  const spriteDepth=new Float32Array(n);
  const paper=c=>classic&&c>7?c&7:c;
  function set(i,ch,a,b) {
    chars[i]=ch; fg[i]=rgb(a); bg[i]=rgb(b); front[i]=a; back[i]=b;
  }
  function paint(screen,x=0,y=0) {
    for(let i=0;i<n;i++) screen.set(x+i%cols,y+Math.floor(i/cols),chars[i],front[i],back[i]);
  }
  const frame={cols,rows,chars,fg,bg,paint};
  function render(scene,camera={},labels=[],sprites=[]) {
    const samples=raster.render(scene,camera);
    const {surfaces,depth,uv}=samples;
    const styles=new Map();
    const sky=recipe({color:scene.background},tier).base;
    const ambient=typeof scene.ambient==='number'?scene.ambient:scene.ambient.reduce((a,b)=>a+b,0)/3;
    for(let i=0;i<2*n;i++) {
      const m=surfaces[i];
      if(!m){colors[i]=sky;continue;}
      let style=styles.get(m);
      if(!style){style=recipe(m,tier);styles.set(m,style);}
      const fade=scene.fogStart<scene.far?Math.max(0,(depth[i]-scene.fogStart)/(scene.far-scene.fogStart))*.65:0;
      colors[i]=colorAt(style,i,ambient,samples,rich,fade);
    }
    // Preserve half-block silhouettes first. Classic DOS terminals reserve
    // background bit 3 for blink, so bright colors always occupy the foreground.
    for(let i=0;i<n;i++) {
      const x=i%cols,t=2*i-x,b=t+cols,a=colors[t],z=colors[b];
      const m=surfaces[t];
      if(m && m===surfaces[b]) {
        const style=styles.get(m);
        let mark;
        if(style.edge!=null) {
          const boundary=j=>surfaces[j]!==m && depth[j]>depth[t]+.03;
          const left=x>0&&boundary(t-1),right=x+1<cols&&boundary(t+1);
          const top=t>=cols&&boundary(t-cols),bottom=b+cols<2*n&&boundary(b+cols);
          if(left||right) mark=top?(left?'┌':'┐'):bottom?(left?'└':'┘'):'│';
          else if(top||bottom) mark='─';
        }
        if(mark){set(i,mark,style.edge,paper(a));continue;}
        if(depth[t]<=style.range) mark=motif(style,uv,t);
        if(mark && mark!==' '){set(i,mark,style.pen??style.contrast(paper(a)),paper(a));continue;}
      }
      if(a===z) set(i,'█',a,classic?0:a);
      else if(classic&&z>7) set(i,'▄',z,paper(a));
      else set(i,'▀',a,z);
    }
    const project=projection(camera,cols,rows);
    const visible=(p,item)=>p.d>=scene.near && p.d<=Math.min(scene.far,item.range??Infinity);
    // Billboards are hand-authored at several distances. Select the nearest
    // size and retain exact glyphs. Test each glyph against the scene and draw
    // far to near, then paint screen-space items such as held equipment.
    spriteDepth.fill(Infinity);
    const layers=[];
    for(const item of sprites) {
      if(item.screen) {
        layers.push({p:{x:item.screen[0]*cols,y:item.screen[1]*rows,d:0},art:item,pivot:0});
        continue;
      }
      const pivot=item.pivot??0, p=project(item,item.height*pivot);
      if(!visible(p,item)) continue;
      const length=p.size*item.height;
      if(!item.frames.length || !(length>0)) continue;
      const art=item.frames.reduce((a,b)=>Math.abs(a.rows.length-length)<=Math.abs(b.rows.length-length)?a:b);
      layers.push({p,art,pivot});
    }
    for(const {p,art,pivot} of layers.sort((a,b)=>b.p.d-a.p.d)) {
      const y0=Math.round(p.y-art.rows.length*(1-pivot));
      const x0=Math.round(p.x-art.rows[0].length/2);
      for(let v=0;v<art.rows.length;v++){
        const y=y0+v;
        if(y<0||y>=rows)continue;
        for(let u=0;u<art.rows[v].length;u++){
          const x=x0+u,i=y*cols+x,k=i+y*cols,key=art.rows[v][u];
          if(key===' '||x<0||x>=cols||Math.min(depth[k],depth[k+cols])+.06<p.d)continue;
          spriteDepth[i]=p.d;
          const [ch,f,b,f256,b256,fRGB,bRGB]=art.palette[key];
          set(i,checkGlyph(ch),ink(tier,f,f256,fRGB),ink(tier,valid(b,7),b256,bRGB));
        }
      }
    }
    occupied.fill(0);
    // Labels are indivisible. Caller order gives the most important sign priority.
    for(const label of labels) {
      const p=project(label),x=Math.floor(p.x),y=Math.floor(p.y);
      if(!visible(p,label)||x<0||x>=cols||y<0||y>=rows||
         depth[Math.floor(p.y*2)*cols+x]+.015<p.d) continue;
      const text=label.text, l=x-Math.floor(text.length/2);
      if(l<0||l+text.length>cols||!/^[ -~]+$/.test(text)) continue;
      const start=y*cols+l;
      if(occupied.subarray(Math.max(y*cols,start-1),Math.min((y+1)*cols,start+text.length+1)).includes(1))continue;
      if(spriteDepth.subarray(start,start+text.length).some(z=>z<p.d))continue;
      const color=valid(label.color??15,15),background=valid(label.background??0,7);
      for(let j=0;j<text.length;j++) {
        occupied[start+j]=1;
        set(start+j,text[j],color,background);
      }
    }
    return frame;
  }
  return {width:raster.width,height:raster.height,render};
}

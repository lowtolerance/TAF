import {createSurface} from '@lowtolerance/taf';
import {loadGameAssets,packGameAssets} from '@lowtolerance/taf/game';

// Each ink starts as a classic DOS colour. The asset pack also supplies
// the nearest xterm match for terminals between ANSI 16 and RGB.
const inks=[
  0x061424,0x9d3b38,0x18795c,0xad5721,0x103753,0x8c336a,0x188396,0xaccbd5,
  0x4486a4,0xff795b,0x71f4ae,0xffd268,0x6db4fc,0xff77ae,0x62e9eb,0xfff6de,
];
const swatches=loadGameAssets(packGameAssets({version:1,sprites:Object.fromEntries(
  inks.map((fg,i)=>[String(i),{glyph:'█',fg:i,variants:{truecolor:{fg}}}])
)}));
export const palette=tier=>inks.map((_,i)=>swatches.cell(String(i),tier).fg);
export const helmets=[0,15,14,13,9];

function scene(level,state,id,scan,draw,sonar) {
  const {map,beacons}=level,me=state.entities[id-1];
  for (let y=0;y<map.height;y++) for (let x=0;x<map.width;x++)
    draw(map.rows[y][x]==='#'?'rock':'water',x,y);
  if (scan) {
    const path=level.path(me);
    if (sonar) sonar(path);
    else for (const {x,y} of path.slice(1,-1)) draw('glow',x,y);
  }
  const {x,y}=map.exit;
  draw('gate',x,y);
  for (const a of state.entities) if (!a.safe && a.id!==id) draw(String(a.id),a.x,a.y);
  if (!me.charged) draw('beacon',beacons[id-1].x,beacons[id-1].y);
  draw('diver',me.x,me.y);
}

// The same dive fits the 38 x 10 network view and a full-size terminal.
// Round the tile edges, never the widths, so seams and routes stay aligned.
export function cells(level,state,id,scan,tier='ansi16',{cols=38,rows=10,reducedMotion=false}={}) {
  const board=createSurface(cols,rows),ink=palette(tier);
  const {map}=level,tick=reducedMotion?0:state.tick;
  const x=i=>Math.floor(i*cols/map.width),y=j=>Math.floor(j*rows/map.height);
  const cx=i=>(x(i)+x(i+1))>>1,cy=j=>(y(j)+y(j+1))>>1;
  const open=(i,j)=>map.rows[j]?.[i]==='.';
  const dot=(a,b,ch,fg,bg=0)=>board.set(a,b,ch,ink[fg],ink[bg]);
  const strip=(a,b,s,fg,bg=0)=>board.put(a,b,s,{fg:ink[fg],bg:ink[bg]});
  board.fill(0,0,cols,rows,' ',{fg:ink[6],bg:ink[0]});

  function stone(i,j,a,b,w,h,n) {
    const ledge=open(i,j-1),overhang=open(i,j+1);
    const left=open(i-1,j),right=open(i+1,j);
    const m=a+(w>>1),v=b+h-1;
    for (let k=b;k<=v;k++) {
      // Deep relief behind the polished ledges.
      strip(a,k,'▒'.repeat(w),4);
      if (n%3) strip(a+(w>=4?k%2:0),k,'▓▓',4);
      if (ledge && k===b) {
        strip(a,k,'▀'.repeat(w),6,4);
        if (w>2) strip(a+1,k,'▀'.repeat(w-2),14,6);
        else dot(a+1,k,'▀',14,6);
      } else if (overhang && k===v) {
        strip(a,k,'▄'.repeat(w),4,6);
        dot(a,k,'▌',4,0);
      }
      if (left) dot(a,k,'▌',6,4);
      if (right) dot(a+w-1,k,'▐',6,4);
    }
    if (left && right && w>=4) {
      strip(m-2,b,'▄▀▀▄',14,6);
      if (h>=2) strip(m-2,v,'▌▐▌▐',6,4);
    } else if (w>=4 && h>=2 && !ledge && !overhang && !left && !right && j>0 && j<map.height-1) {
      // Shallow arched recesses fill broad stretches of the vault.
      strip(a,b,'▀'.repeat(w),4);
      dot(a,b,'▌',4);
      dot(a+w-1,b,'▐',4);
      for (let k=b+1;k<=v;k++) {
        strip(a,k,'░'.repeat(w),4);
        dot(a,k,'▌',4);
        dot(a+w-1,k,'▐',4);
      }
      if (n%2) strip(m-1,v,'▄▄',6);
    }
    if (overhang && w>=4 && n%4===0) strip(m-1,v,'▄▀',2,6);
    if (j===0 && h>=2) {
      // Chased metal lintel with a row of recessed running lights.
      strip(a,b,'▀'.repeat(w),4);
      if (i%3===0) strip(m-1,b,'▄▄',12);
    }
    if (j===map.height-1 && h>=2) {
      strip(a,v,'▄'.repeat(w),4);
      if (i%3===0) strip(m-1,v,'▀▀',12);
    }
  }

  function water(i,j,a,b,w,h,n) {
    for (let v=0;v<h;v++) for (let u=0;u<w;u++) {
      const ray=(a+u+b+v)%19;
      if (ray<3 || ray===5) dot(a+u,b+v,ray===1?'▒':'░',4);
    }
    if (n%6===0) {
      const rise=(n+Math.floor(tick/2))%h;
      dot(a+1,b+h-1-rise,'°',n%4?6:12);
      if (w>=4 && h>=2) dot(a+2,b+h-1,'∙',4);
    }
    // Grow a small coral or a branching fan of kelp on the seabed.
    if (!open(i,j+1) && n%3===0) {
      const v=b+h-1;
      if (w>=4 && h>=2) {
        if (n%2) {
          strip(a,v,'▀█▄▌',2);
          strip(a,v-1,' ▌ ▄',2);
          dot(a,v,'▀',10);
        } else {
          strip(a,v,'▐▄█▀',2);
          dot(a+2,v-1,'▐',2);
          dot(a,v-1,'▄',10);
        }
      } else strip(a,v,n%2?'▄▌':'▐▄',2);
    }
  }

  function diver(key,a,b,w,h) {
    const suit=key==='diver'?15:key==='1'?11:helmets[key];
    const leg=key==='diver'?11:suit;
    const m=a+(w>>1);
    if (w>=4) {
      dot(m-2,b,'▄',suit);
      dot(m+1,b,'▄',suit);
    }
    dot(m-1,b,'▀',suit,6);
    dot(m,b,'▀',suit,4);
    if (h>=2) {
      if (w>=4) {
        dot(m-2,b+1,'▀',suit);
        dot(m+1,b+1,'▀',suit);
      }
      strip(m-1,b+1,h===2?'▌▐':'▀▀',leg,4);
    }
    if (h>=3) strip(m-1,b+2,'▌▐',leg);
  }

  function mark(key,a,b,w,h) {
    const m=a+(w>>1),v=b+h-1;
    if (key==='gate') {
      if (h<2) strip(m-1,b,'╔╗',10,2);
      else if (w<4) {
        strip(m-1,b,'▀▀',10,2);
        for (let k=b+1;k<=v;k++) strip(m-1,k,'▌▐',10);
      } else {
        strip(m-2,b,'▄▀▀▄',10);
        for (let k=b+1;k<=v;k++) {
          dot(m-2,k,'▐',10,2);
          dot(m+1,k,'▌',10,2);
          strip(m-1,k,'░░',2);
        }
      }
    } else if (key==='beacon') {
      const light=tick%4===2?11:15;
      if (w>=4) {
        strip(m-2,b,'▄██▄',11);
        if (h>=2) strip(m-2,b+1,'▀██▀',3);
      }
      dot(m-1,b,'▄',light,3);
      dot(m,b,'█',11);
      if (h>=2) strip(m-1,b+1,'█▀',11,3);
      if (h>=3) strip(m-1,v,'▀▀',3);
    } else diver(key,a,b,w,h);
  }

  function sonar(points) {
    for (let k=1;k<points.length;k++) {
      const prev=points[k-1],next=points[k];
      const dx=next.x-prev.x,dy=next.y-prev.y;
      let a=cx(prev.x),b=cy(prev.y);
      const pulse=(k-tick)%4===0;
      let glyph=dx?'─':'│';
      if (k>1) {
        const last=points[k-2];
        if (dx && last.y!==prev.y) glyph=last.y<prev.y?(dx>0?'└':'┘'):(dx>0?'┌':'┐');
        if (dy && last.x!==prev.x) glyph=last.x<prev.x?(dy>0?'┐':'┘'):(dy>0?'┌':'└');
      }
      while (a!==cx(next.x) || b!==cy(next.y)) {
        if (pulse && a===cx(prev.x) && b===cy(prev.y)) dot(a,b,'■',10);
        else dot(a,b,glyph,14);
        glyph=dx?'─':'│';
        a+=dx;
        b+=dy;
      }
    }
  }

  scene(level,state,id,scan,(key,i,j)=>{
    const a=x(i),b=y(j),w=x(i+1)-a,h=y(j+1)-b,n=(i*71+j*37)%31;
    if (key==='rock') stone(i,j,a,b,w,h,n);
    else if (key==='water') water(i,j,a,b,w,h,n);
    else mark(key,a,b,w,h);
  },sonar);
  return board;
}

export const pixels={width:304,height:160};
const suits={diver:0xffefa9,1:0xffea89,2:0x44ddec,3:0xff73a7,4:0xf7884b};
export function bitmap(level,state,id,scan,r) {
  r.begin({background:0x071627});
  scene(level,state,id,scan,(key,i,j)=>{
    const x=i*16,y=j*16,n=(i*71+j*37)%11;
    if (key==='rock') {
      r.rect(x,y,16,15,0x102943).rect(x,y,16,11,0x185067)
        .rect(x,y,16,2,0x398497).rect(x,y,1,13,0x266783)
        .rect(x+2,y+4,12,6,0x153c54).rect(x+3+n%5,y+6,3,2,0x0d3048);
      if (n<3) r.rect(x+10,y+12,2,4+n,0x108880);
    } else if (key==='water') {
      r.rect(x,y,16,16,(i+j)%2?0x081c31:0x091f35)
        .rect(x+n,y+3,3,1,0x14506d).rect(x+3,y+5+n,2,1,0x143c57);
    } else if (key==='glow') {
      r.rect(x+6,y+6,4,4,0x5ff8cf).light(x+8,y+8,10,.28);
    } else if (key==='gate') {
      r.rect(x+1,y+1,14,15,0x20937f).rect(x+3,y+3,10,13,0x001629);
      for (let k=0;k<4;k++) r.rect(x+4+k*2,y+9-Math.min(k,3-k)*3,2,4,0x89ff9f);
      r.light(x+8,y+8,23,.7);
    } else if (key==='beacon') {
      for (let k=-5;k<=5;k++) {
        const w=6-Math.abs(k);
        r.rect(x+8-w,y+8+k,w*2,1,k<0?0xffe688:0xff984a);
      }
      r.rect(x+7,y,2,16,0xffedab).rect(x+1,y+7,14,2,0xfff2ce).light(x+8,y+8,25,.8);
    } else {
      const suit=suits[key];
      r.rect(x+3,y+2,10,11,suit).rect(x+2,y+4,12,6,0x0b1642)
        .rect(x+4,y+5,8,3,0x52adc8).rect(x+5,y+5,4,1,0xefffff)
        .rect(x+1,y+10,3,3,suit).rect(x+12,y+10,3,3,suit)
        .rect(x+3,y+14,4,2,suit).rect(x+9,y+14,4,2,suit);
      if (key==='diver') r.rect(x+7,y,2,2,0xffffff).light(x+7,y+5,29,.55);
    }
  });
  return r.finish();
}

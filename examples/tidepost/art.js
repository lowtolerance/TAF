import {createBlockArt} from '@lowtolerance/taf/game/blocks';
import {loadGameAssets,packGameAssets} from '@lowtolerance/taf/game';

// Sunset, clinker boats, a copper roof and a causeway that drains at dawn.
// The first column of each swatch is the master composition.
const bay={
  k:[0,16,0x11102a],v:[4,54,0x493877],p:[5,132,0xb35188],r:[1,167,0xe25a5c],
  R:[9,209,0xff8270],o:[3,215,0xffad64],y:[11,222,0xffde79],w:[15,231,0xfffdd2],
  P:[13,212,0xfc95bb],b:[4,24,0x1d4579],B:[12,62,0x6167bf],i:[0,17,0x101f43],
  t:[6,31,0x237699],T:[14,87,0x79ffff],g:[2,35,0x48ac66],G:[10,113,0xabdd68],
  s:[8,60,0x685677,5],a:[7,181,0xd5b7af],d:[0,52,0x461f38],m:[1,130,0x965443],
};

export function cells({rows,actor,goal,trail,built,lit,dawn,offline},tier='ansi16',cols=38,h=9,tick=0) {
  const art=createBlockArt(cols,h,bay,tier),{dot,rect,stamp}=art,H=h*2;
  const horizon=Math.max(4,Math.round(H*.29)),sun=Math.floor(cols*.63);
  const radius=Math.min(Math.floor(cols*.12),Math.max(2,Math.floor(horizon*.49)));
  const sky=dawn?'vBBppPooo':'vppprRooo';
  for (let y=0;y<horizon;y++) {
    rect(0,y,cols,1,sky[Math.floor(y*sky.length/horizon)]);
    const span=Math.floor(Math.sqrt(radius**2-(y-horizon+radius*.68)**2));
    if (span>=0 && y!==horizon-2)
      rect(sun-span,y,span*2+1,1,y<horizon-radius*.7?'w':'y');
  }
  // Stair-stepped clouds catch the last light.
  if (horizon>=7) for (const [u,v,len] of [[.05,.26,.22],[.4,.47,.12],[.77,.18,.16],[.85,.54,.23]]) {
    const x=Math.floor(u*cols),y=Math.floor(v*horizon),n=Math.ceil(len*cols);
    rect(x,y,n,1,'P');
    rect(x+2,y-1,n>>1,1,'p');
    dot(x-2,y,'P');
  }
  for (let x=0;x<cols;x++) {
    const u=x/cols;
    const peak=Math.max(.52-2*Math.abs(u-.04),.38-2*Math.abs(u-.31),
      .45-2*Math.abs(u-.84),.6-2*Math.abs(u-1),0);
    const n=Math.round(peak*horizon);
    rect(x,horizon-n,1,n,'v');
    rect(x,horizon-Math.ceil(n*.6),1,Math.ceil(n*.6),'i');
  }
  for (let y=horizon;y<H;y++) {
    const depth=(y-horizon)/(H-horizon);
    rect(0,y,cols,1,depth<.16?'t':depth<.62?'b':'i');
    for (let x=(y*19+3)%11;x<cols;x+=11) {
      const flash=(x*3+y+tick)%11;
      if (y%3 && x%3) continue;
      rect(x,y,1+(x*y%3),1,flash===0?'T':depth<.36?'B':depth<.8?'t':'b');
    }
    const span=Math.round((1-depth)*radius*(.52+.35*Math.sin(2*y)));
    const dx=Math.round(Math.sin(y*4+Math.floor(tick/3)));
    if (span && y%4!==3) rect(sun+dx-span,y,2*span,1,depth<.3?'y':depth<.52?'o':'p');
  }
  if (cols>=58) {
    stamp(Math.floor(cols*.13),horizon-4,['  w ',' ww ','www ',' kkkk','  d ']);
    stamp(Math.floor(cols*.44),horizon-5,['k k',' k ']);
  }
  // Project the shore from the actual collision tiles.
  const X=x=>Math.floor(x*cols/19),Y=y=>horizon+Math.floor((y-2)*(H-horizon)/7);
  const mid=x=>(X(x)+X(x+1))>>1,foot=y=>Y(y+1)-1;
  const ground=(x,y)=>'.#='.includes(rows[y]?.[x]??'~') || (rows[y]?.[x]==='-' && dawn);
  for (let y=2;y<9;y++) for (let x=0;x<19;x++) {
    const c=rows[y][x],l=X(x),top=Y(y),w=X(x+1)-l,n=Y(y+1)-top;
    if (ground(x,y) && !ground(x,y+1)) {
      rect(l,top+n,w,1,'t');
      rect(l,top+n,w-1,1,'T');
    }
    if (c==='.') {
      rect(l,top,w,n,'g');
      if (w>=3 && n>=3) {
        // Moss picks up a warm edge along the open slopes.
        if (rows[y-1][x]!=='.') rect(l,top,w,1,'G');
        if (rows[y][x-1]!=='.') rect(l,top,1,n,'G');
        if (rows[y+1]?.[x]!=='.') rect(l,top+n-1,w,1,'t');
      }
      dot(l+((x+2*y)%w),top+(x%n),'G');
    } else if (c==='#') {
      rect(l,top,w,n,'d');
      rect(l,top,w,Math.ceil(n*.58),'s');
      rect(l,top,w-1,1,'a');
      if (w>=3) rect(l+1,top+1,1,n-1,'v');
      if (w>=4 && n>=3 && !ground(x,y-1) && [3,13,15,18].includes(x))
        stamp(mid(x)-2,top-4,['  k  ',' kgk ',' kkg ','kgkkk','  d  ']);
    } else if (c==='=') {
      rect(l,top,w,n,'m');
      rect(l,top,w-1,n-1,'o');
      rect(l,top+n-1,w,1,'d');
      dot(l,top,'y');
    } else if (c==='-') {
      if (dawn) {
        rect(l,top,w,n,'o');
        rect(l,top,w,n-1,'y');
        dot(l,top,'o');
      } else rect(l,top+Math.floor(n/2),w-1,1,'T');
    }
  }
  for (const p of trail) {
    const x=mid(p.x),y=foot(p.y);
    dot(x,y,'b');dot(x,y-1,'T');
  }
  const cx=mid(goal.x),base=foot(goal.y),big=cols>=57 && H>=30;
  if (built) {
    const lamp=base-Math.min(base-2,Math.max(4,Math.round(H*.36)));
    if (lit) for (let x=0;x<cx;x++) {
      const width=Math.floor((cx-x)*.1);
      rect(x,lamp,1,width+1,'y');
      dot(x,lamp,'w');
    }
    for (let y=lamp+2;y<=base;y++) {
      const edge=big && y>base-4?2:1,band=(base-y)%5<2;
      rect(cx-edge,y,2*edge+1,1,band?'r':'w');
      dot(cx+edge,y,band?'d':'a');
    }
    stamp(cx-2,lamp-2,['  k  ',' rrr ',lit?'kywyk':'kbBbk','kkkkk']);
    dot(cx,base,'k');
  } else {
    // Construction pennant and suspended brass diamond.
    rect(cx-1,base-3,1,4,'d');
    stamp(cx-1,base-3,['kyy','ky ','k  ','mom']);
    stamp(cx-1,base-7,[' y ','ywy',' y ']);
  }
  if (!offline) {
    const x=mid(actor.x),y=foot(actor.y);
    if (big) stamp(x-2,y-5,[' www ','kwwww','kookk','kTTTk','krkrk',' k k ']);
    else stamp(x-1,y-3,[' ww',' ok','kTk',' k ']);
  }
  const frame=art.finish();
  // Darken solid water with fine hatching. Do this only in two matching
  // samples so the edges, ripples, reflections and sprites are all intact.
  const ink=art.color;
  const deep=ink('i'),blue=ink('b');
  for (let y=Math.ceil(horizon/2);y<h;y++) for (let x=0;x<cols;x++) {
    const j=y*cols+x;
    if (frame.ch[j]!=='█') continue;
    const tileX=Math.ceil((x+1)*19/cols)-1;
    const tileY=v=>1+Math.ceil((v+1-horizon)*7/(H-horizon));
    if (ground(tileX,tileY(2*y)) || ground(tileX,tileY(2*y+1))) continue;
    if (frame.fg[j]===deep && (x+2*y)%11<6) frame.set(x,y,'░',blue,deep);
    if (frame.fg[j]===blue && (x+5*y)%13<4) frame.set(x,y,'░',ink('t'),blue);
  }
  return frame;
}

export const pixels={width:304,height:144};
const shadow=0x211834;
const tint=(a,b,k)=>Math.round((a>>16)*(1-k)+(b>>16)*k)<<16 |
  Math.round((a>>8&255)*(1-k)+(b>>8&255)*k)<<8 | Math.round((a&255)*(1-k)+(b&255)*k);

// The two unplayable rows at the north edge are the horizon. Reflections
// and the shoals change only with the tide, never with client frame rate.
function coast(r,{dawn,lit,goal}) {
  const sky=dawn?0x6969a9:0x813e83,apricot=dawn?0xffa380:0xff7867;
  const lens=goal.x*16+8,lamp=goal.y*16-33;
  for (let y=0;y<30;y++) {
    const base=y<17?tint(sky,apricot,y/17):tint(apricot,0xffc578,(y-17)/12);
    r.rect(0,y,304,1,base);
    // A fan through the haze. Foreground silhouettes cut into the light.
    if (lit) for (let x=0;x<lens;x+=2) {
      const dx=lens-x,d=Math.abs(lamp-y-dx*.13);
      if (d<2+dx*.087)
        r.rect(x,y,2,1,tint(base,0xfff398,(d<1+dx*.02 ? .43 : .26)+.54*x/lens));
    }
  }
  for (let i=0;i<14;i++) {
    const x=(i*97)%305-13,y=2+i*19%17;
    r.rect(x,y,9+i%3*7,1,0xff9a86).rect(x+5,y+1,16+i%4*4,1,0xf5787e);
  }
  for (let j=-13;j<=9;j++) {
    if (j===4 || j===8) continue;
    const w=Math.round(Math.sqrt(169-j*j));
    r.rect(180-w,21+j,2*w+1,1,j<1?0xfff4aa:0xffdc75);
  }
  // Windward headlands, two depths of cliffs and a pair of gulls.
  for (let x=0;x<304;x+=2) {
    const h=Math.floor(4+4*Math.sin(x*.038)+2*Math.cos(x*.19)+Math.cos(x*.55));
    if (h>0) r.rect(x,30-h,2,h,0xb35777);
    const edge=Math.floor(10-Math.min(x,304-x)*.15+1.4*Math.sin(x*.27));
    if (edge>0) r.rect(x,30-edge,2,edge,0x613969);
  }
  for (const [x,y] of [[69,10],[80,7],[238,16]])
    r.rect(x,y,3,1,0x552950).rect(x+3,y+1,2,1,0x552950).rect(x+5,y,2,1,0x552950);
  for (let y=30;y<144;y++) {
    const depth=(y-30)/114;
    const water=y<50?tint(0xb65982,0x345281,(y-30)/20):tint(0x345281,0x08233f,(y-50)/94);
    r.rect(0,y,304,1,water);
    if (y%3!==0) {
      const w=7+(y*13)%17+Math.floor(depth*23),left=180-(w>>1)+(y*37)%11-5;
      r.rect(left,y,w,1,tint(y%4?0xffb270:0xffdf77,0x504775,depth));
    }
  }
  for (let i=0;i<235;i++) {
    const x=i*89%307,y=31+(i*43+(i%9)*11+(dawn?7:0))%113;
    const c=tint(i%3?0xce7096:0xff937f,i%3?0x0b3960:0x326286,Math.min(1,(y-30)/44));
    r.rect(x,y,2+i*11%13,1,c);
    if (!(i%7)) r.rect(x+4,y-1,3,1,c);
  }
}

// Keep each navigable cell the same size in all four presentations.
function shore(r,{rows,dawn}) {
  const at=(x,y)=>rows[y]?.[x];
  const sea=c=>c==='~' || (c==='-' && !dawn);
  const walk=c=>c==='.' || c==='=' || (c==='-' && dawn);
  for (let j=2;j<9;j++) for (let i=0;i<19;i++) {
    const c=at(i,j),x=i*16,y=j*16,n=(i*97+j*37)%13;
    const left=at(i-1,j),right=at(i+1,j),up=at(i,j-1),down=at(i,j+1);
    if (sea(c)) {
      if (c==='-') r.rect(x,y+4+n%5,10,1,0x47b0bf).rect(x+8,y+3+n%5,6,1,0x8ad3d5);
      continue;
    }
    if (sea(down)) {
      r.rect(x-2,y+16,18,4,0x162643).rect(x+n,y+21,5,1,0x336681);
      if (c!=='=') r.rect(x+1,y+19,12,1,0x449eaa).rect(x+n,y+20,4,1,0x98d8d7);
    }
    if (c==='#') {
      const a=sea(left)?3:0,b=sea(right)?3:0;
      r.rect(x+a,y+2,16-a-b,14,0x302441).rect(x+a,y+6,13-a-b,7,0x503451)
        .rect(x+2+a,y+8,3,6,0x794361).rect(x+6,y+12,4,4,0x201c39);
      const high=sea(up) ? 3+n%6 : -1;
      r.rect(x+a,y-high,16-a-b,7+high,0x92516a).rect(x+3,y-high-1,9,3,0xcd7166)
        .rect(x+8,y-high,5-b,7+high,0x663958).rect(x+a,y+1-high,5,2,0xff9a78);
      for (let k=0;k<3;k++) {
        r.rect(x+3+k,y-high+3+2*k,5,2,0x75405c)
          .rect(x+12-k,y+6+k,3,1,0x422841);
      }
      if (sea(up) && n%2) {
        const top=y-high-17;
        r.rect(x+7,top,2,18,shadow);
        for (let k=1;k<=3;k++) {
          const h=top+k*4;
          r.rect(x+6-k,h-1,4+2*k,2,0x263757).rect(x+5-k,h+1,6+2*k,2,0x122646)
            .rect(x+5-k,h+1,2,1,0x50607b);
        }
      }
    } else if (c==='.') {
      r.rect(x,y,16,16,0x256059).rect(x,y,16,12,0x448553)
        .rect(x+n,y+3,3,2,0x7fa655).rect(x+2,y+n,1,2,0x9dd069);
      if (sea(up)) r.rect(x,y-1,16,2,0xa1cb62);
      if (sea(down)) r.rect(x,y+12,16,4,0x593549).rect(x+n,y+11,2,3,0x276659);
      const a=walk(left)?0:4,b=walk(right)?16:12;
      const m=walk(up)?0:4,p=walk(down)?16:12;
      r.rect(x+a,y+5,b-a,6,0xd99559).rect(x+5,y+m,6,p-m,0xd99559)
        .rect(x+5+n%4,y+6+n%3,2,1,0xffc476);
      if (!(n%3)) r.rect(x+13,y+2,2,2,0xffb44e);
    } else if (c==='=') {
      r.rect(x,y+2,16,13,0x432338);
      for (let k=0;k<4;k++) {
        const xx=x+k*4;
        r.rect(xx,y+2,3,11,k%2?0xb46241:0xd78246)
          .rect(xx,y+2,3,1,0xffba65).rect(xx+1,y+4+k,1,4,0x9d4e40);
      }
      for (const h of [0,12]) r.rect(x+1,y+h,4,6,0x382238).rect(x+1,y+h,4,2,0xf7a95b);
    } else {
      r.rect(x,y+1,16,14,0xba633d).rect(x,y+2,16,10,0xffbd6d)
        .rect(x+n,y+7,2,1,0xe58055).rect(x+8,y+5,3,1,0xffe6a6)
        .rect(x+1,y+12,14,1,0xff9d56).rect(x+n,y+14,3,1,0x76d3cb);
    }
  }
}

function beacon(r,x,y,built,lit) {
  if (!built) {
    r.rect(x-6,y-6,13,13,shadow).rect(x-1,y-5,3,11,0xffef71)
      .rect(x-5,y-1,11,3,0xffef71).light(x,y,16,.4);
    return;
  }
  const lamp=y-41;
  if (lit) r.light(x,lamp,30,.68);
  // Tapered masonry tower, striped paint, door and illuminated slit windows.
  for (let h=0;h<34;h++) {
    const w=5+Math.floor(h/10),row=y-30+h,red=h<6 || (h>=15 && h<23);
    r.rect(x-w-1,row,w*2+3,1,shadow).rect(x-w,row,w*2+1,1,red?0xa52a49:0xb6869a)
      .rect(x-w,row,w+2,1,red?0xf14d45:0xffd9a6).rect(x-w,row,2,1,red?0xff9661:0xfff4cd);
  }
  for (const h of [9,17])
    r.rect(x-2,y-30+h,4,5,shadow).rect(x-1,y-29+h,2,3,lit?0xffef63:0x61557b);
  r.rect(x-3,y-5,6,9,shadow).rect(x-9,y+4,19,2,shadow)
    .rect(x-9,lamp+7,19,4,shadow).rect(x-8,lamp+7,16,1,0xf39569)
    .rect(x-6,lamp-4,13,11,shadow).rect(x-5,lamp-3,11,8,lit?0xffbf36:0x415077)
    .rect(x-2,lamp-3,5,8,lit?0xffffd9:0x75b1be);
  for (const k of [-9,-4,4,9]) r.rect(x+k,lamp+2,1,6,shadow);
  r.rect(x-9,lamp+2,19,1,shadow);
  for (let k=0;k<6;k++) r.rect(x-8+k,lamp-5-k,17-2*k,1,k<2?shadow:0xe74644);
  r.rect(x-1,lamp-15,2,5,shadow).rect(x+1,lamp-15,6,3,0xff5950);
}

const sailor=loadGameAssets(packGameAssets({version:1,sprites:{coat:{
  glyph:'@',fg:15,palette:{W:0xfff8e4,B:0x1a2447,F:0xffbc88,R:0xff5845,Y:0xffc035,T:0x68d3de},
  rows:['   WWWWW   ','  WWWBWWW  ','  BBBBBBB  ',' WWWWWWWWW ','  BFFFFFB  ',
    '  FFBFBFF  ','  FFFFFFF  ','   RRRRRRR ','  YYWRWYY R',' YYYWWWYYY ',
    ' FFYWTWYFF ','   YYYYY   ','   BB BB   ','  BBB BBB  '],
}}})).sprite('coat','graphics');

export function bitmap(scene,r) {
  r.begin({background:shadow});
  coast(r,scene);
  shore(r,scene);
  for (const {x,y} of scene.trail) {
    const a=x*16+8,b=y*16+8;
    r.rect(a-3,b-4,7,9,0x184985).rect(a-1,b-3,3,2,0x73eeff).rect(a-1,b+2,3,2,0x73eeff)
      .light(a,b,10,.4);
  }
  beacon(r,scene.goal.x*16+8,scene.goal.y*16+8,scene.built,scene.lit);
  if (!scene.offline) r.sprite(sailor,scene.actor.x*16+3,scene.actor.y*16+1,{outline:shadow});
  return r.finish();
}

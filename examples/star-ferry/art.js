import {createBlockArt} from '@lowtolerance/taf/game/blocks';
import {assets} from './charts.js';

// A flooded caldera on two sides of the same planet. Chart coordinates
// stay fixed. The skyline gets the spare rows in a tall viewport.
const night={
  n:[0,16,0x080d25],b:[4,18,0x192d79],B:[12,63,0x465fe7],u:[0,17,0x0d193e],
  c:[6,31,0x198eab],C:[14,87,0x75f6f8],p:[5,97,0x8d55ac],P:[13,212,0xfd8ade],
  s:[8,60,0x514878,4],a:[7,146,0xb4bcd9],w:[15,231,0xfffbea],y:[11,220,0xffc643],
  o:[3,208,0xff9741],r:[1,160,0xe43d41],R:[9,210,0xff7569],g:[10,83,0x52ffa8],
  G:[2,35,0x14bd88],v:[4,55,0x431478],
};

function sky({dot,rect,stamp},w,h,sound) {
  const halo=sound?'P':'C',cloud=sound?'r':'p';
  const cx=Math.floor(w*(sound ? .33 : .68)),cy=Math.floor(h*.51),r=Math.min(Math.floor(w*.14),Math.ceil(h*.39));
  rect(0,0,w,h,'n');
  for (let y=0;y<h;y++) {
    if (y>=h*.54) rect(0,y,w,1,y<h*.76?'v':cloud);
    for (let x=(y*13+4)%17;x<w;x+=17) if ((x+y)%4) dot(x,y,(x*y+3)%7?'s':'w');
    // The crescent and its slanted ring change sides at the sound.
    const dy=y-cy;
    if (Math.abs(dy)<=r) {
      const dx=Math.round(Math.sqrt(r*r-dy*dy));
      rect(cx-dx,y,2*dx+1,1,halo);
      if (dx>1) rect(cx-dx+1,y,Math.max(0,Math.floor((r+dy)*dx/r)),1,cloud);
    }
  }
  if (h>=5) for (let x=-2*r;x<=2*r;x++) dot(cx+x,cy-Math.round(.24*x),'w');
  for (let x=0;x<w;x++) {
    const u=x/w;
    const d=Math.max(.82-3*Math.abs(u-.04),.53-3*Math.abs(u-.23),
      .33-3*Math.abs(u-.49),.74-3*Math.abs(u-.95),0);
    const k=Math.ceil(d*h);
    if (k>0) {
      rect(x,h-k,1,k,'b');
      dot(x,h-k,sound?'p':'B');
      rect(x,h-Math.ceil(.63*k),1,Math.ceil(.63*k),'n');
    }
  }
  if (h>=7) stamp(Math.floor(w*.12),h-7,['  C  ',' nnn ','  n  ',' nnB ',' nnB ','nnnnn','nnnnn']);
}

function chart(art,trip,w,H,tick,pixels) {
  const {dot,rect,stamp}=art,{game}=trip,sound=game.scene==='sound';
  const top=Math.max(2,Math.round(H*.24));
  const X=x=>Math.floor(x*w/15),Y=y=>top+Math.floor((y-1)*(H-top)/8);
  sky(art,w,top,sound);
  for (let y=top;y<H;y++) {
    const near=y-top<(H-top)*.5;
    rect(0,y,w,1,near?(sound?'v':'b'):'u');
    for (let x=(17*y+3)%11;x<w;x+=11) {
      if (y%3 && (x+y)%3) continue;
      const k=(x*5+y+tick)%15;
      rect(x,y,(x+y)%3+1,1,k===0?(sound?'P':'C'):near?(sound?'p':'c'):'b');
    }
  }
  const ready=!trip.remaining().length;
  for (let y=1;y<9;y++) for (let x=0;x<15;x++) {
    const kind=trip.tile(x,y),l=X(x),t=Y(y),dx=X(x+1)-l,dy=Y(y+1)-t;
    if (kind==='reef') {
      // Faceted rock with a foam line. Adjoining tiles share a waterline.
      if (dx<=3 || dy<3) {
        rect(l,t,dx,dy,'n');rect(l,t,dx,Math.ceil(.55*dy),'p');dot(l+dx-1,t,'a');
        if (dy>=3) dot(l,t+1,'s');
        if (dy>=3) rect(l,t+dy-1,dx,1,'c');
        continue;
      }
      for (let j=0;j<dx;j++) {
        const u=j/dx,k=Math.floor(dy*(.58-.49*Math.min(u*2,(1-u)*2)));
        rect(l+j,t+k,1,dy-k-1,u<.38?'s':u<.73?'p':'n');
        dot(l+j,t+k,u<.5?'P':'a');
        if (dy>=5) dot(l+j,t+dy-2,'n');
      }
      rect(l,t+dy-1,dx,1,'c');
    } else if (kind==='dock') {
      rect(l,t,dx,dy,'n');
      rect(l,t+dy-1,dx,1,ready?'g':'G');
      rect(l,t,dx,1,ready?'g':'G');
      rect(l+dx-1,t,1,dy,'G');
      if (dy>=4) dot(l+1,t+1,ready?'w':'g');
    }
  }
  for (const id of game.world.query('sprite')) {
    const {x,y}=trip.position(id),sx=(X(x+1)+X(x))>>1,sy=(Y(y+1)+Y(y))>>1;
    const name=game.world.get(id,'sprite');
    if (pixels) {
      pixels.sprite(assets.sprite(name,'graphics'),sx-4,sy-4).light(sx,sy,8,.44);
    } else if (name==='ferry') {
      const big=w>=60 && H>=30;
      stamp(sx-(big?2:1),sy-(big?3:2),big?
        ['  R  ',' wrw ','wwrww','rrrrr',' ooo ','  c  ']:[' w ',' ww','rrr',' o ']);
    } else if (w>=52 && H>=25) {
      stamp(sx-1,sy-1,[' y ','ywy',' o ']);
      if (w>=74 && H>=39) {
        dot(sx,sy+1,'y');dot(sx,sy+2,'o');dot(sx,sy-2,'y');
        if (tick%6<3) dot(sx+2,sy-2,'w');
      }
    } else stamp(sx-1,sy-1,[' y ','oyo']);
  }
}

export function textChart(trip,tier='ansi16',width=30,rows=9,tick=0) {
  const art=createBlockArt(width,rows,night,tier);
  chart(art,trip,width,rows*2,tick);
  const frame=art.finish();
  const ink=art.color;
  const deep=ink('u'),blue=ink('b'),edge=Math.max(2,Math.round(rows*2*.24));
  const tileY=y=>Math.ceil((y+1-edge)*8/(2*rows-edge));
  for (let y=0;y<rows;y++) for (let x=0;x<width;x++) {
    const j=y*width+x;
    if (frame.ch[j]!=='█') continue;
    const shade=frame.fg[j];
    if (2*y<edge) {
      if (shade===ink('n') && (x*29+y*17)%37===7) frame.set(x,y,'∙',ink('a'),shade);
      continue;
    }
    const tileX=Math.ceil((x+1)*15/width)-1;
    if (trip.tile(tileX,tileY(2*y)) || trip.tile(tileX,tileY(2*y+1))) continue;
    if (shade===deep && (x+2*y)%10<6) frame.set(x,y,'░',blue,deep);
    else if (shade===blue && (x-2*y+2*rows)%11<6) frame.set(x,y,'░',ink('c'),blue);
  }
  return frame;
}

export function pixelChart(trip,screen,tick) {
  screen.begin({background:night.n[2]});
  const rect=(x,y,w,h,ink)=>screen.rect(x,y,w,h,night[ink][2]);
  const dot=(x,y,c)=>rect(x,y,1,1,c);
  const stamp=(x,y,lines)=>lines.forEach((s,j)=>[...s].forEach((c,i)=>{if(c!==' ') dot(x+i,y+j,c);}));
  chart({dot,rect,stamp},trip,120,72,tick,screen);
  return screen.finish();
}

import {createBlockArt} from '@lowtolerance/taf/game/blocks';
import {createRenderer2D} from '@lowtolerance/taf/2d';

// Draw the silhouettes in ANSI first. Each swatch then gets independent
// indexed and RGB inks. The fourth value selects the shadow on DOS paper.
const palette={
  k:[0,16,0x090819],d:[0,17,0x18112e],v:[4,54,0x472874],b:[4,61,0x444ca6],
  B:[12,105,0x879cf6],s:[8,60,0x5b547c,4],m:[5,127,0x9d3b95],P:[13,211,0xf482ab],
  r:[1,124,0xa91e40],R:[9,203,0xff5255],f:[3,208,0xfa8127],y:[11,221,0xffce42],
  w:[15,230,0xfff5c9],a:[7,147,0xb0bce0],t:[6,30,0x218e9e],T:[14,87,0x69fff5],
  g:[2,35,0x16ae80],G:[10,121,0x7dffb1],p:[5,132,0xc3547d],o:[3,173,0xe59461],
};

// Rook, in profile. Keep the visor and sword apart even on a 40-column grid.
const knight=[
  '       rRRRRR     ',
  '    rRRRrrkRrr    ',
  '   rrkkk kkrrk    ',
  '  rkk  kBaaaak    ',
  ' rr    kBawwwak   ',
  '      kkBbabBBak  ',
  '      kkbkTTTTTk  ',
  '      kbskkkkak   ',
  '      kkBBabBak   ',
  '    krrrRRRRryk   ',
  '   krRakkssbBk    ',
  '  krrkBawwkbbBk   ',
  ' krrkBbaabBkBak   ',
  ' krrkbBBbskbbk    ',
  'krrrkkbbkkkfykk   ',
  'krRrkBkkffykkbk   ',
  'krrkkbbssk kbak   ',
  'rrk kbBk   kkBk   ',
  'rk  kbbk   kbBk   ',
  'k  kbbbak  kbbaak ',
  '   kkkkkk  kkkkkk ',
];
const helm=[
  '  rRRr   ',' r kkak  ','  kBawk  ','  kkTTk  ',' rrkBak  ',
  'krRaBkk  ','rrkbbak  ','rkkfyk   ','r kb bk  ',' kbb kba ',
];
const dragon=[
  '                          yyw    ',
  '                        yyyk     ',
  '             y        fyfkk   fy ',
  '            yf      fffkk   fyfk ',
  '           rfk   rrffkk  ffffkk  ',
  '          RrrkrrRRrrk rrrrkk     ',
  '       RRRRrRrrrkrRRRRRkk   ff   ',
  '      RrRRRRrrkkRrrrkkkrrrrkk    ',
  '    rRrkkrrrkkkyRRrrrRRrrkk      ',
  '   rRrrkkkywykrrrRrrrkkk  Rrf    ',
  '  RRRrrrkkkyrRRrkrrkkRrrRrrk     ',
  ' RRRRrrRRRrrrrrkkkRrrkRrkk       ',
  'rRkrrrRrrrkkkkyykRRRrrrkk  fr    ',
  'rrkrrrkkkywkkkykrRrrrrkrRRrk     ',
  'krrkywwkkwkkkkrRRrrkkkrrkk       ',
  ' kkk wkkkkrRRrrRrkkk Rrrk        ',
  '      krrRRrrrkkk   krrk         ',
  '   wkwrRRrrkkk     krrk          ',
  '  rRRRrrkk         kk            ',
  '   kkkk                          ',
];
const wyrm=[
  '          yfy   ','     f  fyk  yf ','    rrrfrkrrkk  ','   RRrrRRrrrkr  ',
  '  rRkkywkrRrkk  ',' rRrrrykrrkkrr  ','RkrRrrkkrrrkk   ','rrkwwkkryrrrk   ',
  ' k wkrRrrkk     ','  wrrrkk        ','  rkk           ',
];

// Shapes share the same 80 by 40 design grid in every tier. Rasterize at
// the actual output size, including fractional edges on odd terminal sizes.
function painter(width,height,put) {
  const X=x=>Math.round(x*width/80),Y=y=>Math.round(y*height/40);
  const rect=(x,y,w,h,c)=>{
    const l=X(x),t=Y(y),dx=X(x+w)-l,dy=Y(y+h)-t;
    if (dx>0 && dy>0) put(l,t,dx,dy,c);
  };
  const dot=(x,y,c)=>put(X(x),Y(y),Math.max(1,X(1)),Math.max(1,Y(1)),c);
  function line(x,y,u,v,c,size=1) {
    const n=Math.max(1,Math.abs(X(u)-X(x)),Math.abs(Y(v)-Y(y)));
    for (let j=0;j<=n;j++) {
      const px=x+(u-x)*j/n,py=y+(v-y)*j/n;
      if (size===1) dot(px,py,c);
      else rect(px,py,size,size,c);
    }
  }
  function stamp(x,y,rows,scale=1) {
    for (let j=0;j<rows.length;j++) {
      const row=rows[j];
      for (let a=0,b;a<row.length;a=b) {
        b=a+1;
        while (row[b]===row[a]) b++;
        if (row[a]!==' ') rect(x+scale*a,y+scale*j,scale*(b-a),scale,row[a]);
      }
    }
  }
  function oval(x,y,rx,ry,c) {
    for (let j=Y(y-ry);j<Y(y+ry);j++) {
      const d=((j+.5)*40/height-y)/ry;
      const w=rx*Math.sqrt(Math.max(0,1-d*d));
      put(X(x-w),j,X(x+w)-X(x-w),1,c);
    }
  }
  return {rect,dot,line,stamp,oval,small:width<60 || height<=32,width,height};
}

function horizon(p,s,t) {
  const {rect,dot,oval,line}=p;
  const dawn=s.ending==='share',frost=s.ending==='brood';
  const sky=dawn?'bBBttTTTTyyyyyyooooo':frost?'ddvvbbbBBBBttttTTTTT':'ddvvvmmmppPPRRRffooo';
  for (let y=0;y<30;y++) rect(0,y,80,1,sky[Math.min(y,sky.length-1)]);
  for (let j=0;j<18;j++) dot(j*31%79,j*19%10,j%4?'B':'w');
  // Eclipse framed between the two fighters. A split ending opens the sky.
  oval(32,10,10,10,dawn?'T':frost?'b':'r');
  oval(32,10,8.8,8.8,dawn?'w':frost?'T':'y');
  if (!dawn) oval(31,9,7.5,7.5,'k');
  for (const [x,y,n] of [[0,5,15],[12,7,15],[35,11,14],[24,15,17],[3,13,8],[46,6,8]]) {
    rect(x,y,n,1,dawn?'w':frost?'B':'P');
    rect(x+3,y-1,n/2,1,dawn?'T':'m');
  }
  for (let x=0;x<80;x++) {
    const edge=20-5*Math.abs(Math.sin(x*.17))-3*Math.cos(x*.31);
    rect(x,Math.floor(edge),1,30,frost?'b':'m');
    rect(x,Math.floor(edge)+4,1,24,'v');
  }
  function spire(x,base,w,h) {
    rect(x,base,w,h,'d');
    rect(x,base,1,h,'b');
    for (let i=0;i<w;i++) rect(x+i,base-Math.min(i,w-i-1)*2-1,1,w,'k');
    for (let y=base+2;y<base+h-1;y+=4) {
      dot(x+1,y,frost?'B':'y');
      if (w>=5) dot(x+3,y+1,dawn?'w':'f');
    }
  }
  for (const [x,y,w] of [[0,15,7],[5,18,4],[9,21,5],[22,23,5],[29,20,4],[33,17,5],[38,21,4],[42,19,3],[47,23,6]])
    spire(x,y,w,31-y);
  line(35,13,35,9,'k');rect(35,9,4,1,'r');rect(36,10,2,1,'R');
  // Below the deck, light catches the broken masonry.
  rect(0,29,80,11,frost?'b':'r');
  for (let x=0;x<80;x+=3) {
    rect(x,29,3,(x*7)%6+2,'d');
    rect(x,37+(x%3),3,4,frost?'t':'f');
    if ((x+t)%7<3) rect(x,38,2,1,frost?'T':'y');
  }
}

function bridge({rect,dot,line},dawn) {
  for (let i=-4;i<80;i+=20) {
    rect(i,33,9,7,'k');
    for (let j=0;j<4;j++) {
      rect(i-j,34+j,9+2*j,1,'d');
      dot(i-j,34+j,'b');
    }
    line(i+2,35,i+2,39,'b');
    dot(i+6,37,'m');
  }
  rect(0,32,80,3,'k');
  for (let i=0;i<80;i+=6) {
    rect(i,32,5,1,dawn?'T':'o');
    rect(i,33,5,1,i%4?'b':'s');
    if (i%4) dot(i+2,34,'v');
  }
}

function rook(p,s,t,phase) {
  const {stamp,rect,dot,line,oval,small}=p;
  const swing=s.action==='slash'?phase:0;
  const x=4+Math.round(16*swing),y=11;
  if (s.stage==='lost') {
    oval(14,31,10,1,'k');stamp(9,26,['  aaa ',' bBawk',' kkTTk',' kbakk','kkkkkk']);return;
  }
  oval(x+10,31,12,1,'d');
  for (let i=0;i<13;i++) {
    const u=x+9-i,v=20+Math.floor(Math.sin(i*.35+t*.26)*1.4)+Math.floor(i/3);
    rect(u,v,1,5-i%3,'r');dot(u,v,'R');
  }
  if (small) stamp(x,y,helm,2);
  else stamp(x,y,knight);
  const guard=s.action==='brace' && phase>0;
  const blade=s.hero.inventory.equipped.hand==='blade';
  const hx=x+15,hy=25,ex=hx+Math.round(9+7*swing),ey=10+Math.round(11*swing);
  if (['shop','forge','skill'].includes(s.stage)) {
    rect(hx-2,hy-3,4,3,'b');rect(hx-1,hy-3,3,2,'a');
  } else {
    line(hx,hy,ex,ey,'k',2);
    line(hx+1,hy,ex+1,ey,blade?'y':'T');
    line(hx,hy,ex,ey,'w');
    line(hx-2,hy-2,hx+3,hy+1,'f',2);
    rect(hx,hy,2,2,'y');
  }
  if (s.hero.inventory.equipped.charm) rect(x+11,21,2,2,'T');
  if (guard) {
    oval(x+18,23,5,9,'T');oval(x+17,23,5,8,'b');
    line(x+17,17,x+17,29,'w');line(x+14,21,x+20,21,'T');
  }
  if (s.hero.inventory.equipped.body) stamp(x+5,23,[' yyy ','yBByy','yBBfy',' fff ']);
}

function ashwing(p,s,t,phase) {
  const {rect,dot,line,stamp,oval,small}=p;
  const bow=s.enemy===0?5:0,dx=-Math.round(3*phase),dy=bow+Math.round(Math.sin(t*.32));
  // Back wing, ribs and membrane. The jaw is a separate silhouette.
  for (let x=57;x<80;x++) {
    const h=Math.floor((80-x)*.85);
    rect(x,h,1,32-h,'k');
    rect(x,h+1,1,12-(x%8),'r');
    dot(x,h,'R');
  }
  line(78,1,70,16,'k',2);
  line(77,1,63,16,'R');
  for (let y=12;y<32;y++) {
    const l=62+Math.round(Math.sin((y-13)*.21)*4)-(y-12)*.45;
    rect(l,y,80-l,1,'k');
    rect(l+1,y,10,1,'r');
    rect(l+1,y,4,1,y%3?'f':'y');
    rect(l+5,y,2+y%4,1,y%4?'d':'R');
    rect(l+13,y,4+(y%3),1,y%3?'d':'r');
  }
  const x=41+dx,y=6+dy;
  if (small) {
    stamp(x,y,wyrm,2);
    rect(x+12,y+8,4,2,'y');
    rect(x+5,y+14,2,2,'w');
  } else {
    stamp(x,y,dragon);
    rect(x+9,y+8,6,3,'k');
    rect(x+10,y+9,4,1,'y');
    dot(x+11,y+9,'w');
    if (t%41===32) rect(x+10,y+9,4,1,'r');
  }
  // A visible throat glow warns of the next breath before the player acts.
  const hot=s.stage==='duel' && [1,4].includes(s.turn%5);
  if (hot) {
    oval(x+7,y+16,5,1.5,'f');
    rect(x+2,y+16,5,1,'y');
    for (let i=0;i<4;i++) dot(x-i*2,y+15-(t+i)%5,'y');
  }
  for (const l of [52,69]) {
    stamp(l,26,['    rRRRr  ','  rRRRrrrk ',' rRrrkrkrkk','kfykyykyyrk','yfkyfkyfkkk','w  w  w    ']);
  }
  if (s.ending==='share' || s.ending==='brood') {
    oval(43,28,3.6,4,'y');oval(42,28,2,3,'w');
    stamp(39,26,[' kkkk ','krRryk','kkyykk',' rrr  ']);
  }
}

function forge(p,s,t) {
  const {rect,dot,line,oval,stamp}=p;
  rect(0,0,80,40,'d');
  for (let y=0;y<40;y+=4) for (let x=(y%8?-5:0);x<80;x+=11) {
    rect(x,y,10,3,'v');rect(x+1,y+1,9,2,'d');dot(x+2,y+1,'s');
  }
  // A vaulted oven with an illuminated arch and two suspension chains.
  oval(56,19,21,18,'k');oval(56,19,19,16,'s');oval(56,19,17,15,'k');
  oval(56,20,15,14,'r');rect(41,19,30,13,'r');
  for (let i=0;i<=12;i++) {
    const a=i*Math.PI/12;
    line(56+17*Math.cos(a),19-15*Math.sin(a),56+20*Math.cos(a),19-18*Math.sin(a),'d');
  }
  for (let x=41;x<71;x++) {
    const k=(x-56)/15,h=14-7*k*k+Math.sin(x*2+t*.62)*2+Math.sin(x*.7-t*.5)*3;
    rect(x,Math.floor(30-h),1,17,'R');
    rect(x,Math.floor(32-h*.84),1,13,'f');
    rect(x,Math.floor(32-h*.54),1,10,'y');
    rect(x,Math.floor(31-h*.33),1,9,'w');
  }
  for (const x of [5,30,75]) {
    rect(x,0,2,31,'k');
    for (let y=1;y<32;y+=4) {
      rect(x-1,y,4,3,'s');rect(x,y,2,2,'k');dot(x+2,y+1,'o');
    }
  }
  rect(0,31,80,9,'k');
  for (let i=0;i<80;i+=5) {rect(i,31,4,1,'o');rect(i+2,33,4,2,'v');}
  for (const x of [39,46,64,69]) {
    line(x,30,x+4,35,'k',2);line(x+4,35,x+4,39,'k',2);
  }
  // Smith's anvil, horn, pedestal, tongs and the blade as it heats.
  for (let j=0;j<5;j++) rect(24+2*j,23+j,32-2*j,1,'k');
  rect(24,23,32,1,'a');rect(34,24,21,1,'s');
  rect(38,26,12,5,'k');rect(39,27,3,3,'b');rect(36,30,17,2,'s');
  const hot=s.stage==='skill';
  rect(22,21,31,2,hot?'y':'r');rect(30,21,22,1,hot?'w':'f');
  rect(28,19,2,6,'f');rect(29,20,1,3,'y');
  const swing=Math.sin(t*.4);
  const a=35+Math.round(3*swing),b=10+Math.round(5*swing);
  line(18,23,a,b,'k',3);line(18,23,a,b,'o');
  rect(a-3,b-3,9,7,'k');rect(a-2,b-2,7,5,'s');rect(a-2,b-2,7,1,'a');
  rect(a+2,b+2,3,1,'R');
  stamp(62,33,['  kkkkyyy ','  ryfyfffy',' rrffyyofy','  rrrffff ']);
}

function scene(p,s,t,progress,reduced) {
  const smith=['shop','forge','skill'].includes(s.stage);
  const strike=!reduced && s.turn>0 && progress<1;
  const wind=strike?Math.sin(progress*Math.PI):0;
  if (smith) forge(p,s,t);
  else {
    horizon(p,s,t);
    bridge(p,s.ending==='share');
    ashwing(p,s,t,wind);
  }
  rook(p,s,t,wind);
  if (strike && s.action==='flare') {
    const at=22+Math.round(21*Math.min(1,progress*1.6));
    p.line(at-9,21,at,19,'b',3);p.line(at-7,21,at,19,'T');
    p.oval(at,19,4,3,'T');p.oval(at,19,2,2,'w');
  }
  if (strike && s.action==='brace' && [1,4].includes((s.turn-1)%5)) {
    for (let i=0;i<22;i++) {
      const spread=Math.max(1,Math.ceil((22-i)*.22*wind)),y=22+Math.round(Math.sin(i+2*t)*wind);
      p.rect(26+i,y-spread,1,spread*2,'R');p.rect(26+i,y-spread+1,1,spread,'y');
    }
  }
  for (let i=0;i<23;i++) {
    const x=(i*19+4+Math.floor(t/6))%80,y=39-(i*13+Math.floor(t/2))%27;
    if (x<5 || (x>27 && x<45) || x>71) p.dot(x,y,i%4?'f':'w');
  }
}

export function cells(s,tier='ansi16',cols=80,rows=20,t=0,progress=1,reduced=false) {
  const art=createBlockArt(cols,rows,palette,tier);
  scene(painter(cols,2*rows,art.rect),s,reduced?0:t,progress,reduced);
  const frame=art.finish();
  // Shade only solid backgrounds. Half-block details retain both inks.
  const shade=art.color('v'),dark=art.color('d'),base=art.color('b');
  for (let j=0;j<rows*cols;j++) {
    if (frame.ch[j]!=='█') continue;
    const x=j%cols,y=Math.floor(j/cols);
    if (frame.fg[j]===shade && y<rows*.42 && (x+3*y)%17<9)
      frame.set(x,y,'░',art.color('P'),shade);
    if (frame.fg[j]===dark && y>rows*.85) frame.set(x,y,'░',base,dark);
  }
  return frame;
}

export const size={width:320,height:160,tier:'graphics'};
export function bitmap(s,t=0,progress=1,reduced=false,screen=createRenderer2D(size)) {
  screen.begin({background:palette.k[2]});
  const p=painter(size.width,size.height,(x,y,w,h,c)=>{
    if (w>0 && h>0) screen.rect(x,y,w,h,palette[c][2]);
  });
  scene(p,s,reduced?0:t,progress,reduced);
  // Pixel-tier additive glow. Positions track the same scene and timing.
  const hot=['shop','forge','skill'].includes(s.stage);
  screen.light(hot?216:128,hot?94:40,hot?105:70,hot ? .52 : .28);
  screen.light(94,65,48,.38);
  if (s.action==='flare' && !reduced && progress<1)
    screen.light(88+84*Math.min(1,progress*1.6),76,50,.7);
  return screen.finish();
}

import {createSurface} from '@lowtolerance/taf';
import {createRig} from '@lowtolerance/taf/game';
import {roofs,goal} from './course.js';

const camera=s=>Math.max(0,Math.min(544,Math.floor(s.x-90)));

// VGA foreground, xterm index and RGB. The same silhouette and lighting
// choices survive at every depth, including bold-as-bright BBS terminals.
const night=[0,232,0x0c0920], navy=[4,17,0x231652], violet=[5,54,0x65228b],
  plum=[5,90,0x9d277f], rose=[13,204,0xff5691], fire=[9,202,0xff6640],
  gold=[11,221,0xffcd54], cream=[15,230,0xfff4b3], brick=[1,161,0xb92c5d],
  steel=[4,18,0x242561], blue=[12,63,0x605fee], teal=[6,31,0x176f9f],
  ice=[14,87,0x5beffc], snow=[15,231,0xf5ffff], mint=[10,84,0x5cffac];

// Paint in square half-cells. A shade, star or mullion belongs to a whole
// cell and is automatically erased when a layer crosses either half.
function canvas(width,height,tier) {
  const frame=createSurface(width,height/2);
  const pixels=new Array(width*height),details=new Array(pixels.length/2);
  const color=p=>tier==='truecolor' ? p[2]|0x1000000 : p[tier==='indexed256'?1:0];
  function dot(x,y,ink) {
    if (x<0 || y<0 || x>=width || y>=height) return;
    pixels[y*width+x]=ink;
    details[(y>>1)*width+x]=null;
  }
  function box(x,y,w,h,ink) {
    for (let j=Math.max(0,y);j<Math.min(height,y+h);j++)
      for (let i=Math.max(0,x);i<Math.min(width,x+w);i++) dot(i,j,ink);
  }
  function mark(x,y,glyph,fg,bg) {
    if (x>=0 && x<width && y>=0 && y<height) details[(y>>1)*width+x]=[glyph,fg,bg];
  }
  function finish() {
    for (let y=0;y<height;y+=2) for (let x=0;x<width;x++) {
      const detail=details[(y>>1)*width+x];
      if (detail) {
        frame.set(x,y>>1,detail[0],color(detail[1]),color(detail[2]));
        continue;
      }
      const top=color(pixels[y*width+x]),bottom=color(pixels[(y+1)*width+x]);
      // Classic terminals only have eight backgrounds. Keep bright ink
      // in the foreground, preserving the gold under a white highlight.
      if (top===bottom) frame.set(x,y>>1,'█',top,0);
      else if (tier==='ansi16' && bottom>=8 && (top<8 || top===15)) frame.set(x,y>>1,'▄',bottom,top&7);
      else frame.set(x,y>>1,'▀',top,tier==='ansi16'?bottom&7:bottom);
    }
    return frame;
  }
  return {width,height,dot,box,mark,finish};
}

function sundown({width:w,height:h,dot,mark}) {
  const cx=Math.round(w*.68),cy=Math.round(h*.34),r=Math.round(Math.min(w*.216,h*.29));
  const sky=[[night],[navy,'░',night],[navy,'▒',night],[navy],
    [violet,'░',navy],[violet,'▒',navy],[violet,'▓',navy],[plum],
    [rose,'░',plum],[fire,'▒',plum],[fire,'▓',brick]];
  for (let x=0;x<w;x++) for (let y=0;y<h;y+=2) {
    // The inner bands rise in an arc around the sun.
    const halo=Math.max(0,1-((x-cx)/(r*1.8))**2);
    const [ink,ch,bg]=sky[Math.min(10,Math.floor(y*15/h+halo*2.9))];
    dot(x,y,bg??ink);
    dot(x,y+1,bg??ink);
    if (ch) mark(x,y,ch,ink,bg);
    if ((x*11+(y>>1)*23)%43===4 && y<h*.3 && Math.abs(x-cx)>r)
      mark(x,y,x%3?'·':'∙',x%2?blue:snow,bg??ink);
  }
  // Thin wind-sheared clouds catch the reflected light.
  for (const [x,y,span] of [[.23,.31,.13],[.38,.37,.11],[.84,.43,.2],[.14,.48,.3]]) {
    const left=Math.round(w*x),length=Math.round(w*span);
    for (let i=0;i<length;i++) dot(left+i,Math.round(h*y),i<length/3?violet:rose);
  }
  for (let y=-r;y<=r;y++) {
    const t=y/r;
    if (t>=0 && y%Math.ceil(r*.25)===1) continue;
    const span=Math.round(Math.sqrt((r+.1)**2-y*y));
    const tone=t<-.82 ? cream : t<-.28 ? gold : t<.38 ? fire : rose;
    for (let x=-span;x<=span;x++) dot(cx+x,cy+y,tone);
  }
}

// Width in compact columns, crown height as a percentage of the view,
// and one of three silhouettes (spire, stepped tower or flat parapet).
const horizon=[[4,53,0],[5,39,1],[3,44,2],[5,51,0],[4,35,2],[3,57,0],[5,62,0],[4,59,2],[4,46,0],[3,43,2]];
const highrise=[[6,58,2],[4,66,0],[5,48,1],[4,61,2],[5,68,0],[4,64,0],[6,62,2],[6,53,1]];
function skyline({width:w,height:h,dot,box,mark},scroll,near) {
  const line=near?highrise:horizon,wall=near?night:navy;
  const step=Math.max(2,Math.round(Math.min(w/40,h/22)*2));
  for (let i=0,left=-scroll;left<w;i++) {
    const [columns,percent,style]=line[i%line.length];
    const span=Math.round(columns*w/40),right=left+span;
    if (right>0) {
      const top=Math.round(h*percent/100),mid=left+(span>>1);
      box(left,top,span,h-top,wall);
      if (style) box(left+1,top-step+1,span-2,step,wall);
      if (style===1) {
        const spire=top-Math.round(h*.22);
        box(mid-1,top-2*step,2,step,wall);
        box(mid,spire,1,top-spire,night);
        dot(mid,spire,near?fire:rose);
      }
      if (!near) {
        box(right-1,top,1,h-top,violet);
        if (style===2) {
          for (let x=left+1;x<right-1;x+=3) box(x,top,1,h-top,blue);
        } else {
          for (let y=top+1;y<h*.75;y+=step)
            box(left+1,y,span-3,1,(i+y)%3?blue:plum);
        }
      } else {
        for (let y=top+(top%2);y<h;y+=2) mark(left,y,'░',steel,night);
        if (style===1) {
          for (let y=top+(top%2);y<top+step*2;y+=2) mark(left,y,'▐',rose,night);
          box(left+1,top,span-2,1,teal);
        }
        for (let y=top+2;y<h;y+=step) {
          for (let x=left+2;x<right-1;x+=2) {
            if ((x-left+y-top+i)%4) dot(x,y,(x-left+y-top+i)%5 ? steel : i%2 ? teal : blue);
          }
        }
      }
    }
    left=right;
  }
}

function district(p,scroll) {
  const {width:w,height:h,box,dot}=p;
  const project=tile=>Math.round(tile*w/20)-scroll;
  const rail=Math.max(1,Math.round(h/30)),bay=Math.round(w/8);
  for (const [a,b,top] of roofs) {
    const left=project(a),right=project(b),y=Math.round(h*top/10);
    if (right<=0 || left>=w) continue;
    const length=right-left;
    box(left,y,length,h-y,night);
    box(left,y,length,rail,gold);
    box(left,y+rail,length,rail,brick);
    for (let x=left+1;x<right-2;x+=bay) {
      const size=Math.min(bay-2,right-1-x);
      const beam=y+rail*2+1;
      for (let j=beam+1;j<h;j++) {
        dot(x,j,steel);
        dot(x+size-1,j,steel);
        const diagonal=(j-beam)%size;
        if (!diagonal) box(x,j,size,1,steel);
        else dot(x+((x-left-1)/bay%2 ? size-1-diagonal : diagonal),j,teal);
      }
      box(x,beam,size,1,teal);
      dot(x,beam,ice);
    }
    if (b*16<goal) {
      // Paint a pair of flight chevrons on the lip of each takeoff.
      const size=Math.max(1,Math.round(Math.min(w/48,h/20)));
      box(right-2*size-2,y-2*size-2,2*size+2,2*size+2,night);
      for (let i=0;i<2;i++) for (let j=-size;j<=size;j++)
        dot(right-1-i*(size+1)-Math.abs(j),y-1-size+j,cream);
    }
  }
  const x=project(goal/16),y=Math.round(h*.7),size=Math.max(1,Math.round(Math.min(w/36,h/18)));
  const light=y-Math.round(h*.48);
  box(x,light,1,y-light,teal);
  box(x-size,light,2*size+1,2*size+1,night);
  box(x-size+1,light+1,2*size-1,2*size-1,mint);
  dot(x,light,teal);
}

// Nearer views have room to hinge each boot and arm independently. The
// smaller figure uses a single bright pixel for each glove, visor and boot.
function courierSprite(square,pose,phase,large) {
  const stride=pose==='reach'||pose==='bolt',lift=pose==='lift'||pose==='drop';
  const crouch=pose==='brace'||pose==='bolt';
  const lean=stride||lift||pose==='push'?1:0;
  if (pose==='bolt') {
    for (let i=-7;i<-1;i++) {
      square(i,2,teal);
      if (i%2) square(i,0,ice);
    }
  }
  if (large) {
    const back=stride?-3:pose==='push'?0:-2,front=pose==='push'?0:2;
    const hip=crouch?2:3;
    const knee=pose==='lift'?3:pose==='drop'?2:1;
    const heel=pose==='push'||lift?2:pose==='bolt'?1:0;
    for (let j=heel;j<hip;j++) square(back,j,blue);
    for (let j=knee;j<=hip;j++) square(front,j,teal);
    square(back,heel,ice);
    square(back+1,heel,teal);
    square(-1,hip-1,teal);
    square(-2,hip-1,blue);
    square(1,hip-1,ice);
    square(front,knee-1,snow);
    square(front+1,knee-1,snow);
    for (let i=-1;i<=1;i++) {
      square(i,hip,navy);
      square(i+lean,hip+1,i===1?ice:teal);
      square(i+lean,hip+2,i===1?snow:ice);
    }
    square(lean-2,hip+1,blue);
    square(lean-2,hip,ice);
    square(lean+2,hip+1,teal);
    square(lean+3,hip+(lift?3:2),ice);
    for (let i=pose==='bolt'?11:7;i>0;i--) {
      const j=hip+3+(i>2 && (phase+i*3)%24<12?1:0);
      square(lean-i,j,i>4?fire:gold);
      if (i<5) square(lean-i,j-1,brick);
    }
    square(lean,hip+3,gold);
    square(lean+1,hip+3,fire);
    for (let i=-1;i<=2;i++) {
      square(lean+i,hip+4,i<1?steel:ice);
      square(lean+i,hip+5,i===-1?gold:snow);
    }
    square(lean,hip+6,snow);
    square(lean+1,hip+6,snow);
    return;
  }
  const back=stride?-2:pose==='push'?0:-1,front=pose==='push'?0:1;
  square(back,pose==='push'||lift?1:0,ice);
  square(back+1,1,steel);
  square(0,1,teal);
  square(front,lift?2:1,teal);
  square(front,lift?1:0,snow);
  const chest=crouch?1:2;
  square(-1,chest,blue);
  square(0,chest,ice);
  square(lean+1,chest+(pose==='lift'?1:0),ice);
  for (let i=crouch?6:4;i>0;i--) {
    const ripple=i>=3 && (phase+i*4)%24<12 ? 1:0;
    square(lean-i,chest+1+ripple,i>2?fire:gold);
  }
  square(lean,chest+1,gold);
  square(lean,chest+2,steel);
  square(lean+1,chest+2,ice);
  square(lean,chest+3,snow);
  square(lean+1,chest+3,snow);
}

function runner({width:w,height:h,dot},frame,scroll,reduced) {
  const {s}=frame,pose=reduced?'stand':frame.sprite;
  const x=Math.round((s.x+5)*w/320)-scroll,y=Math.round((s.y+26)*h/160)-1;
  const large=h>=32;
  const scale=large?Math.max(1,Math.min(w/78,h/42)):1;
  const pixels=[];
  // The local origin is the midpoint between the feet. Mirror the whole
  // silhouette, including the windblown scarf, when the courier turns.
  function square(dx,dy,color) {
    for (let i=Math.round(dx*scale);i<Math.round((dx+1)*scale);i++)
      for (let j=Math.round(dy*scale);j<Math.round((dy+1)*scale);j++)
        pixels.push([x+s.facing*(i-Math.floor(scale/2)),y-j,color]);
  }
  courierSprite(square,pose,reduced?0:s.tick,large);
  // Outline against the changing city without painting over the roof below.
  for (const [i,j] of pixels) {
    dot(i-1,j,night);
    dot(i+1,j,night);
    dot(i,j-1,night);
    if (j<y) dot(i,j+1,night);
  }
  for (const [i,j,color] of pixels) dot(i,j,color);
}

export function cells(frame,tier='ansi16',reduced=false,cols=40,rows=10) {
  const p=canvas(cols,rows*2,tier),scroll=Math.floor(camera(frame.s)*cols/320);
  sundown(p);
  skyline(p,reduced?0:Math.floor(scroll*.16),false);
  skyline(p,reduced?0:Math.floor(scroll*.4),true);
  district(p,scroll);
  runner(p,frame,scroll,reduced);
  return p.finish();
}

const rig=createRig({bones:[
  {name:'spine',length:8},
  {name:'arm',length:5,parent:'spine'},{name:'elbow',length:5,parent:'arm'},
  {name:'farArm',length:5,parent:'spine'},{name:'farElbow',length:5,parent:'farArm'},
  {name:'upper',length:7},{name:'knee',length:7,parent:'upper'},
  {name:'farUpper',length:7},{name:'farKnee',length:7,parent:'farUpper'},
]});

function courier(r,{s,pose,cue},reduced) {
  const feet=s.y+26,root={x:s.x+5,y:feet-(s.motion==='land'?9:13)};
  const flip=x=>root.x+s.facing*(x-root.x);
  // Pin the feet while bracing or standing, even halfway through a crossfade.
  if (s.motion==='idle' || s.motion==='land') {
    for (const [end,dx] of [['farKnee',-4],['knee',4]]) {
      pose=rig.solveIK({pose,root,end,target:{x:root.x+dx,y:feet-1}}).pose;
    }
  }
  const bones=rig.forward(pose,root),x=flip(bones.spine.endX),y=bones.spine.endY;
  function limb(name,width,color) {
    const b=bones[name],n=Math.ceil(Math.hypot(b.endX-b.x,b.endY-b.y));
    for (let i=0;i<=n;i++) {
      r.rect(flip(b.x+(b.endX-b.x)*i/n)-(width>>1),b.y+(b.endY-b.y)*i/n-(width>>1),width,width,color);
    }
  }
  const shadow=0x111029;
  if (!reduced && s.motion==='dash')
    for (let i=0;i<4;i++) r.rect(x-(s.facing>0?25:0),y+i*3,25-i*3,1,0xffb173);
  for (const name of ['farArm','farElbow','farUpper','farKnee']) limb(name,3,shadow);
  limb('spine',7,shadow);
  limb('spine',5,0x16b7c6);
  limb('upper',4,shadow);
  limb('knee',3,0x21416a);
  r.rect(flip(bones.knee.endX)-2,bones.knee.endY-1,5,2,0x85fbff);
  for (let i=0;i<17;i++) {
    const dy=reduced ? 0 : Math.sin(i*.45-s.tick*.32)*i*.14;
    r.rect(x-i*s.facing,y+dy,2,i<9?3:2,i<8?0xffdd56:0xff5e43);
  }
  limb('arm',3,0x126091);
  limb('elbow',3,0x57f6ed);
  r.rect(x-4,y-7,8,7,shadow).rect(x-3,y-8,6,2,0xfff4bf)
    .rect(x-4,y-6,8,2,0xffae43).rect(x+(s.facing===1?0:-4),y-4,5,2,0x6efff0);
  const age=s.tick-1-cue?.tick;
  if (!reduced && age<5 && (cue.name==='step' || cue.name==='impact'))
    r.rect(root.x-6*s.facing,feet-age,5-age,1,0xffdd95);
}

export function bitmap(frame,r,reduced) {
  const scroll=camera(frame.s);
  r.begin({x:scroll}).layer(0);
  for (let y=0;y<120;y+=3) {
    const t=y/120;
    r.rect(0,y,320,3,((33+210*t)<<16)|((22+65*t)<<8)|Math.floor(75+55*t));
  }
  for (let i=1;i<55;i++) r.rect(i*73%320,i*43%60,1,1,0xdfc5d8);
  for (let y=-27;y<=27;y++) {
    if (y>0 && y%6===1) continue;
    const w=Math.round(Math.sqrt(28*28-y*y));
    r.rect(232-w,47+y,2*w,1,y<0?0xffe797:0xffac69);
  }
  // Two depths of skyline slide more slowly than the player's rooftops.
  for (let layer=0;layer<2;layer++) {
    r.layer(reduced ? 0 : layer ? .45 : .18);
    for (let i=0;i<38;i++) {
      const x=17*i,top=53+layer*27+(i*23)%37,wall=layer?0x1c1b40:0x4b2d64;
      r.rect(x,top,16,160-top,wall).rect(x+2,top-5,12,6,wall);
      if (i%3===0) r.rect(x+5,top-18,1,15,wall).rect(x+5,top-19,1,2,0xff5962);
      for (let j=0;j<18;j++) if ((j*i+5)%4!==1)
        r.rect(x+2+(j%3)*5,top+3+Math.floor(j/3)*7,2,3,layer?0x39588a:0xb85e91);
    }
  }
  r.layer(1);
  for (const [a,b,top] of roofs) {
    const x=a*16,y=top*16,w=(b-a)*16;
    r.rect(x,y,w,160-y,0x100f27).rect(x,y,w,2,0xff8f66).rect(x,y+2,w,4,0x883a68);
    for (let i=x+4;i<x+w;i+=16)
      r.rect(i,y+11,10,12,0x143456).rect(i,y+11,10,2,0x39b5ba).rect(i,y+26,10,12,0x232345);
    if (x<goal) for (let i=-3;i<=3;i++) r.rect(x+w-7-Math.abs(i),y-6+i,3,1,0xffeb86);
  }
  r.rect(goal,68,2,44,0x101229).rect(goal-5,71,12,12,0x103049)
    .rect(goal-3,73,8,8,0x36ffbc).light(goal,76,34,1);
  courier(r,frame,reduced);
  return r.finish();
}

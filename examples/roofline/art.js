import {createSurface} from '@lowtolerance/taf';
import {createRig,loadGameAssets,packGameAssets} from '@lowtolerance/taf/game';
import {roofs,goal} from './course.js';

const ink=(glyph,fg,color)=>({glyph,fg,variants:{truecolor:{fg:color}}});
const atlas=loadGameAssets(packGameAssets({version:1,sprites:{
  star:ink('.',7,0xada0d6),tower:ink('|',8,0x444571),window:ink(':',1,0x354174),
  sun:ink('=',14,0xffbb68),dusk:ink('-',5,0xa65092),sky:ink('.',0,0x100e25),
  roof:ink('#',13,0xff68aa),edge:ink('>',14,0xffde60),light:ink('+',11,0x52ded8),
  beacon:ink('>',10,0x66ffb9),head:ink('@',15,0xfff6d1),scarf:ink('~',12,0xff644e),
  stand:ink('A',11,0x6dfff5),reach:ink('/',11,0x6dfff5),push:ink('\\',11,0x6dfff5),
  lift:ink('^',11,0x6dfff5),drop:ink('v',11,0x6dfff5),bolt:ink('=',11,0x6dfff5),brace:ink('M',11,0x6dfff5),
}}));
const camera=s=>Math.max(0,Math.min(544,Math.floor(s.x-90)));

export function cells({s,sprite},tier,reduced) {
  const picture=createSurface(40,10), scroll=Math.floor(camera(s)/8);
  const bg=atlas.cell('sky',tier).fg;
  function put(id,x,y) {
    const {glyph,fg}=atlas.cell(id,tier);
    picture.set(x,y,id==='sky'?' ':glyph,fg,bg);
  }
  for (let x=0;x<40;x++) {
    const i=x+(reduced ? 0 : Math.floor(scroll/4));
    const top=4+(Math.floor(i/3)*7)%4;
    for (let y=0;y<10;y++) {
      const sunset=(x-29)**2+4*(y-3)**2<19;
      put(y>=top ? (i%3?'window':'tower') : sunset?'sun':
        y===4?'dusk':(i*31+y*11)%13===0?'star':'sky',x,y);
    }
  }
  for (const [a,b,top] of roofs) {
    for (let i=a*2;i<b*2;i++) {
      put(i===b*2-1 && i*8<goal?'edge':'roof',i-scroll,top);
      for (let y=top+1;y<10;y++) put(i%4===0?'tower':(i+y)%3?'sky':'light',i-scroll,y);
    }
  }
  put('light',goal/8-scroll,5);
  put('beacon',goal/8-scroll,6);
  const x=Math.floor((s.x+5)/8)-scroll,y=Math.round((s.y+26)/16)-1;
  put('head',x,y-1);
  put('scarf',x-s.facing,y-1);
  put(reduced?'stand':sprite,x,y);
  if (!reduced && sprite==='bolt') put('scarf',x-2*s.facing,y-1);
  return picture;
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

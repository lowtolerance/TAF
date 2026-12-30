import {block,district,finish} from './skyline.js';

// Flat, high-contrast silhouettes in VGA. Additional tiers pick finer
// shades of those same inks without changing the collision silhouettes.
function ink(base,index,rgb) {
  const tone=n=>({base:n,light:n,shade:n});
  return {ansi16:tone(base),indexed256:tone(index),truecolor:tone(rgb),color:rgb,emissive:1};
}
const black=ink(0,16,0x09081c),slate=ink(8,60,0x373653),blue=ink(4,18,0x202162);
const night=ink(4,17,0x121143),violet=ink(5,55,0x602796),pink=ink(13,205,0xf850a0);
const plum=ink(5,89,0x712164),red=ink(9,203,0xff434c),orange=ink(3,208,0xff8015);
const aqua=ink(14,87,0x52fffc),teal=ink(6,30,0x087284),mint=ink(10,84,0x38ffab);
const snow=ink(15,231,0xfffdf4),yellow=ink(11,220,0xffd22c),azure=ink(12,33,0x2b77ff);
const skies=[[night,violet,pink],[blue,azure,aqua],[plum,red,orange],[night,teal,mint]];

function backdrop(scene,x,detail,zone) {
  const [sky,middle,haze]=skies[zone];
  const g=scene.group({x,z:18});
  g.box(0,10,14,126,66,.1,sky);
  g.box(0,-3,13,124,22,.1,middle);
  if(detail) {
    // A narrow twilight gradient behind the roofline on pixel displays.
    for(let i=0;i<16;i++) {
      const t=i/16;
      let rgb=0;
      for(const s of [16,8,0]) rgb|=Math.round(((sky.color>>s)&255)*t+((middle.color>>s)&255)*(1-t))<<s;
      g.box(0,8+i*.32,13,124,.34,.1,ink(4,17,rgb));
    }
  }
  g.box(0,-6,12,122,20,.1,haze);
  // A bright crescent and a distant cableway drift past at different rates.
  const moon=g.group({x:4-Math.sin(x*.008)*4,y:11.65,z:9});
  const bands=detail?42:14;
  for(let i=0;i<bands;i++){
    const y=(i+.5)*2/bands-1;
    const half=2.25*Math.sqrt(1-y*y);
    const cut=2.15*Math.sqrt(Math.max(0,1-(y-.31)**2));
    const w=Math.min(half*2,half+.94-cut);
    if(w>0) moon.box(-half+w/2,y*2.25,0,w,4.6/bands,.12,snow);
  }
  for(let i=0;i<(detail?55:24);i++){
    const px=(i*17%47)-21, py=8.5+(i*31%43)*.15;
    const r=detail?.055:.17;
    g.box(px,py,10,r,r,.04,i%5?snow:aqua);
  }
  for(let i=-11;i<=12;i++){
    const n=i+Math.floor(x*.11/2.5), px=n*2.5-x*.11;
    const roof=4.7+2.8*Math.sin(n*24.3);
    g.box(px,roof-6,6,2.35,12,1,blue);
    g.box(px+.34,roof,6,.95,.85,.75,blue);
    if(n%3===1) {
      g.box(px+.4,roof+.95,6,.08,2,.08,black);
      g.box(px+.4,roof+2,6,.18,.18,.16,red);
    }
    if(detail) for(let k=0;k<5;k++) g.box(px-.52,roof-.6-k*.59,5.43,.68,.12,.04,k%2?teal:violet);
  }
  for(let i=-9;i<=11;i++) {
    const n=i+Math.floor(x*.37/3), px=n*3-x*.37, roof=2.7+2.2*Math.cos(n*17);
    g.box(px,roof-4,3,2.76,8,.65,black);
    g.box(px-.7,roof+.23,3,.8,.5,.52,black);
    for(let k=0;k<(detail?4:2);k++)
      g.box(px+.47,roof-.65-k*.74,2.64,1.13,.23,.07,(k+n)%5===0?yellow:teal);
  }
  g.box(0,1.35,1,80,.34,.42,slate);
  g.box(0,1.57,1,80,.1,.4,aqua);
  const train=g.group({x:((x*.64+7)%56)-28,y:2.1});
  for(let i=0;i<3;i++) {
    train.box(i*3.42,0,0,3.36,.9,.75,red);
    train.box(i*3.42,.09,-.4,2.87,.36,.1,snow);
  }
}

function tower(scene,body,detail) {
  const [x,y,z=0]=body.position, [w,h,d=6]=body.size;
  const g=scene.group({x,y,z});
  g.box(0,0,0,w,h,d,black);
  g.box(0,h/2-.15,0,w,.3,d+.06,aqua);
  for(let side of [-1,1]) {
    g.box(side*(w/2-.22),-.18,-d/2,.38,h-.45,.06,teal);
    if(detail) for(let k=1;k<h;k++) g.box(side*w/2,h/2-k,0,.05,.3,d-.5,blue);
  }
  for(let i=0;i<5;i++) for(let k=1;k<h-.12;k++) {
    const lit=(i*3+Math.round(x)+k*7)%9;
    g.box((i-2)*1.28,h/2-k,-d/2-.03,.8,.44,.1,lit===0?yellow:lit<3?pink:slate);
  }
}
function ring(scene,body,passed,detail,depth) {
  const [x,y,z=0]=body.position;
  const g=scene.group({x,y,z,yaw:depth?.65:0});
  const count=detail?32:12;
  for(let i=0;i<count;i++){
    const a=i*2*Math.PI/count;
    const bar=g.group({roll:a});
    bar.box(0,1.58,0,10.25/count,detail?.3:.46,.3,passed?mint:i%4===0?snow:yellow);
  }
  if(detail) g.light(0,0,-.5,passed?0x47ffc4:0xffd13c,4,1.1);
}
function glider(scene,p,local,detail,tick,small=false) {
  const [x,y,z=0]=p.body.position;
  // Bank into the selected lane before lateral travel reaches a cell.
  const pitch=p.body.position.length===3?Math.max(-.62,Math.min(.62,(p.lane-z)*.44)):0;
  const g=scene.group({x,y,z,pitch,scale:small?1.32:1,roll:Math.atan2(p.body.velocity[1],p.speed)*.62});
  const paint=local?red:teal, trim=local?snow:aqua;
  const flare=p.boost?yellow:orange;
  const length=(p.boost?2.8:p.speed===22?1.85:p.speed===9?.45:.84)+.2*Math.cos(tick*1.6);
  g.triangle([-1,.23,.05],[-1,-.23,.05],[-1-length,0,.05],flare);
  g.box(-.9,.32,0,.29,.88,.44,paint);
  g.box(0,0,0,2.34,.63,.75,paint);
  g.box(.65,-.14,0,1.57,.32,.71,trim);
  g.box(.21,.47,0,.95,.52,.56,black);
  g.box(.32,.54,-.11,.62,.32,.51,aqua);
  for(const side of [-1,1]) {
    g.box(-.25,.03,side*.81,1,.25,1.08,paint);
    g.box(-.25,.03,side*1.34,.86,.25,.28,trim);
  }
  g.box(1.22,.1,0,.35,.3,.5,paint);
  if(detail) {
    g.group({x:1.5,pitch:tick*.49}).box(0,0,0,.075,1.49,.1,black);
    g.box(-.7,-.27,0,.34,.15,.92,yellow);
  }
  if(local) {
    const flag=p.flash?mint:snow;
    if(small) scene.box(x,y+1.92,z,1.16,.52,.1,flag);
    else scene.triangle([x-.47,y+1.66,z],[x+.47,y+1.66,z],[x,y+1.08,z],flag);
    if(p.flash) for(let i=0;i<8;i++) {
      const a=i*Math.PI/4,r=2.6-p.flash*.08;
      scene.box(x+r*Math.sin(a),y+r*Math.cos(a),z-.9,.24,.24,.24,mint);
    }
  }
}

export function paintCity(scene,bay,player,detail,{aspect,cols}) {
  const pilot=bay.pilots.get(player)??bay.pilots.values().next().value;
  const x=pilot?.body.position[0]??bay.start, depth=bay.dimensions===3;
  const small=cols<64, tall=aspect<1.52;
  const center=x+(tall?3.7:5), z=depth?12:0;
  backdrop(scene,center,detail,Math.min(3,Math.max(0,Math.floor(x/district))));
  if(tall) {
    // Tall terminals reveal the back of the skyline under the thin street.
    // Extend the retaining wall below it and give the lower deck some scale.
    const face=z-(depth?12:3);
    if(depth) scene.box(center,-.32,z,96,.22,24,black);
    scene.box(center,-36,face+.3,96,71.9,.24,black);
    scene.box(center,-2,face+.08,96,.22,.14,teal);
    for(let i=-6;i<=6;i++) {
      const u=4*(i+Math.floor(center/4));
      scene.box(u,-3.4,face,.56,2.6,.21,slate);
      scene.box(u+2,-2.8,face,1.6,.28,.16,orange);
    }
    scene.box(center,-4.8,face,96,.28,.17,slate);
  }
  for(const [body,kind] of bay.pieces) {
    const [u,y,v=0]=body.position;
    if(Math.abs(u-center)>32) continue;
    if(kind==='roof') tower(scene,body,detail);
    if(kind==='street') {
      scene.box(u,y,v,block,2,depth?24:6,slate);
      scene.box(u,-.2,v-(depth?12:3),block,.33,.1,pink);
    }
    if(kind==='ring') ring(scene,body,pilot.last===Math.floor(u/block),detail,depth);
  }
  if(finish-x<32) for(let side of [-1,1]) {
    scene.box(finish,6,z+side*3,.46,12,.46,mint);
    scene.box(finish,12,z,.46,.6,6,mint);
  }
  for(const p of bay.pilots.values()) {
    if(p===pilot || Math.abs(p.body.position[0]-x)>27) continue;
    glider(scene,p,false,detail,bay.world.tick);
  }
  if(pilot) glider(scene,pilot,true,detail,bay.world.tick,small);
  const distance=depth?34:86,pitch=depth?-.19:0,yaw=depth?.31:0;
  const reach=distance*Math.cos(pitch),span=Math.max(tall?22:31,aspect*15.4);
  return {x:center-reach*Math.sin(yaw),y:6.6-distance*Math.sin(pitch),z:z-reach*Math.cos(yaw),
    yaw,pitch,fov:2*Math.atan(span/(2*distance)),aspect};
}

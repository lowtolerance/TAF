import {finishLine} from './ride.js';

// Separate ink recipes keep the snow, road, tyres and signals distinct in
// an unlit 16-colour terminal. Pixels use the same world and local headlights.
function ink(base,indexed,color,shade=base) {
  return {ansi16:{base,light:base,shade},indexed256:{base:indexed,light:indexed,shade:indexed-1},
    truecolor:{base:color,light:color,shade:(color>>1)&0x7f7f7f},color,emissive:.65};
}
const night=ink(0,17,0x0b1431), sky=ink(4,24,0x134975), mist=ink(6,37,0x278eab);
const ridge=ink(4,18,0x1d355e), pine=ink(0,16,0x081127), deep=ink(8,60,0x313d57);
const moon=ink(15,231,0xeaffff), ice=ink(14,87,0x5aecff), silver=ink(7,146,0x9dbacf,8);
const coral=ink(9,203,0xff414b,1), amber=ink(11,220,0xffb526,3), pink=ink(13,207,0xff59b7);
const asphalt=ink(8,59,0x26324f), green=ink(10,121,0x5dffaf), orange=ink(3,208,0xf5651a);
function skyLine(scene,x,detail,depth) {
  const skyX=x*.96;
  scene.box(skyX,6,18,140,55,.2,night);
  scene.box(skyX,-1,17,140,16,.1,sky);
  scene.box(skyX,-2,16,140,14,.1,mist);
  for(let i=0;i<38;i++) {
    const px=(i*17%41)-20, y=7.3+(i*13%37)*.18;
    const size=detail?.065:.22;
    scene.box(skyX+px,y,15,size,size,.05,i%2?silver:moon);
  }
  const disk=scene.group({x:x*.97+7,y:depth?5.1:6.25,z:13});
  const bands=detail?29:11;
  for(let i=0;i<bands;i++){
    const t=(i+.5)*2/bands-1;
    disk.box(0,t*1.4,0,2.8*Math.sqrt(1-t*t),2.82/bands,.07,moon);
  }
  for(let i=-6;i<=7;i++) {
    const u=i*5+Math.floor(x*.22/5)*5, height=3.8+Math.cos(u*2)*1.7;
    const g=scene.group({x:x*.78+u,y:height,z:11});
    g.triangle([-5.5,-7,0],[0,0,0],[5.5,-7,0],ridge);
    g.triangle([-1.57,-2,-.01],[0,0,-.01],[1.57,-2,-.01],silver);
    g.triangle([-.8,-2,-.02],[.2,-1,-.02],[1.45,-2,-.02],ridge);
  }
  const line=Math.floor(x*.7/2);
  for(let j=line-11;j<=line+15;j++) {
    const h=1.75+1.1*Math.sin(j*1.5)+.7*Math.cos(j*17);
    const g=scene.group({x:x*.3+j*2,y:h,z:7.5});
    g.box(0,-2.2,0,.12,4,.1,pine);
    for(let i=0;i<3;i++) {
      const w=.42+i*.22;
      g.triangle([-w,-i*.55-1,0],[0,-i*.55,0],[w,-i*.55-1,0],pine);
    }
  }
}

function tyre(scene,wheel,car,detail,pose) {
  const [x,y,z=0]=wheel.position;
  const axle=scene.group();
  pose(axle,car.body);
  Object.assign(axle,{x,y,z});
  const hub=axle.group({yaw:-wheel.steer}).group({roll:wheel.spin});
  const radius=car.radius, count=detail?14:8;
  for(let i=0;i<count;i++) {
    const g=hub.group({roll:i*Math.PI*2/count});
    g.box(0,radius*.72,0,radius*5.1/count,radius*.56,.37,pine);
    if(detail && !(i%2)) g.box(0,radius*.96,0,.1,.07,.4,deep);
  }
  hub.box(0,0,0,.53,.53,.39,detail?silver:moon);
  hub.box(0,0,0,.32,.32,.4,deep);
  hub.box(0,0,0,.12,.26,.42,amber);
}
function truck(scene,car,local,detail,helpers) {
  const {link,pose}=helpers;
  const g=scene.group();
  const paint=local?amber:pink;
  pose(g,car.body);
  g.box(0,0,0,3.2,.56,1.6,paint);
  g.box(-.28,.54,0,1.7,.76,1.41,paint);
  g.box(-.23,.59,0,1.46,.47,1.46,night);
  g.box(-.26,.59,0,.08,.48,1.48,paint);
  g.box(.57,.58,0,.04,.46,1.2,mist);
  g.box(-.3,1,0,1.98,.16,1.56,moon);
  g.box(.98,.32,0,1.19,.1,1.48,detail?orange:paint);
  g.box(-1.38,.39,0,.22,.43,1.5,pine);
  g.box(0,-.3,0,3.37,.14,1.6,deep);
  g.box(1.64,-.04,0,.12,.39,1.65,moon);
  g.box(-1.64,0,0,.12,.35,1.66,coral);
  for(const sign of [-1,1]){
    const z=sign*.81;
    g.box(-.1,0,z,1.02,.52,.04,coral);
    g.box(-.1,0,z,.23,.44,.06,moon);
    if(detail){
      g.box(1.4,-.18,z*.97,.48,.14,.1,deep);
      g.box(-.33,1.14,sign*.5,.52,.14,.15,night);
      g.box(.22,1.14,sign*.5,.19,.13,.14,ice);
      g.box(-1.44,.68,z*.8,.075,.54,.08,deep);
    }
  }
  if(local) {
    g.triangle([-.55,1.85,0],[.05,1.85,0],[-.25,1.5,0],green);
    if(detail) g.light(1.91,.06,0,0xffe8ac,3.8,2.5);
  }
  for(const wheel of car.wheels) {
    link(scene,wheel.mount,wheel.position,.12,wheel.grounded?coral:ice);
    tyre(scene,wheel,car,detail,pose);
  }
}

export function paintTrack(scene,bay,player,detail,helpers) {
  const {pose,aspect}=helpers;
  const depth=bay.dimensions===3;
  const follow=bay.cars.get(player)??bay.cars.values().next().value;
  const [x,,z=0]=follow?.body.position??[0,0];
  const focus=x+2.2;
  skyLine(scene,focus,detail,depth);
  // Tall terminals can see well below the deck. Close the gaps at joins
  // with a continuous cutaway behind the angled road sections.
  scene.box(focus,-20.04,0,100,40,depth?11.9:1.5,deep);
  if(!depth && aspect<1.45) {
    scene.box(focus,-23.8,0,100,40,1.52,night);
    for(let i=-5;i<=5;i++){
      const x=(Math.floor(focus/3)+i)*3;
      scene.box(x,-4.3-Math.cos(x)*.2,-.77,2.5,.16,.04,ridge);
    }
  }
  for(const [road,kind] of bay.pieces) {
    if(kind!=='road') continue;
    const [length,,width=1.6]=road.size;
    if(Math.abs(road.position[0]-focus)>length/2+23) continue;
    const g=scene.group();
    pose(g,road);
    g.box(0,-1.45,0,length+.15,3.85,width,deep);
    g.box(0,.42,0,length,.16,width,depth?asphalt:night);
    for(const side of [-1,1]){
      g.box(0,.495,side*(width/2-.07),length,.06,.14,ice);
      for(let i=0;i<Math.floor(length);i++)
        g.box(i+.5-length/2,.22,side*width/2,1,.25,.06,i%2?moon:coral);
    }
    if(depth) for(let i=0;i<Math.floor(length/2);i++)
      g.box(i*2+1-length/2,.51,0,1,.035,.09,silver);
  }
  for(const mark of [0,20,42,66,finishLine]) {
    if(Math.abs(mark-focus)>24) continue;
    const check=mark===finishLine, post=scene.group({x:mark,y:0,z:depth?5.8:1});
    post.box(0,2.2,0,.12,4.4,.14,moon);
    if(check) {
      for(let i=0;i<6;i++) for(let j=0;j<3;j++)
        post.box(.25+i*.46,4.15-j*.46,0,.46,.46,.1,(i+j)%2?moon:pine);
    } else {
      post.triangle([0,4.4,0],[1.45,3.93,0],[0,3.46,0],mark?coral:green);
    }
  }
  for(const [member,car] of bay.cars) truck(scene,car,member===player,detail,helpers);
  const distance=depth?17:68, yaw=depth?.61:0, pitch=depth?-.29:0;
  const reach=distance*Math.cos(pitch), span=Math.max(17,aspect*8.7);
  return {x:focus-reach*Math.sin(yaw),y:2.53-distance*Math.sin(pitch),
    z:z-reach*Math.cos(yaw),yaw,pitch,fov:2*Math.atan(span/(2*distance)),aspect};
}

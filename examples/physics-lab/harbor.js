// Cutaway harbour. The tide marks stay behind the solver bodies, so cargo
// travelling below the waterline is still visible on a 16-colour terminal.
function ink(base,indexed,color,shade=base,light=base,lit=false) {
  return {ansi16:{base,light,shade},indexed256:{base:indexed,light:indexed+1,shade:indexed-1},
    truecolor:{base:color,light:color,shade:(color>>1)&0x7f7f7f},color,emissive:lit?1:.55};
}
const night=ink(0,17,0x10112d),plum=ink(5,54,0x57295e),dusk=ink(1,168,0xc95177);
const scarlet=ink(9,203,0xff4645,1,9,true),sun=ink(11,222,0xffdf85,3,11,true);
const ivory=ink(15,230,0xfff5e4,7,15,true),amber=ink(3,214,0xff9c32,1,11);
const iron=ink(8,61,0x47416a,0,7),rock=ink(7,104,0x8b84a7,8,15);
const deep=ink(4,24,0x133573),mid=ink(6,31,0x127eaa),foam=ink(14,87,0x63fff5,6,14,true);
const mint=ink(10,83,0x64ff9d,2,10,true),rose=ink(13,206,0xff699c,5,13,true);
const obsidian=ink(0,16,0x070e24),water=ink(0,18,0x0b2050);

function coast(scene,tide,t,detail,link) {
  scene.box(0,10,17,100,50,.2,night);
  scene.box(0,9,15,92,11,.2,plum);
  scene.box(0,7.5,14,92,7,.2,dusk);
  const count=detail?42:16;
  for(let i=0;i<count;i++){
    const y=(i+.5)*2/count-1;
    if(i<count*.38 && i%3===0) continue;
    scene.box(4.2,11.4+y*3,13,6*Math.sqrt(1-y*y),6.06/count,.2,y>-.18?sun:amber);
  }
  for(let i=-6;i<=6;i++){
    const x=i*5.3,h=1.5+(i*i*7%9)*.38;
    scene.triangle([x-5,5,11],[x,6+h,11],[x+4,5,11],night);
    scene.triangle([x,6+h,10.9],[x+4,5,10.9],[x+1,6,10.9],iron);
  }
  for(let i=0;i<6;i++) {
    const x=(((i*7+46+t*tide.wind*.009)%46)+46)%46-23;
    const y=12.8+Math.sin(i*4)*2.1;
    for(const s of [-1,1]) link(scene,[x,y,10],[x+s*.46,y+.26,10],detail?.085:.18,night);
  }
  // A striped lighthouse and moving signal at the destination.
  const light=scene.group({x:11.45,y:6,z:3.55});
  for(let j=0;j<5;j++) light.box(0,j*1.1+.56,0,2.12-j*.2,1.12,1.4,j%2?scarlet:ivory);
  light.box(0,5.5,0,2.2,.32,1.9,night);
  light.box(0,6.13,0,1.3,1.03,1.03,tide.flash?mint:sun);
  const lamp=light.group({y:6.12,yaw:t*.022});
  lamp.box(0,0,0,3.2,.12,.16,sun);
  light.triangle([-1.3,6.67,-.66],[0,7.66,-.66],[1.3,6.67,-.66],scarlet);
  light.box(0,6.66,0,2.6,.13,1.9,night);
  for(let i=0;i<3;i++) light.box(0,1.12+i*1.19,-.75,.41,.61,.15,night);
}

function sea(scene,m,t,detail,link) {
  scene.box(0,.2,3.2,60,11.52,.2,deep);
  scene.box(0,2,3,60,4.3,.2,water);
  scene.box(0,.6,2.81,60,2.25,.2,night);
  scene.box(0,5.85,2.9,60,.52,.2,mid);
  for(let i=-22;i<=22;i++) {
    const y=6+Math.sin(i*.75-t*.09)*.14;
    scene.box(i,y,2.69,.99,detail?.1:.22,.21,i%4?foam:ivory);
  }
  for(let i=0;i<(detail?58:26);i++) {
    const x=((i*17+t*m.flow*.014)%36+36)%36-18;
    const y=.85+(i*19%43)*.105;
    scene.box(x,y,2.6,.43+(i%4)*.32,detail?.045:.15,.08,i%3?mid:deep);
  }
  // Direction chevrons move with the water field.
  for(let i=0;i<5;i++){
    const sign=Math.sign(m.flow),x=sign*((i*6+t*.033)%30-15);
    for(const j of [-1,1]) link(scene,[x,3.3,2.54],[x-sign*.58,3.3+.32*j,2.54],detail?.11:.23,foam);
  }
  scene.box(0,-.43,0,38,.86,5.45,obsidian);
  for(let i=-14;i<=14;i++){
    const h=.14+Math.sin(i*8)*.22;
    scene.box(i,h,2,1.04,.61,1.1,i%3?iron:night);
  }
  for(const side of [-1,1]) {
    const gate=scene.group({x:11.25+side*1.71,y:5.4,z:1.81});
    gate.box(0,-1,0,.32,7.5,.45,night);
    gate.box(0,1.88,0,.29,2,.45,m.flash?ivory:mint);
    gate.box(0,2.81,0,.64,.42,.56,m.flash?mint:sun);
  }
  scene.box(11.25,4,1.65,3.64,.3,.46,mint);
  scene.box(11.25,3.66,1.65,3.64,.27,.46,night);
}

function chute(scene,m,detail,orb) {
  const cannon=scene.group({x:-12.1,y:m.aim,z:0});
  scene.box(-12.5,6.15,1.48,1.05,12.5,1.45,night);
  for(let i=1;i<13;i++) scene.box(-12.5,i,.66,.62,.24,.32,i%2?amber:iron);
  cannon.box(.9,0,0,2.17,.77,.77,iron);
  cannon.box(1.85,0,0,.36,1.1,1,amber);
  orb(cannon,.94,scarlet,detail);
  cannon.box(0,0,-.89,.72,.72,.15,sun);
  if(m.launch) cannon.triangle([2,-.65,0],[3.52,0,0],[2,.62,0],ivory);
  for(let x=3;x<12;x+=1.23) cannon.box(x,-3.04*((x-1.55)/24)**2,.85,.36,.18,.2,sun);
  const hook=scene.group({x:m.x,y:13.37,z:0});
  hook.box(0,.2,0,2.28,.36,1.15,night);
  for(const s of [-1,1]) hook.box(s*.99,-.04,0,.37,.78,1,sun);
  hook.triangle([-.68,.16,-.7],[.68,.16,-.7],[0,-.65,-.7],m.blocked?scarlet:mint);
}

function crate(scene,parts,link) {
  // The cloth faces and straps use the simulated corners, including shear.
  const faces=[[0,1,3,2]];
  if(parts.length===8) faces.push([4,5,7,6],[0,1,5,4],[2,3,7,6],[0,2,6,4],[1,3,7,5]);
  for(const [a,b,c,d] of faces) {
    scene.triangle(parts[a],parts[b],parts[c],amber);
    scene.triangle(parts[c],parts[d],parts[a],amber);
    for(const [i,j] of [[a,b],[b,c],[c,d],[d,a]]) link(scene,parts[i],parts[j],.21,sun);
  }
  for(const [a,b] of [[0,3],[1,2]]) link(scene,parts[a],parts[b],.15,night);
}

export function paintHarbor(scene,bay,player,detail,{link,pose,orb,aspect}) {
  const m=bay.tide, t=bay.world.tick;
  coast(scene,m,t,detail,link);
  sea(scene,m,t,detail,link);
  chute(scene,m,detail,orb);
  scene.box(1,1,0,1.36,2,4.9,iron);
  const nodes=new Map();
  let block=0;
  for(const [body,kind] of bay.pieces) {
    const g=scene.group({});
    pose(g,body);
    if(kind==='block') {
      const health=m.links[block++];
      const color=health===0?iron:health<10?amber:rock;
      g.box(0,0,0,1.26,1.33,4.86,color);
      g.box(0,0,-2.46,1.1,1.1,.12,health?night:obsidian);
      for(const s of [-1,1]) g.box(s*.31,s*.31,-2.54,.28,.28,.17,health?sun:scarlet);
      g.box(0,-.61,-2.56,1.25,.14,.18,health?ivory:iron);
    } else if(kind==='float') {
      nodes.set(body.id,[g.x,g.y,g.z]);
      orb(g,body.radius,amber,detail);
    } else {
      orb(g,body.radius,kind==='buoy'?rose:ivory,detail);
      if(kind==='buoy') {
        g.box(0,0,-.71,1.33,.37,.16,ivory);
        g.box(0,0,-.82,.57,.59,.18,scarlet);
      }
    }
  }
  for(const net of m.nets) crate(scene,net.map(id=>nodes.get(id)),link);
  const depth=bay.dimensions===3,distance=depth?35:100,pitch=depth?-.19:0,yaw=depth?.24:0;
  const reach=distance*Math.cos(pitch),span=Math.max(depth?30:28,aspect*(depth?17:15.4));
  return {x:-reach*Math.sin(yaw),y:6.85-distance*Math.sin(pitch),
    z:-reach*Math.cos(yaw),yaw,pitch,fov:2*Math.atan(span/(2*distance)),aspect};
}

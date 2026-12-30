// A cutaway through the mill. The same poses drive the VGA, indexed, RGB
// and pixel views. Use silhouettes and alternating hazard stripes at 40 cols.
function ink(base,indexed,color,shade=base,light=base,lit=false) {
  return {ansi16:{base,shade,light},indexed256:{base:indexed,shade:indexed-1,light:indexed+1},
    truecolor:{base:color,shade:(color>>1)&0x7f7f7f,light:color},color,emissive:lit?1:.43};
}
const night=ink(0,17,0x100f26),wall=ink(4,18,0x22224c),rib=ink(8,60,0x443c68);
const plum=ink(5,54,0x501f54),smoke=ink(0,16,0x121027),iron=ink(8,61,0x493b62,0,7);
const rust=ink(1,130,0xaf402b),fire=ink(9,202,0xff4b18,1,9,true);
const yellow=ink(11,220,0xffc32a,3,11,true),white=ink(15,230,0xffeedb,7,15,true);
const green=ink(10,83,0x51ffa0,2,10,true),cyan=ink(14,87,0x55fbff,6,14,true);
const pink=ink(13,206,0xff5ca3,5,13,true),silver=ink(7,146,0xacbbd6,8,15);
const aqua=ink(6,36,0x119fae,4,14),berry=ink(5,162,0xcb2864,1,13);
const gold=ink(3,208,0xf39223,1,11);
const cargo={rubber:fire,wood:gold,ice:cyan,steel:silver,stone:rib};

function mill(scene,detail,link) {
  scene.box(0,6,12,80,46,.2,night);
  scene.box(0,3,10,74,15,.2,plum);
  scene.box(0,1,9,74,11,.2,rust);
  // Furnaces, flues and the service walk on the far wall.
  for(let i=-5;i<=5;i++){
    const x=4.6*i,top=7.7+Math.sin(i*23)*2;
    scene.box(x,top/2,8,4.2,top,1,wall);
    scene.box(x+.8,top,8,1,6,.9,smoke);
    scene.box(x+.8,top+2.87,8,1.24,.28,1.1,fire);
    if(detail) for(let j=1;j<=4;j++)
      scene.box(x-1+j*.47,top-1,7.38,.2,.6,.08,j%2?plum:rust);
    scene.box(x,3,7.3,3.5,5,.2,fire);
    for(let j=-1;j<=1;j++) scene.box(x+j,3,7,.3,5,.2,smoke);
    scene.box(x,6.9,5.8,.42,18,.5,iron);
    link(scene,[x,10,5.8],[x+4.6,14,5.8],.22,rib);
  }
  scene.box(0,9.8,5.55,52,.34,.3,iron);
  scene.box(0,11,5.55,52,.1,.3,rib);
  scene.box(0,3,5.5,52,6,.35,smoke);
  for(const s of [-1,1]) {
    const x=s*12.48;
    scene.box(x,6.4,0,.96,14,4.5,iron);
    scene.box(x,7.1,-2.32,.45,11.8,.12,smoke);
    for(let y=2;y<=12;y+=2) scene.box(x,y,-2.42,.32,.68,.1,y===12?fire:yellow);
    for(let j=0;j<3;j++) scene.box(s*(14+j),5,2,.47,19,1,j===1?smoke:wall);
  }
  scene.box(0,12.52,1.75,25,.72,.62,iron);
  scene.box(0,12.8,1.41,25,.12,.2,silver);
  for(let j=-8;j<=8;j++) scene.box(j*1.5,12.35,1.39,.68,.25,.18,j%2?smoke:gold);
  scene.box(0,-.48,0,26,.94,4.5,iron);
}

function rotor(group,side,detail,orb) {
  const base=side<0?aqua:berry, trim=side<0?cyan:pink;
  for(let i=0;i<4;i++) {
    const blade=group.group({roll:Math.PI*i/2});
    blade.box(1.5,0,0,2.75,.61,4.22,base);
    blade.box(1.94,0,-2.15,1.72,.43,.12,trim);
    blade.box(2.58,0,-2.23,.22,.46,.13,smoke);
    if(detail) for(const z of [-1.85,0,1.85]) blade.box(2.62,0,z,.52,.64,.17,trim);
  }
  const hub=group.group({z:-2.17});
  orb(hub,.88,base,detail);
  orb(hub.group({z:-.55}),.54,smoke,detail);
  hub.box(0,0,-1.08,.59,.59,.14,white);
  hub.box(0,0,-1.17,.28,.28,.08,base);
}

function ramp(scene,body,link) {
  const side=Math.sign(body.points[0][0]);
  const a=[2.1*side,0],b=[12*side,0],c=[12*side,3.9];
  for(const z of [-2.15,2.15]) scene.triangle([...a,z],[...b,z],[...c,z],wall);
  const upper=scene.group({x:7.05*side,y:1.95,roll:side*Math.atan2(3.9,9.9)});
  upper.box(0,-.16,0,10.64,.32,4.28,iron);
  upper.box(0,-.03,0,10.64,.07,4.32,silver);
  for(let i=-5;i<=5;i++) upper.box(i*.94,-.37,-2.21,.94,.53,.1,i%2?yellow:smoke);
  link(scene,[...a,-2.29],[...c,-2.29],.085,white);
}

function dummy(g,body,kind,detail,orb) {
  if(kind==='torso') {
    const [w,h,d=.49]=body.size;
    g.box(0,0,0,w,h,d,yellow);
    g.box(0,-.34,-.25,.85,.19,.1,smoke);
    g.box(0,.15,-.26,.4,.4,.12,rust);
    g.box(0,.15,-.33,.22,.22,.05,white);
  } else if(kind==='head') {
    orb(g,body.radius,white,detail);
    g.box(0,.04,-.29,.62,.23,.18,smoke);
    g.box(0,.06,-.39,.45,.08,.04,cyan);
  } else {
    const {radius:r,halfHeight:h}=body;
    g.box(0,0,0,2*r,2*h+r,2*r,kind.endsWith('Arm')||kind.endsWith('Thigh')?gold:white);
    if(detail) for(const y of [-h,h]) orb(g.group({y}),r,iron,detail);
  }
}

export function paintFoundry(scene,bay,player,detail,{link,pose,orb,aspect}) {
  mill(scene,detail,link);
  const m=bay.machine;
  const pulse=m.flash && m.flash%10>4?white:green;
  for(const [body,kind] of bay.pieces) {
    if(kind==='ramp') {ramp(scene,body,link);continue;}
    const g=scene.group({});
    pose(g,body);
    if(kind==='rotor') rotor(g,body.position[0],detail,orb);
    else if(kind==='gate') {
      for(const side of [-1,1]) {
        g.box(side*1.96,0,-2.3,.3,1.7,.25,pulse);
        g.box(side*1.96,0,2.3,.3,1.7,.25,pulse);
      }
      g.box(0,-.68,-2.31,3.85,.25,.4,pulse);
      for(let i=-3;i<=3;i++) g.box(i*.54,.52,2,.33,.17,.12,m.flash?white:green);
    } else if(kind==='crane') {
      g.box(0,0,0,2.25,.74,1.6,yellow);
      for(let j=-1;j<=1;j++) g.box(j*.7,0,-.84,.35,.45,.11,smoke);
      g.box(0,-.48,0,.75,.24,.72,iron);
      g.box(0,-.62,-.15,.51,.13,.6,m.held?fire:green);
    } else if(cargo[kind]) {
      if(body.shape==='ball') {
        orb(g,body.radius,cargo[kind],detail);
        g.box(0,0,-.65,.19,1.04,.08,white);
      } else {
        g.box(0,0,0,1.35,1.35,1.35,cargo[kind]);
        g.box(0,0,-.69,1.1,1.1,.07,smoke);
        for(const sign of [-1,1])
          g.group({roll:sign*.785}).box(0,0,-.75,1.45,.22,.06,cargo[kind]);
      }
    } else dummy(g,body,kind,detail,orb);
  }
  // A thin dashed beam ends on the actual nearest solid. The blue target
  // above the track shows the slider setpoint while the motor catches up.
  scene.triangle([m.target-.56,13.95,0],[m.target+.56,13.95,0],[m.target,13.16,0],cyan);
  if(!m.held) {
    for(let y=.34;y<m.range;y+=.59) scene.box(m.x,12-y,0,detail?.075:.47,detail?.33:.47,.08,green);
    scene.box(m.x,12-m.range,0,.67,.15,.14,green);
  }
  const depth=bay.dimensions===3, distance=depth?32:90;
  const pitch=depth?-.19:0, yaw=depth?.265:0, reach=distance*Math.cos(pitch);
  const span=Math.max(depth?30:27,aspect*(depth?17.7:15.7));
  return {x:-reach*Math.sin(yaw),y:6.65-distance*Math.sin(pitch),
    z:-reach*Math.cos(yaw),yaw,pitch,fov:2*Math.atan(span/(2*distance)),aspect};
}

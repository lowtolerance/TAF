import {silkColumns} from './silkworks.js';

// Hand picked VGA inks for the moonlit pier, woven sunburst and shop lights.
function dye(base,index,color) {
  return {ansi16:{base},indexed256:{base:index},truecolor:{base:color},color,emissive:1};
}
const ink=dye(0,16,0x090d26),navy=dye(4,17,0x17204b),haze=dye(6,30,0x206782);
const steel=dye(8,60,0x474e71),pearl=dye(7,151,0x95c9cd),snow=dye(15,231,0xf0fffd);
const ice=dye(14,87,0x67f6eb),jade=dye(10,48,0x0de897),pine=dye(2,29,0x0f945f);
const silk=dye(1,160,0xaa1b39),red=dye(9,203,0xfc475a),berry=dye(5,89,0x852457);
const rose=dye(13,206,0xf95a99),copper=dye(3,166,0xd86127),gold=dye(11,221,0xffcd56);

function pier(scene,detail,t,depth) {
  scene.box(0,7,19,120,90,.1,ink);
  scene.box(0,4,18,110,16,.1,navy);
  scene.box(0,3,17,110,10,.1,haze);
  const moon=depth?16:11;
  for(let i=0;i<60;i++) {
    const x=i*17%43-21,y=8+i*13%79/10;
    if(Math.hypot(x-moon,y-10.7)>3) scene.box(x,y,16,detail?.14:.22,detail?.14:.22,.04,i%3?steel:pearl);
  }
  const bands=detail?60:18;
  for(let i=0;i<bands;i++) {
    const q=(i+.5)*2/bands-1;
    scene.box(moon,10.7+q*2.7,15,5.4*Math.sqrt(1-q*q),5.5/bands,.1,q<-.46?ice:snow);
  }
  for(let i=-5;i<=5;i++) {
    const x=i*5,y=6+Math.cos(1.8*i)*1.7;
    scene.triangle([x-6,3,13],[x,y,13],[x+6,3,13],navy);
    scene.triangle([x,y,12],[x+6,3,12],[x+1.2,3,12],steel);
  }
  // Stepped rooftops framing an inlet. Reflections drift only with simulation time.
  for(let i=0;i<21;i++) {
    const x=i*1.94-18;
    const h=2.8+Math.sin(13*i)*.85+(i%5)*.4;
    scene.box(x,h-1,8,2.1,2,1,ink);
    scene.triangle([x-1.5,h,7.4],[x,h+1,7.4],[x+1.5,h,7.4],ink);
    for(const s of [-1,1]) scene.box(x+s*.4,h-.5,7.3,.25,.42,.1,(i+s)%4?copper:gold);
  }
  scene.box(0,1,6,80,3.4,.1,navy);
  scene.box(0,2.6,5.9,80,.19,.1,haze);
  for(let i=0;i<46;i++) {
    const x=(17*i%103)/3-16+Math.sin(t*.03+i)*.45;
    scene.box(x,.2+i*19%28*.08,5.8,1+i%4*.4,detail?.06:.14,.1,
      Math.abs(x-11)<2?ice:i%3?haze:steel);
  }
  scene.box(0,-.72,0,60,1.44,9,ink);
  scene.box(0,-.09,-3.8,26,.18,.25,haze);
  for(let i=-12;i<=12;i++) {
    scene.box(i,-.36,-4.55,.84,.37,.15,i%4?steel:gold);
    scene.box(i,0,0,.055,.02,9,steel);
  }
  for(const s of [-1,1]) {
    const post=scene.group({x:s*12.2,z:1});
    post.box(0,6.2,0,.67,12.5,.5,ink);
    post.box(0,6.2,-.3,.2,12.5,.1,steel);
    for(let i=0;i<=6;i++) post.box(s*-.27,2*i,-.36,.43,.19,.11,i%2?ice:pearl);
    post.box(0,12.6,0,1.12,.3,.7,steel);
    post.box(0,13,0,.58,.5,.4,red);
  }
}

// The emblem is a pattern on the actual triangles, with one triangle pair
// per patch. Severed edges no longer carry a face, including during replay.
function banner(scene,mesh,points,detail) {
  const n=silkColumns;
  const edges=new Set(mesh.links.map(([a,b])=>Math.min(a,b)+'/'+Math.max(a,b)));
  const joins=(a,b)=>edges.has(Math.min(a,b)+'/'+Math.max(a,b));
  const print=[
    'RRRRRRRRRRR',
    'SBRRYYYRRBS',
    'SSRYWWWYRSS',
    'SSRYWWWYRSS',
    'SBRRYYYRRBS',
    'RRRRRRRRRRR'
  ];
  const colors={R:red,S:silk,B:berry,Y:gold,W:snow};
  const nodes=mesh.nodes;
  for(let i=0;i<nodes.length-n;i++) {
    const x=i%n,y=Math.floor(i/n);
    if(x===n-1) continue;
    const a=nodes[i],b=nodes[i+1],c=nodes[i+n+1],d=nodes[i+n];
    const color=colors[print[y][x]];
    if(joins(a,c)) {
      if(joins(a,b)&&joins(b,c)) facet(scene,points.get(a),points.get(b),points.get(c),color);
      if(joins(c,d)&&joins(d,a)) facet(scene,points.get(a),points.get(c),points.get(d),
        color===silk?berry:color===red&&x%3===0?rose:color);
    }
  }
  scene.box(-8,6,.28,.32,12.4,.24,steel);
  scene.box(-8,12.22,.28,.65,.56,.46,gold);
  scene.box(-8,.4,.28,1,.83,.88,ink);
  for(let i=0;i<nodes.length;i++) {
    const [x,y,z]=points.get(nodes[i]);
    const pin=i%n===0;
    const r=pin?.38:detail?.09:.18;
    if(pin||i<n||i>=nodes.length-n||i%n===n-1) scene.box(x,y,z-.08,r,r,r,pin?snow:gold);
  }
}

// Avoid degenerate faces when a fold lies exactly on a straight line.
function facet(scene,a,b,c,color) {
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
  if(Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)>1e-10) scene.triangle(a,b,c,color);
}

function solid(scene,mesh,points,detail) {
  const metal=mesh.kind==='metal';
  const colors=metal?[copper,gold,steel,pearl]:[pine,jade,haze,ice];
  // A tetrahedral face shared twice is inside. The same rule exposes the
  // newly opened boundary of a cut without needing an extra saved skin.
  const faces=new Map();
  for(const cell of mesh.cells) {
    if(cell.length===3) {faces.set(faces.size,cell);continue;}
    for(const node of cell) {
      const side=cell.filter(id=>id!==node);
      const key=side.slice().sort((a,b)=>a-b).join('/');
      if(faces.has(key)) faces.delete(key);
      else faces.set(key,side);
    }
  }
  const order=new Map(mesh.nodes.map((id,i)=>[id,i]));
  for(const [a,b,c] of faces.values()) {
    const pos=[a,b,c].map(id=>order.get(id));
    const row=Math.min(...pos.map(i=>Math.floor(i/6)%4));
    const col=Math.min(...pos.map(i=>i%6));
    const edge=pos.every(i=>i%6===col);
    const shade=edge?0:metal?(row+col)%2+1:row===2?3:row===1?1:2;
    facet(scene,points.get(a),points.get(b),points.get(c),colors[shade]);
  }
  // Rivets follow the colliders. Keep loose nodes visible after fine cuts.
  const size=detail?.27:.44;
  for(const [x,y,z] of points.values()) scene.box(x,y,z,size,size,size,metal?ink:snow);
}

export function paintLoom(scene,bay,player,detail,{aspect}) {
  const depth=bay.dimensions===3;
  const {guide,flash}=bay.fabric;
  pier(scene,detail,bay.world.tick,depth);
  const live=bay.world.deformables[0],mesh=live.snapshot?live.snapshot():live;
  const points=new Map(Array.from(bay.pieces.keys(),body=>{
    const [x,y,z=0]=body.position;
    return [body.id,[x,y,z]];
  }));
  if(mesh.kind==='flag') banner(scene,mesh,points,detail);
  else solid(scene,mesh,points,detail);
  const cursor=flash?snow:gold;
  scene.triangle([guide-.6,12.9,0],[guide+.6,12.9,0],[guide,12,0],cursor);
  scene.triangle([guide-.6,.16,0],[guide+.6,.16,0],[guide,1,0],cursor);
  // Only show the full cutting plane during a cut. At rest, mark its
  // intersection with the centre line so the guide never obscures a fold.
  for(let i=1;i<12;i++)
    scene.box(guide,i+.55,-.2,detail?.09:.42,flash?1:.46,flash?8:.09,flash?snow:ice);
  const distance=depth?39:90,pitch=depth?-.17:0,yaw=depth?.23:0;
  const reach=distance*Math.cos(pitch),span=Math.max(depth?29:27,aspect*(depth?16.7:15));
  return {x:-reach*Math.sin(yaw),y:6.3-distance*Math.sin(pitch),z:-reach*Math.cos(yaw),
    yaw,pitch,fov:2*Math.atan(span/(2*distance)),aspect};
}

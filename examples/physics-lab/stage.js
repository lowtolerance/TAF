import {createScene,createViewport3D} from '@lowtolerance/taf/3d';

// Author the cell art first. Each material has separate VGA, xterm and RGB inks.
function finish(classic,indexed,rgb,{edge=false,glyph,lit=false}={}) {
  function recipe([base,light=base,shade=base]) {
    return {base,light,shade,...(edge?{edge:light,pattern:['     ','  X  ','     '],ink:light}:{}),...(glyph?{glyph,ink:light}:{})};
  }
  return {ansi16:recipe(classic),indexed256:recipe(indexed),truecolor:recipe(rgb),color:rgb[0],emissive:lit?1:0};
}
const dark=finish([0],[16],[0x081126]);
const steel=finish([8,7,4],[60,110,24],[0x405374,0x87abc8,0x182846]);
const rail=finish([4,8,4],[24,67,17],[0x21365a,0x415a7e,0x142443]);
const grid=finish([0,8],[17,24],[0x11203a,0x263b56],{glyph:'·'});
const light=finish([14],[87],[0x70f6ea],{lit:true});
const amber=finish([11],[221],[0xffca52],{lit:true});
const hot=finish([13],[205],[0xff5a92],{lit:true});
const ice=finish([6,14,4],[37,87,24],[0x24c3c7,0x77ffff,0x17538e],{edge:true});
const gold=finish([3,11,1],[172,222,130],[0xfc9834,0xffdf69,0xa94516],{edge:true});
const rose=finish([5,13,1],[162,212,89],[0xef477c,0xff9bab,0x99254f],{edge:true});
const paint={
  ice,gold,rose,
  beam:finish([6,14,4],[30,87,24],[0x0f909d,0x39ffd5,0x1b3467]),
  lime:finish([2,10,6],[83,194,28],[0x72fca0,0xc2ffc4,0x1c874c]),
  weight:finish([1,9,3],[202,222,124],[0xfe562a,0xffda80,0xa62024]),
  spring:finish([5,13,1],[205,225,90],[0xff58c2,0xffbae4,0x962885]),
  pin:amber,
};

// The same geometry is projected straight into either a cell grid or a pixel buffer.
function hangar(scene) {
  scene.box(0,6,4,55,36,.25,grid);
  scene.box(0,-.32,0,25,.64,7.4,rail);
  for(let i=-12;i<=12;i++){
    scene.box(i,.01,0,.036,.015,7,steel);
    scene.box(i,-.29,-3.73,.55,.44,.05,i%2?amber:dark);
    if(i%4===0) {
      scene.box(i,6,3.6,.18,14,.4,rail);
      scene.box(i,9.8,3.35,.11,1.7,.05,light);
    }
  }
  for(let i=0;i<4;i++) scene.box(0,i*4,3.8,26,.075,.12,rail);
  for(const sign of [-1,1]) {
    scene.box(sign*12.25,6,0,.5,12.6,6.5,rail);
    for(let i=0;i<6;i++) scene.box(sign*12.25,i*2+.75,-3.28,.33,1,.1,i%2?steel:amber);
    scene.box(sign*6,11.66,1,11.98,.3,.7,steel);
    scene.box(sign*7,11.44,1,6,.11,.5,light);
    scene.light(sign*6,10,-2,0x39dcff,9,1.25);
    scene.light(sign*10,2,-3,0xff6545,6,1.25);
  }
  scene.light(0,6,-4,0xffeed4,12,.9);
}

function orb(group,r,material,detail) {
  const n=detail?12:6, m=detail?8:4;
  function point(i,j) {
    const a=i*2*Math.PI/n, b=Math.PI*(j/m-.5);
    if(!j || j===m) return [0,j?r:-r,0];
    return [r*Math.cos(b)*Math.cos(a),r*Math.sin(b),r*Math.cos(b)*Math.sin(a)];
  }
  for(let i=0;i<n;i++) for(let j=0;j<m;j++) {
    const a=point(i,j), b=point(i+1,j), c=point(i+1,j+1), d=point(i,j+1);
    if(!j) group.triangle(a,c,d,material);
    else if(j===m-1) group.triangle(a,b,c,material);
    else group.quad(a,b,c,d,material);
  }
}
function model(scene,body,kind,detail) {
  const g=scene.group(), material=paint[kind];
  if(body.shape==='ball') orb(g,body.radius,material,detail);
  else {
    const [w,h,d=1]=body.size;
    g.box(0,0,0,w,h,d,material);
    if(kind==='beam') {
      g.box(0,0,-d/2-.02,w*.95,.085,.04,light);
    } else if(detail) {
      // Stamped, braced cargo panels. These are visual details, never extra colliders.
      for(const sign of [-1,1]){
        const panel=g.group({z:sign*(d/2+.01)});
        panel.box(0,0,0,w*.82,h*.82,.03,rail);
        for(const angle of [-.785,.785]) panel.group({roll:angle}).box(0,0,0,w*1.07,.14,.065,material);
        for(const x of [-.64,.64]) for(const y of [-.64,.64]) panel.box(x,y,0,.08,.08,.09,steel);
      }
    }
  }
  return g;
}

// TAF applies roll, then pitch (positive looks up), then yaw.
function pose(g,body) {
  [g.x,g.y,g.z=0]=body.position;
  const rotation=body.rotation;
  if(typeof rotation==='number') { g.roll=rotation; return; }
  const [x,y,z,w]=rotation, s=2*(y*z-w*x);
  g.pitch=Math.asin(Math.max(-1,Math.min(1,s)));
  if(Math.abs(s)>.999999) {
    g.yaw=2*Math.atan2(y,w); g.roll=0;
  } else {
    g.yaw=Math.atan2(2*(x*z+w*y),1-2*(x*x+y*y));
    g.roll=Math.atan2(2*(x*y+w*z),1-2*(x*x+z*z));
  }
}
function link(g,a,b,width,material) {
  const [x,y,z=0]=a, dx=b[0]-x, dy=b[1]-y, dz=(b[2]??0)-z;
  const length=Math.hypot(dx,dy,dz);
  if(length<.001) return;
  const mid=g.group({x:x+dx/2,y:y+dy/2,z:z+dz/2,
    yaw:Math.atan2(dx,dz),pitch:Math.atan2(dy,Math.hypot(dx,dz))});
  mid.box(0,0,0,width,width,length+.02,material);
}
function rig(g,joint,detail) {
  const a=joint.a.position,b=joint.b.position;
  if(joint.type==='hinge') {
    g.box(a[0],a[1],-1.45,.52,.52,.16,amber);
    return;
  }
  const coil=joint.type==='spring';
  const dx=b[0]-a[0], dy=b[1]-a[1];
  const span=Math.hypot(dx,dy);
  const count=coil?Math.max(3,Math.min(detail?18:9,Math.round(span*(detail?4:1.6)))):1;
  let last=a;
  for(let i=1;i<=count;i++){
    const next=a.map((n,k)=>n+(b[k]-n)*i/count);
    if(i<count && span>.001) {
      const turn=(i%2?1:-1)*.38/span;
      next[0]-=dy*turn;
      next[1]+=dx*turn;
    }
    link(g,last,next,detail ? .095 : .34,coil?hot:amber);
    last=next;
  }
}

export function createStage(tier,cols,rows) {
  const detail=tier==='graphics';
  const view=createViewport3D(detail?{tier,width:cols,height:rows}:{tier,cols,rows});
  const scene=createScene({ambient:.76,background:0x080f22,far:140,fogStart:110});
  hangar(scene);
  const fixed=scene.children.length;
  const models=new WeakMap();
  return function render(bay,player) {
    scene.children.length=fixed;
    for(const [body,kind] of bay.pieces) {
      let g=models.get(body);
      if(!g) {g=model(scene,body,kind,detail);models.set(body,g);}
      else scene.children.push(g);
      pose(g,body);
      if(detail && body.type==='dynamic') {
        const shadow=Math.max(.2,.9-.06*g.y);
        scene.box(g.x,.026,g.z,shadow*1.5,.012,shadow,dark);
      }
    }
    for(const joint of bay.world.joints) rig(scene,joint,detail);
    const depth=bay.dimensions===3;
    const chute=scene.group({x:player.x,y:11.32,z:depth?player.z:-.5});
    chute.box(0,.25,0,1.6,.55,.9,dark);
    chute.box(0,.17,-.48,1.45,.33,.06,amber);
    chute.triangle([-.46,-.18,0],[.46,-.18,0],[0,-.78,0],amber);
    const aspect=cols/(detail?rows:2*rows);
    const distance=depth?32:80, yaw=depth?-.24:0, pitch=depth ? -.24 : 0;
    const reach=distance*Math.cos(pitch);
    const span=depth?Math.max(29,aspect*16.2):Math.max(26,aspect*13.8);
    const camera={x:-reach*Math.sin(yaw),y:6-distance*Math.sin(pitch),z:-reach*Math.cos(yaw),
      yaw,pitch,fov:2*Math.atan(span/(2*distance)),aspect};
    return view.render(scene,camera);
  };
}

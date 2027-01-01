import {paintLoom} from './loom.js';
import {paintCity} from './city.js';
import {paintHarbor} from './harbor.js';
import {paintFoundry} from './foundry.js';
import {createScene,createViewport3D} from '@lowtolerance/taf/3d';
import {selectedBody} from './inspector.js';
import {paintTrack} from './track.js';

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
const sun=finish([11],[221],[0xffd061],{lit:true});
const red=finish([9],[203],[0xfe5566],{lit:true});
const frost=finish([15],[231],[0xd2ffff],{lit:true});
const green=finish([10],[83],[0x65ffa5],{lit:true});
const brick=finish([3,11,1],[166,215,94],[0xe37832,0xffb445,0x963943]);
const tile=finish([1,9,5],[124,203,89],[0xb23740,0xee6046,0x711245]);
const indigo=finish([4],[18],[0x20154b],{lit:true});
const dusk=finish([5],[55],[0x50237a],{lit:true});
const haze=finish([1],[89],[0x962557],{lit:true});

// A skyline and a slatted sun behind the course, authored in world units.
function skyline(scene) {
  scene.box(0,6,13,60,38,.1,indigo);
  scene.box(0,4,12,60,7,.1,dusk);
  scene.box(0,3,11.9,60,5,.1,haze);
  for(let i=0;i<14;i++) {
    const y=(i-6.5)/7;
    scene.box(-5,7.6-y*3,10,6*Math.sqrt(1-y*y),i<6?.45:.4-(i-6)*.029,.1,
      i<5?sun:i<9?red:hot);
  }
  for(let i=0;i<53;i++){
    const x=i*37%41-20,y=7.9+i*17%89/10;
    if(Math.hypot(x+5,y-7.6)>3.1) scene.box(x,y,11,.075,.075,.03,i%4?steel:frost);
  }
  for(let i=-15;i<=15;i++) {
    const h=2.7+(i*17+180)%9*.31;
    scene.box(i*1.1,h/2,6,1.095,h,1,dark);
    if(i%3===0) {
      scene.box(i*1.1,h+.6,6,.1,1.2,.1,dark);
      scene.box(i*1.1,h+1.2,6,.12,.12,.12,red);
    }
    for(let j=0;j<4;j++) if((j+i)%3!==0)
      scene.box(i*1.1-.15,h-.38-j*.51,5.45,.48,.13,.04,(i+j)%4?rail:light);
  }
  scene.box(0,-.36,0,25,.72,6.4,dark);
  scene.box(0,-.07,-3.18,25,.12,.14,light);
  for(let x=-12;x<=12;x++) scene.box(x,-.4,-3.19,.65,.19,.06,x%2?steel:rail);
  // Runway markings, ferry rails and the exit arch.
  for(const z of [-2.6,2.6]) scene.box(1.7,1.96,z,6.7,.1,.12,steel);
  for(let i=0;i<7;i++) scene.box(i-1.4,1.94,2.42,.16,.16,.16,hot);
  for(const x of [9,11.6]) scene.box(x,1.75,2.55,.23,3.5,.28,green);
  scene.box(10.3,3.5,2.55,2.83,.23,.28,green);
  for(const x of [9.8,10.55]) for(const side of [-1,1]){
    scene.group({x,y:1.7+.24*side,z:2.5,roll:-side*.72}).box(0,0,0,.8,.16,.2,green);
  }
  scene.light(10,2,1,0x40ff89,5,1.2);
  scene.light(4,9,-4,0xff8e3d,10,1.4);
  scene.light(-6,5,-5,0x36efff,11,1.6);
}

function runnerArt(scene,runner,local,elapsed,detail) {
  const [x,y,z=0]=runner.hero.body.position;
  const g=scene.group({x,y,z});
  const sign=runner.face;
  const suit=local?sun:hot;
  const stride=runner.hero.grounded && (runner.dx||runner.dz)?Math.sin(elapsed*.39)*.52:0;
  for(const side of [-1,1]) {
    const leg=g.group({x:side*.19,y:-.29,z:side*.15,roll:stride*side});
    leg.box(0,-.26,0,.28,.52,.28,suit);
    leg.box(sign*.04,-.53,0,.35,.16,.31,detail?steel:suit);
  }
  g.box(-sign*.37,-.02,0,.25,.72,.55,rose);
  g.box(0,0,0,.7,.73,.6,suit);
  g.box(0,.61,0,.86,.65,.75,frost);
  g.box(sign*.1,.59,-.05,.71,.28,.77,dark);
  g.box(sign*.2,.61,-.45,.39,.14,.04,light);
  const arm=g.group({y:.18,z:-.39,roll:sign*runner.aim*.2});
  arm.box(.49*sign,0,0,.97,.22,.23,steel);
  arm.box(.99*sign,0,0,.25,.32,.27,light);
  arm.box(.14*sign,-.06,-.05,.4,.35,.24,suit);
  if(local) {
    g.triangle([-.39,1.55,0],[.39,1.55,0],[0,1.15,0],runner.done?green:sun);
    if(detail) g.light(0,1,-1.4,0xffc355,2.6,.92);
  }
}

// Cache the brick meshes until the adapter publishes a new cell snapshot.
function courseArt(scene,detail) {
  let previous, masonry;
  return function paintCourse(bay,player) {
    const {terrain,runners,elapsed}=bay;
    if(terrain.cells!==previous) {
      previous=terrain.cells;
      masonry=scene.group();
      for(const {position:[x,y,z],id} of previous) {
        const base=id===8?ice:((x+y+(z??0))%2?brick:tile);
        masonry.box(x+.5,y+.5,z===undefined?0:z+.5,.96,.96,.96,base);
        if(detail && id===8) masonry.box(x+.5,y+.5,(z??-.5)+.004,.45,.12,.05,light);
      }
    } else scene.children.push(masonry);
    for(const [member,runner] of runners) runnerArt(scene,runner,member===player,elapsed,detail);
    for(const [shot,{velocity}] of bay.shots){
      const p=shot.position;
      link(scene,p.map((n,i)=>n-velocity[i]*.045),p,detail ? .12 : .36,amber);
      scene.box(p[0],p[1],p[2]??0,.44,.44,.44,frost);
    }
    for(const {position:[x,y,z=0],tick} of bay.flashes) {
      const t=(elapsed-tick)/15;
      const g=scene.group({x,y,z});
      g.light(0,0,-1,0xff8315,6,6*(1-t));
      for(let i=0;i<12;i++){
        const ray=g.group({roll:i*Math.PI/6});
        ray.box(.25+t*(2.1+i%3*.4),0,-.52,.8*(1-t)+.12,detail ? .13 : .32,.15,i%2?red:amber);
      }
    }
  };
}

function model(scene,body,kind,detail) {
  const g=scene.group();
  const structure=['step','ramp','landing','ferry'].includes(kind);
  const material=structure?rail:kind==='chip'?brick:kind==='ember'?amber:paint[kind];
  if(body.shape==='ball') orb(g,body.radius,material,detail);
  else {
    const [w,h,d=1]=body.size;
    g.box(0,0,0,w,h,d,material);
    if(kind==='chip' || kind==='ember') return g;
    if(structure){
      const top=kind==='ferry'?hot:light;
      g.box(0,h/2-.05,-d/2-.016,w,.14,.08,top);
      if(detail){
        for(const side of [-1,1]) g.box(0,h/2+.01,side*d*.42,w,.032,.13,top);
        for(let i=0;i<Math.ceil(w);i++)
          g.box((i+.5)*w/Math.ceil(w)-w/2,h/2-.24,-d/2-.03,.28,.08,.04,steel);
      }
    } else if(kind==='beam') {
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

// Instrument marks go on the image plane so the operator can locate an
// occluded body. Joint marks sit at the two ends of each Lab rig. Contact
// marks identify participating bodies, not guessed points of penetration.
const marks={
  '┌':[14,0x5afff0,[31,16,16,16,16]], '┐':[14,0x5afff0,[31,1,1,1,1]],
  '└':[14,0x5afff0,[16,16,16,16,31]], '┘':[14,0x5afff0,[1,1,1,1,31]],
  o:[13,0xff7dff,[14,17,17,17,14]], '+':[9,0xff535d,[4,4,31,4,4]],
  '=':[10,0x52ff94,[0,31,0,31,0]], x:[11,0xffce58,[17,10,4,10,17]],
  '-':[12,0x80a9ff,[0,0,31,0,0]], '·':[11,0xffd35c,[0,0,4,0,0]],
  '<':[11,0xffd35c,[4,8,31,8,4]], '>':[11,0xffd35c,[4,2,31,2,4]],
  '^':[11,0xffd35c,[4,14,21,4,4]], v:[11,0xffd35c,[4,4,21,14,4]],
};

// Bound the projected collider, including a rotating beam or tilted chassis.
// Use the body's rotation in world space, before applying the camera.
function corners(body,position,visit) {
  if(body.shape==='ball') return visit(position,body.radius);
  const rotation=body.rotation;
  let axes;
  if(typeof rotation==='number') {
    const c=Math.cos(rotation), s=Math.sin(rotation);
    axes=[[c,s],[-s,c]];
  } else {
    const [x,y,z,w]=rotation;
    axes=[
      [1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)],
      [2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)],
      [2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)],
    ];
  }
  // The caller converts world points to screen space. A child first maps
  // its local points into the parent frame, then through the body transform.
  function local(point,radius) {
    visit(position.map((n,i)=>n+axes.reduce((sum,axis,j)=>sum+axis[i]*point[j],0)),radius);
  }
  if(body.shape==='compound') {
    for(const part of body.parts) corners(part,part.position,local);
    return;
  }
  if(body.shape==='convex') {
    for(const point of body.points) local(point);
    return;
  }
  if(body.shape==='capsule') {
    for(const sign of [-1,1]) local([0,sign*body.halfHeight,0],body.radius);
    return;
  }
  let points=[position];
  axes.forEach((axis,i)=>{
    const h=body.size[i]/2;
    points=points.flatMap(point=>[-h,h].map(d=>point.map((n,k)=>n+axis[k]*d)));
  });
  for(const point of points) visit(point);
}

function probe(bay,player,camera,cols,rows,detail) {
  const {x,y,z,yaw,pitch,fov,aspect}=camera;
  const c=Math.cos(yaw),s=Math.sin(yaw),p=Math.cos(pitch),h=Math.sin(pitch);
  const scale=.5/Math.tan(fov/2);
  const items=[];
  function project([a,b,d=0]){
    const u=a-x,v=b-y,w=d-z, side=u*c-w*s,forward=u*s+w*c;
    const depth=forward*p+v*h;
    if(depth<=.05) return;
    const k=scale/depth;
    return [Math.floor(cols*(.5+k*side)),Math.floor(rows*(.5-k*(v*p-forward*h)*aspect)),k];
  }
  function mark(ch,point) {
    if(!point) return;
    const [u,v]=point;
    if(u>=0 && v>=0 && u<cols && v<rows) items.push({u,v,ch});
  }
  for(const {a,b} of bay.world.joints) {
    mark('o',project(a.position));
    mark('o',project(b.position));
  }
  for(const {a,b,type} of bay.world.contacts) {
    const ch=type==='start'?'+':'-';
    mark(ch,project(a.position));
    mark(ch,project(b.position));
  }
  const body=selectedBody(bay,player);
  if(!body) return items;
  if(bay.ride) for(const car of bay.cars.values()) {
    if(car.body===body) for(const wheel of car.wheels)
      mark(wheel.grounded?'=':'x',project(wheel.position));
  }
  const position=body.position,velocity=body.velocity,center=project(position);
  // A dotted arrow projects a quarter second at the instantaneous velocity.
  const tip=project(position.map((n,i)=>n+.25*velocity[i]));
  if(center && tip) {
    const [u,v]=center;
    const dx=tip[0]-u,dy=tip[1]-v;
    const count=Math.min(cols,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/(detail?5:1)));
    for(let i=1;i<count;i++) mark('·',[u+Math.round(i*dx/count),v+Math.round(i*dy/count)]);
    if(count) mark(Math.abs(dx)>Math.abs(dy)?dx<0?'<':'>':dy<0?'^':'v',tip);
  }
  const pad=detail?6:1;
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  corners(body,position,(point,radius=0)=>{
    const screen=project(point);
    if(!screen) return;
    const [u,v,k]=screen;
    const rx=Math.ceil(k*cols*radius), ry=Math.floor(k*rows*aspect*radius);
    left=Math.min(left,u-rx); right=Math.max(right,u+rx);
    top=Math.min(top,v-ry); bottom=Math.max(bottom,v+ry);
  });
  left=Math.max(0,left-pad); right=Math.min(cols-1,right+pad);
  top=Math.max(0,top-pad); bottom=Math.min(rows-1,bottom+pad);
  if(left<right && top<bottom) {
    mark('┌',[left,top]); mark('┐',[right,top]);
    mark('└',[left,bottom]); mark('┘',[right,bottom]);
  }
  return items;
}

function instrument(view,scene,camera,bay,player,cols,rows,detail) {
  if(!player.inspect) return view.render(scene,camera);
  const items=probe(bay,player,camera,cols,rows,detail);
  if(!detail) {
    const sprites=items.map(({u,v,ch})=>({
      screen:[u/cols,v/rows],rows:['X'],palette:{X:[ch,marks[ch][0],0]},
    }));
    return view.render(scene,camera,[],sprites);
  }
  const frame=view.render(scene,camera);
  for(const {u,v,ch} of items) {
    const [,ink,bits]=marks[ch];
    for(let j=0;j<10;j++) for(let i=0;i<10;i++) {
      const x=u+i-5,y=v+j-5;
      if(x<0||y<0||x>=cols||y>=rows) continue;
      const pixel=(x+y*cols)*4;
      const lit=bits[j>>1] & (16>>(i>>1));
      if(!lit && ch==='·') continue;
      const rgb=lit?ink:0x071120;
      frame.rgba[pixel]=rgb>>16;
      frame.rgba[pixel+1]=rgb>>8&255;
      frame.rgba[pixel+2]=rgb&255;
    }
  }
  return frame;
}

export function createStage(tier,cols,rows) {
  const detail=tier==='graphics';
  const aspect=cols/(detail?rows:2*rows);
  const view=createViewport3D(detail?{tier,width:cols,height:rows}:{tier,cols,rows});
  const scene=createScene({ambient:.76,background:0x080f22,far:140,fogStart:110});
  let fixed,course,paintCourse;
  const models=new WeakMap();
  return function render(bay,player) {
    if(bay.silkworks || bay.skyline || bay.ride || bay.yard || bay.undertow){
      scene.children.length=0;
      fixed=undefined;
      const paint=bay.silkworks?paintLoom:bay.skyline?paintCity:bay.undertow?paintHarbor:bay.yard?paintFoundry:paintTrack;
      const camera=paint(scene,bay,player,detail,{link,pose,orb,aspect,cols});
      return instrument(view,scene,camera,bay,player,cols,rows,detail);
    }
    if(fixed===undefined || course!==bay.course){
      scene.children.length=0;
      course=bay.course;
      if(course) { skyline(scene); paintCourse=courseArt(scene,detail); }
      else { hangar(scene); paintCourse=undefined; }
      fixed=scene.children.length;
    }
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
    if(course) paintCourse(bay,player);
    else {
      const chute=scene.group({x:player.x,y:11.32,z:depth?player.z:-.5});
      chute.box(0,.25,0,1.6,.55,.9,dark);
      chute.box(0,.17,-.48,1.45,.33,.06,amber);
      chute.triangle([-.46,-.18,0],[.46,-.18,0],[0,-.78,0],amber);
    }
    const distance=depth?32:80, yaw=depth?-.24:0, pitch=depth ? -.24 : 0;
    const reach=distance*Math.cos(pitch);
    const span=depth?Math.max(29,aspect*16.2):Math.max(26,aspect*13.8);
    const camera={x:-reach*Math.sin(yaw),y:6-distance*Math.sin(pitch),z:-reach*Math.cos(yaw),
      yaw,pitch,fov:2*Math.atan(span/(2*distance)),aspect};
    return instrument(view,scene,camera,bay,player,cols,rows,detail);
  };
}

import {createBlockArt} from '@lowtolerance/taf/game/blocks';
import {createRenderer2D} from '@lowtolerance/taf/2d';

// The first sixteen keys are also the sprite editor's inks. Extra swatches
// let stone, sky and water respond differently to richer terminal palettes.
export const palette={
  0:[0,16,0x0b0a24],1:[1,125,0xb62554],2:[2,29,0x138861],3:[3,173,0xd47542],
  4:[4,54,0x38306a],5:[5,126,0x96367f],6:[6,31,0x148898],7:[7,152,0xbacbdd],
  8:[8,60,0x645681,4],9:[9,203,0xff5452],
  a:[10,85,0x64fc9a],b:[11,221,0xffd865],c:[12,105,0x7785fc],
  d:[13,212,0xff84d4],e:[14,87,0x63faff],f:[15,231,0xf8fbff],
  k:[0,17,0x131034],n:[4,18,0x231953],v:[4,55,0x46258a],
  p:[5,91,0x88318e],r:[5,162,0xd3468a],h:[13,205,0xff6d99],
  u:[9,209,0xff815a],o:[3,215,0xffa552],w:[15,230,0xfff4cb],
  s:[12,62,0x6653bf],t:[6,24,0x17547a],
};
export const size={width:384,height:216,tier:'graphics'};

// Project edges separately so a brush stroke, a solid and the navigation
// overlay always meet at the same boundary, including odd terminal widths.
function canvas(w,h,paint) {
  const X=x=>Math.round((x+.5)*w/16),Y=y=>Math.round((y+.5)*h/9);
  const d=Math.max(1,Math.round(h/62));
  function box(x,y,width,height,key) {
    const a=Math.round(x),b=Math.round(y);
    paint(a,b,Math.max(1,Math.round(x+width)-a),Math.max(1,Math.round(y+height)-b),key);
  }
  function dot(x,y,key) { paint(Math.round(x),Math.round(y),d,d,key); }
  function line(x,y,u,v,key,step=1) {
    const n=Math.max(1,Math.ceil(Math.max(Math.abs(x-u),Math.abs(y-v))));
    for (let i=0;i<=n;i+=step) dot(x+(u-x)*i/n,y+(v-y)*i/n,key);
  }
  function disc(x,y,r,key) {
    for (let j=Math.ceil(-r);j<=r;j++) {
      const half=Math.sqrt(r*r-j*j);
      box(x-half,y+j,2*half+1,1,key);
    }
  }
  return {w,h,d,X,Y,dot,line,box,disc,micro:w<32 || h<14};
}

function sky({w,h,d,box,dot,disc,line},tick) {
  const radius=Math.max(2,Math.round(Math.min(.103*w,.195*h)));
  const cx=Math.floor(w*.633),cy=Math.floor(h*.295);
  const inks='nnnvvvprrhhhuuoooou';
  for (let y=0;y<h;y++) box(0,y,w,1,inks[Math.min(inks.length-1,Math.floor(y*30/h))]);
  for (let i=1;i<w/4;i++) {
    const x=i*71%97*w/97,y=(i*31%19+.7)*h/64;
    if (Math.abs(cx-x)<radius*1.35) continue;
    dot(x,y,(i+Math.floor(tick/5))%7?'c':'w');
    if (h>35 && !(i%9)) {
      line(x-2*d,y,x+2*d,y,'c');
      line(x,y-2*d,x,y+2*d,'7');
      dot(x,y,'f');
    }
  }
  // Gold limb, pearl centre and a low bank of clouds crossing the disc.
  disc(cx,cy,radius*1.17,'u');
  disc(cx,cy,radius*1.06,'b');
  disc(cx,cy,radius*.91,'w');
  for (const [x,y,len,tone] of [[.074,.17,.17,'d'],[.37,.25,.12,'h'],[.8,.19,.16,'d'],
    [.48,.4,.115,'u'],[.655,.36,.10,'h'],[.62,.47,.20,'o']]) {
    const edge=x*w+Math.round(Math.sin(tick*.021+x)*.017*w);
    box(edge,y*h,len*w,d,tone);
    if (h>=32) box(edge+len*w*.4,y*h-d,len*w*.3,d,tone==='h'?'r':'u');
  }

  // Layered peaks reach into the sunset. One face of each ridge catches
  // the light, the nearest crags are dark and cool.
  for (let i=0;i<2;i++) {
    let last=h;
    for (let x=0;x<w;x++) {
      const t=x/w;
      const top=h*(.64+i*.14-.1*Math.cos(t*24+i)-.04*Math.cos(t*55+i*4)
        -.04*Math.sin(t*9)-.025*Math.sin(t*136+i));
      box(x,top,1,h,i?'n':'p');
      if ((t<.625)===(top>=last)) box(x,top,1,Math.min(.14*h,Math.abs(last-top)*3+d),i?'v':'r');
      last=top;
    }
  }
  for (const [left,y,width] of [[-.06,.36,.32],[.27,.49,.24],[.74,.41,.31],[.4,.62,.35],
    [-.07,.83,.4],[.3,.91,.32],[.7,.83,.44]]) {
    // Billows have a narrow sunlit edge and a flat shadow underneath.
    const cool=y>.7;
    for (let j=0;j<width*w;j++) {
      const a=j/(width*w);
      const top=y*h-h*(.106+.047*Math.sin(14*a)+.016*Math.cos(39*a))*Math.sin(Math.PI*a);
      const x=w*left+j,height=y*h-top;
      box(x,top,1,height+d,cool?'s':'b');
      if (height>d) box(x,top+d,1,height,cool?'v':'u');
      if (height>d*2) box(x,top+d*2,1,height-d,cool?'n':'r');
    }
  }
  // Wind ribbons cut across the darker faces.
  for (let i=0;i<12;i++) {
    const x=w*((i*47%113)/113),y=h*(.74+(i*19%26)/100);
    box(x,y,w*(.03+i%4*.015),d,i%2?'s':'v');
  }
}

// Carved gates and lost aqueducts on outlying islands. Keep the far stone
// violet to distinguish it from the black collision silhouettes.
function ruins({w,h,d,box,line,dot},tick) {
  for (const [u,v,scale] of [[.062,.84,.72],[.855,.70,1.32],[.43,.78,.83]]) {
    const x=Math.floor(u*w),y=Math.floor(v*h),s=Math.max(1,scale*h/26);
    for (let i=-4;i<=4;i++) {
      const deep=(5-Math.abs(i))*.8+(i*i%3);
      box(x+s*i,y,s,s*deep,'4');
    }
    for (let j=-3;j<=3;j+=3) {
      const left=x+s*j,top=y-s*(j===3?3:6);
      box(left,top,s*1.8,y-top,'4');
      box(left,top,d,y-top,'s');
      box(left-.5*s,top,s*3,d,'4');
    }
    box(x-4*s,y-7*s,6*s,s,'4');
    box(x-3*s,y-7*s,4*s,d,'h');
    if (h>=30) {
      box(x-.8*s,y-8*s,2.5*s,s,'4');
      box(x-.3*s,y-9*s,1.5*s,s,'4');
      box(x+.3*s,y-10*s,d,2*s,'4');
      dot(x+.3*s,y-10*s,'w');
      for (let j=2;j<=5;j+=2) dot(x+.5*s,y-j*s,j===2?'h':'b');
    }
    box(x+2*s,y,s,12*s,'t');
    for (let i=0;i<3;i++) dot(x+2*s,y+((tick+i*4)%12)*s,'s');
    line(x-4*s,y-1,x+4*s,y-1,'s');
  }
}

function islands(p,tiles,tick,collision) {
  const {X,Y,d,box,dot,line}=p;
  const solid=(x,y)=>tiles[y]?.[x]==='#';
  for (let y=0;y<9;y++) for (let x=0;x<16;x++) {
    if (!solid(x,y)) continue;
    const l=X(x-.5),r=X(x+.5),t=Y(y-.5),b=Y(y+.5),width=r-l,depth=b-t;
    if (p.micro) {
      box(l,t,width,depth,collision?'9':'0');
      if (!collision && depth>1) box(l,t,width,1,'a');
      continue;
    }
    const seed=11*x+3*y;
    box(l,t,width,depth,'0');
    // Rock facets and bronze brick inlays.
    if (depth>=4) {
      box(l+1,t+1,width*.63,depth*.6,'k');
      box(l,t+depth*.52,width*.48,d,'4');
      box(l+width*.37,t+depth*.7,d,depth*.25,'4');
    }
    if (!solid(x-1,y)) box(l,t,d,depth,'4');
    if (!solid(x,y-1)) {
      box(l,t,width,d,'a');
      if (depth>2) box(l,t+d,width,d,'2');
      if (seed%3) dot(l,t,'b');
      if (depth>3 && seed%2) dot(l+width*.65,t-d,'2');
    }
    // Stalactites and spillways are scenery. Collision mode trims
    // them away and draws the exact edge of each solid.
    if (!solid(x,y+1) && !collision) {
      const spill=seed%4===1;
      for (let i=0;i<width;i++) {
        const extra=depth*(1-Math.abs(2*i/width-1))*(.26+.17*(seed%3));
        box(l+i,b-1,1,1+extra,i<width*.3?'4':'0');
      }
      if (spill) {
        const edge=l+Math.floor(width*.35),span=Math.max(d,Math.round(width*.4));
        let end=y+1;
        while (end<9 && !solid(x,end)) end++;
        const start=t+(depth>2?d*2:d),bottom=Y(end-.5);
        box(edge,start,span,bottom-start,'6');
        if (span>=2) box(edge,start,d,bottom-start,'c');
        if (span>2*d) box(edge+span-d,start,d,bottom-start,'e');
        for (let j=start+(tick+seed)%Math.max(2,Math.floor(depth*1.7));j<bottom;j+=Math.max(2,Math.floor(depth*1.7)))
          box(edge,j,d,Math.min(depth*.74,bottom-j),'e');
        dot(edge,t,'f');
      } else if (seed%3===1 && depth>2) {
        const side=l+width*.75;
        box(side,b,d,depth*.85,'2');
        dot(side+d,b+.43*depth,'2');
        dot(side-d,b+.72*depth,'a');
      }
    }
    if (collision) {
      if (!solid(x-1,y)) line(l,t,l,b-1,'9');
      if (!solid(x+1,y)) line(r-1,t,r-1,b-1,'9');
      if (!solid(x,y-1)) line(l,t,r-1,t,'9');
      if (!solid(x,y+1)) line(l,b-1,r-1,b-1,'9');
    }
  }
}

function pickups({X,Y,w,h,d,box,dot,line,micro},tiles,tick) {
  const open=tiles.every(row=>!row.includes('*'));
  for (let j=0;j<9;j++) for (let i=0;i<16;i++) {
    const tile=tiles[j][i];
    if (tile!=='*' && tile!=='O') continue;
    const x=X(i),y=Math.min(h-1,Y(j));
    if (micro) {
      dot(x,y-1,'0');
      dot(x,y,tile==='*'?'b':open?'a':'e');
      if (tile==='O') dot(x,y+1,'e');
      continue;
    }
    if (tile==='O') {
      const r=Math.max(2,Math.round(Math.min(w/26,h/14))),ink=open?'a':'e';
      for (let k=-r;k<=r;k++) {
        const dx=Math.round(Math.sqrt(r*r-k*k)*.85);
        box(x-dx-d,y+k,2*(dx+d)+1,1,'0');
        box(x-dx,y+k,d,1,ink);box(x+dx-d+1,y+k,d,1,ink);
      }
      if (open) {
        line(x-d,y-r*.5,x+d,y,'f');line(x-d,y+r*.5,x+d,y,'f');
      } else dot(x,y,(tick%16<8)?'9':'w');
    } else {
      const r=Math.max(1,Math.round(Math.min(w/48,h/21)));
      for (let k=-r-d;k<=r+d;k++) {
        const half=Math.ceil((r+d-Math.abs(k))*.72);
        box(x-half,y+k,2*half+1,d,'0');
        if (Math.abs(k)<=r) {
          const dx=Math.round((r-Math.abs(k))*.66);
          box(x-dx,y+k,dx+1,d,'b');
          if (dx) box(x+1,y+k,dx,d,'3');
        }
      }
      dot(x,y-Math.max(1,d),'f');
      if ((tick+3*i)%18<4) dot(x+2*d,y-r-d,'w');
    }
  }
}

// Shrink in source space, keeping the strongest ink in each destination
// pixel. Thin wings and engine trails otherwise vanish on 32-column views.
function sprite(p,frame,body) {
  const {X,Y,w,h,d,box}=p;
  const scale=Math.min(w/80,h/40);
  const width=Math.max(p.micro?3:5,Math.round(10*scale)),height=Math.max(p.micro?2:4,Math.round(8*scale));
  const x=X(body.x)-Math.floor(width/2),y=Y(body.y)-Math.floor(height/2);
  const rank='041583627cdf9abe',dots=[];
  const small=width<10||height<8;
  if (small) {
    for (let j=0;j<height;j++) for (let i=0;i<width;i++) {
      let best='.';
      for (let v=Math.round(j*8/height);v<Math.round((j+1)*8/height);v++) {
        for (let u=Math.round(i*10/width);u<Math.round((i+1)*10/width);u++) {
          const ink=frame[v][u];
          if (rank.indexOf(ink)>rank.indexOf(best)) best=ink;
        }
      }
      if (best!=='.') dots.push([x+i,y+j,1,1,best]);
    }
  } else {
    for (let j=0;j<8;j++) for (let i=0;i<10;i++) {
      if (frame[j][i]!=='.') dots.push([x+i*width/10,y+j*height/8,width/10,height/8,frame[j][i]]);
    }
  }
  if (!p.micro) for (const [u,v,a,b] of dots) {
    box(u-d,v,a+2*d,b,'0');
    box(u,v-d,a,b+2*d,'0');
  }
  for (const pt of dots) box(...pt);
  return {l:x-d,r:x+width,t:y-d,b:y+height};
}

function corners({line,d,w,h},{l,r,t,b},ink) {
  l=Math.max(0,l);r=Math.min(w-d,r);
  t=Math.max(0,t);b=Math.min(h-d,b);
  const dx=Math.min((r-l)/3,d*2),dy=Math.min((b-t)/3,d*2);
  for (const x of [l,r]) for (const y of [t,b]) {
    line(x,y,x+(x===l?dx:-dx),y,ink);
    line(x,y,x,y+(y===t?dy:-dy),ink);
  }
}

function collider({X,Y,line,dot},actor,body) {
  const r=actor.radius,{x,y,vx,vy}=body;
  if (actor.shape==='circle') {
    for (let i=0;i<48;i++) {
      const angle=Math.PI*i/24;
      dot(X(x+r*Math.cos(angle)),Y(y+r*Math.sin(angle)),'e');
    }
  } else {
    const l=X(x-r),t=Y(y-r),u=X(x+r),v=Y(y+r);
    line(l,t,u,t,'e');line(u,t,u,v,'e');line(u,v,l,v,'e');line(l,v,l,t,'e');
  }
  // The arrow tip predicts a quarter second at the instantaneous velocity.
  if (vx||vy) {
    const u=X(x+vx*.25),v=Y(y+vy*.25);
    line(X(x),Y(y),u,v,'b');
    dot(u,v,'f');
  }
}

function navigation(p,frame) {
  const {X,Y,w,h,d,dot,box}=p;
  if (w>=32 && h>=16) {
    for (const face of frame.triangles) {
      for (let i=0;i<3;i++) {
        const a=face[i],b=face[(i+1)%3];
        // Rasterize shared edges in the same direction so that rounded
        // midpoints agree, even along odd-width cells.
        const [u,v]=a.y<b.y || a.y===b.y && a.x<b.x?[a,b]:[b,a];
        const dx=X(v.x)-X(u.x),dy=Y(v.y)-Y(u.y);
        const n=Math.max(Math.abs(dx),Math.abs(dy));
        const straight=!dx||!dy, compact=w<57 || h<28;
        for (let j=0;j<n;j++) {
          if (!straight && (j<d || n-j<=d)) continue;
          box(X(u.x)+dx*j/n,Y(u.y)+dy*j/n,1,1,straight===compact?'4':'6');
        }
      }
    }
  } else {
    for (const point of frame.mesh) dot(X(point.x),Y(point.y),'6');
  }
}

function route({X,Y,d,line,dot},frame) {
  for (const ink of ['0','a']) for (let i=1;i<frame.path.length;i++) {
    const a=frame.path[i-1],b=frame.path[i],dx=a.x===b.x?d:0,dy=a.y===b.y?d:0;
    for (const sign of ink==='0'?[-1,1]:[0])
      line(X(a.x)+sign*dx,Y(a.y)+sign*dy,X(b.x)+sign*dx,Y(b.y)+sign*dy,ink);
  }
  for (const point of frame.path) dot(X(point.x),Y(point.y),'f');
}

function scene(p,project,frame,overlay) {
  const {X,Y,d}=p;
  const tick=overlay.reduced?0:frame.tick;
  if (overlay.nav) {
    // Give a mesh viewport a uniform dark backing so its portals and
    // diagonals are clear even on top of the pale disc.
    p.box(0,0,p.w,p.h,'k');
  } else {
    sky(p,tick);
    if (!p.micro) ruins(p,tick);
  }
  islands(p,frame.tiles,tick,overlay.collision);
  if (overlay.nav) navigation(p,frame);
  if (overlay.nav || overlay.path) route(p,frame);
  pickups(p,frame.tiles,tick);
  if (!overlay.reduced) for (const particle of frame.particles)
    p.dot(X(particle.x),Y(particle.y),particle.color);
  // Reverse painter's order keeps the player visible when crossing a peer.
  for (let j=frame.bodies.length-1;j>=0;j--) {
    const body=frame.bodies[j];
    const actor=project.entities.find(e=>e.id===body.id);
    const frames=project.sprites[actor.sprite].frames;
    const bounds=sprite(p,frames[overlay.reduced?0:body.frame],body);
    if (overlay.selected===body.id) {
      if (p.micro) p.dot(X(body.x),Math.max(0,bounds.t),'b');
      else corners(p,bounds,'b');
    }
    if (overlay.collision) collider(p,actor,body);
  }
  if (overlay.cursor) {
    const {x,y}=overlay.cursor;
    const l=X(x-.5),r=X(x+.5)-d,t=Y(y-.5),b=Y(y+.5)-d;
    if (r-l<5 || b-t<5) {
      // At thumbnail scale leave the tile itself visible under the brush.
      p.dot(Math.max(0,l-d),Math.max(0,t-d),'f');
      p.dot(Math.min(p.w-d,r+d),Math.min(p.h-d,b+d),'f');
    } else {
      corners(p,{l:l-d,r:r+d,t:t-d,b:b+d},'0');
      corners(p,{l,r,t,b},'f');
    }
  }
}

export function cells(project,frame,tier='ansi16',cols=80,rows=20,overlay={}) {
  const art=createBlockArt(cols,rows,palette,tier);
  const height=rows*2;
  const mask=new Array(cols*height);
  function paint(x,y,w,h,ink) {
    art.rect(x,y,w,h,ink);
    const l=Math.max(0,x),r=Math.min(cols,x+w);
    if (r<=l) return;
    for (let j=Math.max(y,0);j<Math.min(y+h,height);j++) mask.fill(ink,j*cols+l,j*cols+r);
  }
  scene(canvas(cols,height,paint),project,frame,overlay);
  const surface=art.finish();
  // Reserve shading for intact pairs of scenery samples. A passing
  // sprite, spark or brush stroke always gets both of its actual inks.
  for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
    const i=y*cols*2+x,c=mask[i];
    if (mask[i+cols]!==c) continue;
    if (c==='n') surface.set(x,y,'░',art.color('c'),art.color('k'));
    if (c==='v') surface.set(x,y,'▒',art.color('p'),art.color('4'));
    if (c==='p' && y<rows*.4) surface.set(x,y,'░',art.color('r'),art.color('4'));
    if (c==='r') surface.set(x,y,'░',art.color('h'),art.color('5'));
  }
  return surface;
}

export function bitmap(project,frame,overlay={},renderer=createRenderer2D(size)) {
  renderer.begin();
  const p=canvas(size.width,size.height,(x,y,w,h,key)=>renderer.rect(x,y,w,h,palette[key][2]));
  scene(p,project,frame,overlay);
  if (!overlay.nav) renderer.light(size.width*.633,size.height*.295,84,.46);
  for (const body of frame.bodies) renderer.light(p.X(body.x),p.Y(body.y),28,.25);
  for (let y=0;y<9;y++) for (let x=0;x<16;x++)
    if (frame.tiles[y][x]==='*') renderer.light(p.X(x),p.Y(y),21,.65);
  return renderer.finish();
}

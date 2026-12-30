// At zero yaw the camera looks down +Z, with +X to the right.
const WHITE = 0xffffff;
const HALF_PI = Math.PI / 2;
const cameraDefaults = {x:0, y:0, z:0, yaw:0, pitch:0, roll:0, fov:HALF_PI};
const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0];
const quadUV = [[0,0],[1,0],[1,1],[0,1]];

function dimensions(w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 ||
      w > 4096 || h > 4096 || w*h > 4194304) throw RangeError('Invalid 3D surface dimensions');
}

function face(points, uv) {
  const [a,b,c] = points;
  if (!points.every(p => p.length === 3 && p.every(Number.isFinite)) ||
      uv.length !== points.length || !uv.every(p => p.length === 2 && p.every(Number.isFinite))) {
    throw TypeError('Expected finite xyz and uv coordinates');
  }
  const ax = b[0]-a[0], ay = b[1]-a[1], az = b[2]-a[2];
  const bx = c[0]-a[0], by = c[1]-a[1], bz = c[2]-a[2];
  const nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx;
  const len = Math.hypot(nx, ny, nz);
  if (!len) throw RangeError('Degenerate face');
  const vertices = points.map(([x,y,z], i) => ({x,y,z,u:uv[i][0],v:uv[i][1]}));
  return {vertices, nx:nx/len, ny:ny/len, nz:nz/len};
}

function geometry(faces, material) {
  let x = 0, y = 0, z = 0, count = 0, radius = 0;
  for (const f of faces) for (const p of f.vertices) {
    x += p.x; y += p.y; z += p.z; count++;
  }
  x /= count; y /= count; z /= count;
  for (const f of faces) for (const p of f.vertices)
    radius = Math.max(radius, Math.hypot(p.x-x, p.y-y, p.z-z));
  return {kind:'mesh', visible:true, faces, x,y,z,radius,
    material: typeof material === 'number' ? {color:material} : material ?? {}};
}

class Group {
  constructor({x=0,y=0,z=0,yaw=0,pitch=0,roll=0,scale=1,visible=true} = {}) {
    Object.assign(this, {kind:'group', children:[], x,y,z,yaw,pitch,roll,scale,visible});
  }
  add(child) {
    this.children.push(child);
    return child;
  }
  group(options) { return this.add(new Group(options)); }
  light(x,y,z,color=WHITE,radius=4,intensity=1) {
    if (![x,y,z,radius,intensity].every(Number.isFinite) || radius <= 0 || intensity < 0)
      throw RangeError('Invalid point light');
    return this.add({kind:'light', visible:true, x,y,z,color,radius,intensity});
  }
  triangle(a,b,c,material,uv=[[0,0],[1,0],[0,1]]) {
    return this.add(geometry([face([a,b,c],uv)], material));
  }
  quad(a,b,c,d,material,uv=quadUV) {
    return this.add(geometry([face([a,b,c,d],uv)], material));
  }
  box(x,y,z,w,h,d,material) {
    if (!(w > 0 && h > 0 && d > 0)) throw RangeError('Expected positive box dimensions');
    const l=x-w/2, r=x+w/2, t=y+h/2, b=y-h/2, n=z-d/2, f=z+d/2;
    const a=[l,t,n], e=[r,t,n], i=[r,b,n], o=[l,b,n];
    const A=[l,t,f], E=[r,t,f], I=[r,b,f], O=[l,b,f];
    const faces = [[a,e,i,o],[E,A,O,I],[A,a,o,O],[e,E,I,i],[A,E,e,a],[o,i,I,O]];
    const box=geometry(faces.map(points => face(points,quadUV)), material);
    box.bounds={l,r,t,b,n,f};
    return this.add(box);
  }
}

export function createScene({fog=0x101220,background=fog,near=.05,far=64,
  fogStart=far/2,ambient=.64} = {}) {
  return Object.assign(new Group(), {fog,background,near,far,fogStart,ambient});
}

// A pure operation so a host timeline can seek, skip and sample at any frame rate.
export function sampleCamera(keys, time, {smooth=true}={}) {
  if (!Array.isArray(keys) || !keys.length || !Number.isFinite(time) ||
      !keys.every((k,i) => Number.isFinite(k.t) && (!i || k.t > keys[i-1].t)))
    throw RangeError('Camera keys require strictly increasing times');
  let index = 0;
  while (index + 1 < keys.length && time >= keys[index+1].t) index++;
  const a = keys[index], b = keys[index+1] ?? a;
  const u = a === b ? 0 : Math.max(0, (time-a.t)/(b.t-a.t));
  const weight = smooth ? u*u*(3-2*u) : u;
  const result = {};
  for (const key in cameraDefaults) {
    const start = a[key] ?? cameraDefaults[key];
    let delta = (b[key] ?? cameraDefaults[key]) - start;
    if (key === 'yaw' || key === 'roll') delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    result[key] = start + weight * delta;
  }
  return result;
}

// Row-major affine matrices. Local roll, pitch, yaw, then translation.
function transform({x=0,y=0,z=0,yaw=0,pitch=0,roll=0}, scale=1) {
  if (!(scale > 0) || ![scale,x,y,z,yaw,pitch,roll].every(Number.isFinite))
    throw RangeError('Invalid camera or group transform');
  const c=Math.cos(yaw), s=Math.sin(yaw), p=Math.cos(pitch), q=Math.sin(pitch);
  const cr=Math.cos(roll)*scale, sr=Math.sin(roll)*scale;
  return [
    c*cr-s*q*sr, -c*sr-s*q*cr, s*p*scale, x,
    p*sr, p*cr, q*scale, y,
    -s*cr-c*q*sr, s*sr-c*q*cr, c*p*scale, z
  ];
}

function inverseCamera(camera) {
  const m = transform(camera), out = [];
  for (let i=0; i<3; i++) {
    const a=m[i], b=m[i+4], c=m[i+8];
    out.push(a,b,c,-a*m[3]-b*m[7]-c*m[11]);
  }
  return out;
}

function compose(a,b) {
  const out = [];
  for (let i=0; i<12; i+=4) {
    for (let j=0; j<4; j++)
      out.push(a[i]*b[j]+a[i+1]*b[j+4]+a[i+2]*b[j+8]+(j===3 ? a[i+3] : 0));
  }
  return out;
}

function vertexBuffer() {
  return Array.from({length:8}, () => ({x:0,y:0,z:0,u:0,v:0,sx:0,sy:0,iz:0,uz:0,vz:0}));
}

// Clip in camera space before the divide. Interpolate the UVs of new edge vertices.
function clip(input, count, output, plane, side) {
  let size = 0, a = input[count-1];
  for (let i=0; i<count; i++) {
    const b = input[i];
    const inside = side*(b.z-plane) >= 0;
    if (inside !== (side*(a.z-plane) >= 0)) {
      const t = (plane-a.z)/(b.z-a.z), p = output[size++];
      p.x = a.x + (b.x-a.x)*t;
      p.y = a.y + (b.y-a.y)*t;
      p.z = plane;
      p.u = a.u + (b.u-a.u)*t;
      p.v = a.v + (b.v-a.v)*t;
    }
    if (inside) {
      const p = output[size++];
      p.x=b.x; p.y=b.y; p.z=b.z; p.u=b.u; p.v=b.v;
    }
    a = b;
  }
  return size;
}

export function createRenderer(width,height) {
  return createGeometryPass(width,height,false);
}

// Both targets use the same camera, clipping planes, intersections and lights.
// The cell target records the actual surface at each half-cell, with no RGB
// frame buffer, image sampler, palette fitting or post-process conversion.
export function createGeometryPass(width,height,cells) {
  dimensions(width,height);
  const pixels = width*height, cx = width/2, cy = height/2;
  const depth = new Float32Array(pixels);
  const rgba = cells ? null : new Uint8ClampedArray(pixels*4);
  const packed = cells ? null : new Uint32Array(rgba.buffer);
  const littleEndian=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
  const surfaces = cells ? new Array(pixels) : null;
  const uv = cells ? new Float32Array(pixels*2) : null;
  const normals = new Float32Array(pixels*4), light = new Float32Array(pixels*3);
  const result = cells ? {width,height,depth,surfaces,uv,light,normals} : {width,height,rgba,depth};
  const rayX = new Float32Array(width), rayY = new Float32Array(height);
  const original = vertexBuffer(), front = vertexBuffer(), back = vertexBuffer();
  let view = identity, fx, fy, near, far, tx, ty, clipX, clipY;

  function triangle(a,b,c,material,nx,ny,nz,shade) {
    const ax=a.sx, ay=a.sy;
    const minX=Math.max(0,Math.ceil(Math.min(ax,b.sx,c.sx)-.5));
    const maxX=Math.min(width-1,Math.floor(Math.max(ax,b.sx,c.sx)-.5));
    const minY=Math.max(0,Math.ceil(Math.min(ay,b.sy,c.sy)-.5));
    const maxY=Math.min(height-1,Math.floor(Math.max(ay,b.sy,c.sy)-.5));
    if (maxX < minX || maxY < minY) return;
    const area = (b.sx-ax)*(c.sy-ay)-(b.sy-ay)*(c.sx-ax);
    if (Math.abs(area)<1e-10) return;
    const bx=(c.sy-ay)/area, by=(ax-c.sx)/area, cx=(ay-b.sy)/area, cy=(b.sx-ax)/area;
    const color = cells ? WHITE : material.color ?? WHITE;
    const r = color>>16 & 255, g = color>>8 & 255, blue = color & 255;
    const emission = (material.emissive ?? 0)*255;
    const tex = cells ? null : material.texture, data = tex?.rgba, tw=tex?.width, th=tex?.height;
    const iz=a.iz, biz=b.iz-iz, ciz=c.iz-iz;
    // Flat, fully emissive pixel geometry needs only depth and RGB. Keep
    // the same edge tests and depth rounding as the textured/cell path.
    if (packed && !data && emission===255) {
      const pixel=littleEndian ? r|(g<<8)|(blue<<16)|0xff000000 : (r<<24)|(g<<16)|(blue<<8)|255;
      for(let y=minY;y<=maxY;y++){
        const start=y*width;
        let wb=(minX+.5-ax)*bx+(y+.5-ay)*by, wc=(minX+.5-ax)*cx+(y+.5-ay)*cy;
        for(let x=minX;x<=maxX;x++,wb+=bx,wc+=cx){
          if(wb < -1e-8 || wc < -1e-8 || wb+wc > 1.00000001) continue;
          const z=Math.fround(1/(iz+wb*biz+wc*ciz)), i=start+x;
          if(z>=depth[i]) continue;
          depth[i]=z;
          packed[i]=pixel;
        }
      }
      return;
    }
    const uz=a.uz, buz=b.uz-uz, cuz=c.uz-uz;
    const vz=a.vz, bvz=b.vz-vz, cvz=c.vz-vz;
    // Barycentric weights at pixel centers. Clamp iteration to the viewport.
    for (let y=minY; y<=maxY; y++) {
      const start = y*width;
      let wb=(minX+.5-ax)*bx+(y+.5-ay)*by, wc=(minX+.5-ax)*cx+(y+.5-ay)*cy;
      for (let x=minX; x<=maxX; x++, wb+=bx, wc+=cx) {
        if (wb < -1e-8 || wc < -1e-8 || wb+wc > 1.00000001) continue;
        const z = 1/(iz + wb*biz + wc*ciz), i = start+x, k=i*4;
        if (Math.fround(z) >= depth[i]) continue;
        if (cells) {
          surfaces[i]=material;
          uv[i*2]=(uz + wb*buz + wc*cuz)*z;
          uv[i*2+1]=(vz + wb*bvz + wc*cvz)*z;
        } else if (data) {
          const u=(uz + wb*buz + wc*cuz)*z, v=(vz + wb*bvz + wc*cvz)*z;
          const col=Math.min(tw-1,Math.floor((u-Math.floor(u))*tw));
          const row=Math.min(th-1,Math.floor((v-Math.floor(v))*th));
          const j = (row*tw+col)*4;
          if (data[j+3]<128) continue;
          rgba[k]=data[j]*r/255; rgba[k+1]=data[j+1]*g/255; rgba[k+2]=data[j+2]*blue/255;
        } else {
          rgba[k]=r; rgba[k+1]=g; rgba[k+2]=blue;
        }
        depth[i]=z;
        if (!cells) rgba[k+3]=emission;
        normals[k]=nx; normals[k+1]=ny; normals[k+2]=nz; normals[k+3]=shade;
      }
    }
  }

  function drawFace(f, m, scale, material) {
    let count=f.vertices.length, minZ=Infinity, maxZ=-Infinity;
    const repeatU=material.repeat?.[0] ?? 1, repeatV=material.repeat?.[1] ?? 1;
    for (let i=0; i<count; i++) {
      const a=f.vertices[i], p=original[i];
      p.x = m[0]*a.x + m[1]*a.y + m[2]*a.z + m[3];
      p.y = m[4]*a.x + m[5]*a.y + m[6]*a.z + m[7];
      p.z = m[8]*a.x + m[9]*a.y + m[10]*a.z + m[11];
      p.u = a.u*repeatU; p.v=a.v*repeatV;
      minZ=Math.min(minZ,p.z); maxZ=Math.max(maxZ,p.z);
    }
    if (maxZ<near || minZ>far) return;
    let points = original;
    if (minZ<near) { count=clip(points,count,front,near,1); points=front; }
    if (maxZ>far) { count=clip(points,count,back,far,-1); points=back; }
    if (count<3) return;
    for (let i=0; i<count; i++) {
      const p=points[i];
      p.iz=1/p.z;
      p.sx=cx+fx*p.x*p.iz; p.sy=cy-fy*p.y*p.iz;
      p.uz=p.u*p.iz; p.vz=p.v*p.iz;
    }
    let nx=(m[0]*f.nx + m[1]*f.ny + m[2]*f.nz)/scale;
    let ny=(m[4]*f.nx + m[5]*f.ny + m[6]*f.nz)/scale;
    let nz=(m[8]*f.nx + m[9]*f.ny + m[10]*f.nz)/scale;
    const p=points[0];
    if (nx*p.x + ny*p.y + nz*p.z > 0) { nx=-nx; ny=-ny; nz=-nz; }
    // Slight face contrast remains under ambient light, fixed in world coordinates.
    const worldY=view[1]*nx + view[5]*ny + view[9]*nz;
    const worldX=view[0]*nx + view[4]*ny + view[8]*nz;
    const shade=.83 + .17*worldY + .12*Math.abs(worldX);
    for (let i=2; i<count; i++) triangle(p,points[i-1],points[i],material,nx,ny,nz,shade);
  }

  // Deferred lighting only visits the projected bounds of each light and the
  // closest visible surface at each pixel. No per-face subdivision is needed.
  function illuminate(x,y,z,radius,{intensity,color}) {
    if (!(radius>0 && intensity>0)) return;
    const minZ = Math.max(near,z-radius), maxZ = Math.min(far,z+radius);
    const l = Math.max(0,Math.floor(cx+fx*(x-radius)/(x<radius ? minZ : maxZ)));
    const r = Math.min(width,Math.ceil(cx+fx*(x+radius)/(x> -radius ? minZ : maxZ)));
    const t = Math.max(0,Math.floor(cy-fy*(y+radius)/(y> -radius ? minZ : maxZ)));
    const b = Math.min(height,Math.ceil(cy-fy*(y-radius)/(y<radius ? minZ : maxZ)));
    const r2=radius*radius, red=(color>>16 & 255)/255, green=(color>>8 & 255)/255, blue=(color & 255)/255;
    for (let j=t; j<b; j++) for (let i=l; i<r; i++) {
      const index=j*width+i, d=depth[index], k=index*4;
      if (d<minZ || d>maxZ || (!cells && rgba[k+3]===255)) continue;
      const dx=x-rayX[i]*d, dy=y-rayY[j]*d, dz=z-d, dist=dx*dx+dy*dy+dz*dz;
      if (dist>=r2) continue;
      const dot=normals[k]*dx+normals[k+1]*dy+normals[k+2]*dz;
      const falloff=1-dist/r2;
      const power=intensity*falloff*falloff*(.2+.8*Math.max(0,dot)/Math.sqrt(dist+1e-6));
      const n=index*3;
      light[n]+=power*red; light[n+1]+=power*green; light[n+2]+=power*blue;
    }
  }

  function visit(group, parent, parentScale, lights) {
    if (!group.visible) return;
    const scale=parentScale*group.scale, m=compose(parent,transform(group,group.scale));
    for (const item of group.children) {
      if (!item.visible) continue;
      if (item.kind==='group') { visit(item,m,scale,lights); continue; }
      if ((item.kind==='light') !== lights) continue;
      const x=m[0]*item.x+m[1]*item.y+m[2]*item.z+m[3];
      const y=m[4]*item.x+m[5]*item.y+m[6]*item.z+m[7];
      const z=m[8]*item.x+m[9]*item.y+m[10]*item.z+m[11], radius=scale*item.radius;
      if (z+radius < near || z-radius > far ||
          Math.abs(x)>tx*z+clipX*radius || Math.abs(y)>ty*z+clipY*radius) continue;
      if (lights) { illuminate(x,y,z,radius,item); continue; }
      const tex=cells ? null : item.material.texture;
      if (tex) {
        dimensions(tex.width,tex.height);
        if (tex.rgba?.length !== tex.width*tex.height*4) throw RangeError('Invalid RGBA texture');
      }
      // The six faces of a solid box have a known order. Cull hidden
      // faces only when near clipping cannot expose the inside. Textured
      // boxes can have holes and the cell renderer keeps its own path.
      if (!cells && !tex && item.bounds && item.material.emissive===1) {
        const {l,r,t,b,n,f}=item.bounds;
        const nearest=m[11]+m[8]*(m[8]<0?r:l)+m[9]*(m[9]<0?t:b)+m[10]*(m[10]<0?f:n);
        if(nearest>near){
          const inv=-1/(scale*scale);
          const eyeX=(m[0]*m[3]+m[4]*m[7]+m[8]*m[11])*inv;
          const eyeY=(m[1]*m[3]+m[5]*m[7]+m[9]*m[11])*inv;
          const eyeZ=(m[2]*m[3]+m[6]*m[7]+m[10]*m[11])*inv;
          const faces=item.faces;
          if(eyeZ<n) drawFace(faces[0],m,scale,item.material);
          if(eyeZ>f) drawFace(faces[1],m,scale,item.material);
          if(eyeX<l) drawFace(faces[2],m,scale,item.material);
          if(eyeX>r) drawFace(faces[3],m,scale,item.material);
          if(eyeY>t) drawFace(faces[4],m,scale,item.material);
          if(eyeY<b) drawFace(faces[5],m,scale,item.material);
          continue;
        }
      }
      for (const f of item.faces) drawFace(f,m,scale,item.material);
    }
  }

  function finish({background,fog,fogStart,ambient}) {
    const bgR=background>>16 & 255, bgG=background>>8 & 255, bgB=background & 255;
    const fogR=fog>>16 & 255, fogG=fog>>8 & 255, fogB=fog & 255;
    const ar=ambient[0] ?? ambient, ag=ambient[1] ?? ambient, ab=ambient[2] ?? ambient;
    for (let i=0; i<pixels; i++) {
      const k=i*4, j=i*3, d=depth[i];
      if (d===Infinity) {
        rgba[k]=bgR; rgba[k+1]=bgG; rgba[k+2]=bgB;
      } else {
        if (rgba[k+3]===255 && d<=fogStart) continue;
        const t=d<=fogStart ? 0 : Math.min(1,(d-fogStart)/(far-fogStart));
        const haze=t*t*(3-2*t), lit=1-haze;
        const emission=rgba[k+3]/255, diff=(1-emission)*lit;
        const base=normals[k+3]*diff, glow=emission*lit;
        rgba[k]=rgba[k]*(glow + base*ar + diff*light[j]) + haze*fogR;
        rgba[k+1]=rgba[k+1]*(glow + base*ag + diff*light[j+1]) + haze*fogG;
        rgba[k+2]=rgba[k+2]*(glow + base*ab + diff*light[j+2]) + haze*fogB;
      }
      rgba[k+3]=255;
    }
  }

  function render(scene,camera={}) {
    const {fov=HALF_PI,aspect=width/height}=camera;
    near=scene.near; far=scene.far;
    if (![near,far,scene.fogStart,fov,aspect].every(Number.isFinite) ||
        !(near>0 && far>near && fov>0 && fov<Math.PI && aspect>0))
      throw RangeError('Invalid projection or clipping planes');
    view = inverseCamera(camera);
    tx=Math.tan(fov/2); ty=tx/aspect;
    clipX=Math.hypot(1,tx); clipY=Math.hypot(1,ty);
    fx=cx/tx; fy=cy/ty;
    for (let i=0; i<width; i++) rayX[i]=(i+.5-cx)/fx;
    for (let i=0; i<height; i++) rayY[i]=(cy-i-.5)/fy;
    depth.fill(Infinity);
    if (cells) surfaces.fill(null);
    light.fill(0);
    visit(scene,view,1,false);
    visit(scene,view,1,true);
    if (!cells) finish(scene);
    return result;
  }
  return {width,height,render};
}

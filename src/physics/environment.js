import {normalizeCollision} from './spatial.js';
import {boundingRadius} from './shapes.js';

// Convex parts are clipped against all sides of the region. A single
// polygon represents a 2D part. In 3D each polygon bounds one face.
function mesh(part, collider, d) {
  const points=[], faces=[];
  const face=(...ids)=>faces.push(ids.map(id=>points[id]));
  if(part.shape==='box') {
    for(let i=0;i<1<<d;i++) points.push(part.size.map((n,j)=>i & 1<<j ? n/2 : -n/2));
    face(0,1,3,2);
    if(d===3) {
      face(4,5,7,6);
      for(const [a,b] of [[0,1],[1,3],[3,2],[2,0]]) face(a,b,b+4,a+4);
    }
  } else if(part.shape==='convex') {
    const vertices=collider.vertices();
    for(let i=0;i<vertices.length;i+=d) points.push(Array.from(vertices.subarray(i,i+d)));
    if(d===2) faces.push(points);
    else {
      const ids=collider.indices();
      for(let i=0;i<ids.length;i+=3) face(ids[i],ids[i+1],ids[i+2]);
    }
  } else {
    // The rounded fallback uses inscribed rings, normalized to the solver's
    // full volume. Only needed for capsules and balls crossing multiple planes.
    const r=part.radius,h=part.halfHeight??0, sides=12;
    for(const sign of [-1,1]) for(let j=0;j<=4;j++) {
      if(!h && sign===1 && j===0) continue;
      const angle=(sign===-1?j-4:j)*Math.PI/8;
      const y=h*sign+r*Math.sin(angle),radius=r*Math.cos(angle);
      if(d===2) points.push([radius,y]);
      else {
        const start=points.length;
        for(let i=0;i<sides;i++) {
          const a=i*2*Math.PI/sides;
          points.push([radius*Math.cos(a),y,radius*Math.sin(a)]);
        }
        if(start) for(let i=0;i<sides;i++) {
          const a=start+i,b=start+(i+1)%sides;
          face(a-sides,b-sides,b,a);
        }
      }
    }
    if(d===2) faces.push([...points,...points.slice().reverse().map(([x,y])=>[-x,y])]);
  }
  return {faces, ...measure(faces,d)};
}

// Split a convex polygon into triangles or a convex polyhedron into
// tetrahedra using any boundary vertex. Absolute weights allow either winding.
function measure(faces,d) {
  const origin=faces[0][0], center=Array(d).fill(0);
  const offset=p=>p.map((n,i)=>n-origin[i]);
  let weight=0;
  for(const polygon of faces) {
    const a=polygon[0],[x,y,z]=offset(a);
    for(let i=1;i+1<polygon.length;i++) {
      const b=polygon[i],c=polygon[i+1];
      const [u,v,w]=offset(b),[p,q,r]=offset(c);
      const k=Math.abs(d===2?u*q-v*p:x*(v*r-w*q)+y*(w*p-u*r)+z*(u*q-v*p));
      weight+=k;
      for(let j=0;j<d;j++) center[j]+=k*(origin[j]+b[j]+c[j]+(d===3?a[j]:0));
    }
  }
  return {weight,center:center.map(n=>weight?n/(weight*(d+1)):0)};
}

function clip(faces,axis,edge,sign,d) {
  const result=[],cap=[];
  for(const polygon of faces) {
    const output=[];
    let a=polygon.at(-1);
    for(const b of polygon) {
      const inside=sign*(b[axis]-edge)>=0;
      if(inside!==(sign*(a[axis]-edge)>=0)) {
        const t=(edge-a[axis])/(b[axis]-a[axis]);
        const cut=a.map((n,i)=>i===axis?edge:n+t*(b[i]-n));
        cap.push(cut);
        output.push(cut);
      }
      if(inside) output.push(b);
      a=b;
    }
    if(output.length>=3) result.push(output);
  }
  if(d===3 && cap.length>=3) {
    // Close the cut before clipping the next plane.
    const u=(axis+1)%3,v=(axis+2)%3;
    const mean=i=>cap.reduce((s,p)=>s+p[i],0)/cap.length;
    const x=mean(u),y=mean(v);
    const angle=p=>Math.atan2(p[v]-y,p[u]-x);
    cap.sort((a,b)=>angle(a)-angle(b));
    result.push(cap);
  }
  return result;
}

function rotation(r,d) {
  if(d===2) {
    const c=Math.cos(r),s=Math.sin(r);
    return ([x,y])=>[x*c-y*s,x*s+y*c];
  }
  return ([x,y,z])=>{
    const a=2*(r.y*z-r.z*y),b=2*(r.z*x-r.x*z),c=2*(r.x*y-r.y*x);
    return [x+r.w*a+r.y*c-r.z*b,y+r.w*b+r.z*a-r.x*c,z+r.w*c+r.x*b-r.y*a];
  };
}

// Integrate a unit circle/sphere between two parallel planes. This common
// waterline case is exact and invariant under the ball's spin.
function slice(lo,hi,axis,r,d) {
  const area=d===2 ? x=>Math.asin(x)+x*Math.sqrt(1-x*x) : x=>x-x*x*x/3;
  const moment=d===2 ? x=>-2/3*(1-x*x)**1.5 : x=>x*x*(2-x*x)/4;
  const a=Math.max(-1,lo[axis]/r),b=Math.min(1,hi[axis]/r);
  const amount=area(b)-area(a), center=Array(d).fill(0);
  if(amount<=0) return null;
  center[axis]=r*(moment(b)-moment(a))/amount;
  return {fraction:amount/(d===2?Math.PI:4/3),center};
}

function immerse(data,offset,size,d) {
  const {part,collider,radius}=data;
  const lo=offset.map((n,i)=>n-size[i]/2),hi=offset.map((n,i)=>n+size[i]/2);
  const cuts=[];
  for(let i=0;i<d;i++) {
    if(lo[i]>=radius || hi[i]<=-radius) return null;
    if(lo[i]>-radius || hi[i]<radius) cuts.push(i);
  }
  if(!cuts.length && part.shape!=='convex') return {fraction:1,center:Array(d).fill(0)};
  if(part.shape==='ball' && cuts.length===1) return slice(lo,hi,cuts[0],radius,d);
  const local=data.mesh??=mesh(part,collider,d);
  const rotate=part.shape==='ball'?p=>p:rotation(collider.rotation(),d);
  if(!cuts.length) return {fraction:1,center:rotate(local.center)};
  let faces=local.faces.map(polygon=>polygon.map(rotate));
  for(const i of cuts) {
    if(lo[i]>-radius) faces=clip(faces,i,lo[i],1,d);
    if(hi[i]<radius) faces=clip(faces,i,hi[i],-1,d);
    if(!faces.length) return null;
  }
  const {weight,center}=measure(faces,d);
  return weight>0?{fraction:Math.min(1,weight/local.weight),center}:null;
}

export function environmentSystem({api,lookup,read,vector,tuple,live,forced,
  tickRate,dimensions:d,positive,nonnegative}) {
  const fields=new Set(), cache=new Map(), torques=new Set();
  const zero=()=>Array(d).fill(0);
  const coordinates=(value,name)=>Object.freeze(read(value,name));

  function sample(field,body) {
    const raw=lookup(body), moment=zero();
    let volume=0,total=0;
    if(!body.sensor && (field.mask & body.layer)) {
      let parts=cache.get(body);
      if(!parts) {
        parts=(body.parts??[body]).map((part,i)=>{
          const collider=raw.collider(i);
          return {part,collider,radius:boundingRadius(part),volume:collider.volume()};
        });
        cache.set(body,parts);
      }
      // A mesh normalized to the full capsule/sphere volume can slightly
      // overfill a small region. Bound each part by the region itself.
      const capacity=field.size.reduce((a,b)=>a*b,1);
      for(const data of parts) {
        total+=data.volume;
        const position=tuple(data.collider.translation());
        const local=immerse(data,field.position.map((n,i)=>n-position[i]),field.size,d);
        if(!local) continue;
        const displaced=Math.min(capacity,data.volume*local.fraction);
        volume+=displaced;
        for(let i=0;i<d;i++) moment[i]+=displaced*(position[i]+local.center[i]);
      }
    }
    const center=volume?moment.map(n=>n/volume):body.position;
    return {fraction:volume?volume/total:0,volume,center};
  }

  function environment({kind,position,size,flow=zero(),mask,
    buoyancy=kind==='water'?1:0,drag=kind==='water'?3:1}) {
    live();
    if(kind!=='water' && kind!=='wind') throw TypeError('Expected water or wind');
    if(kind==='wind' && buoyancy!==0) throw RangeError('Wind cannot supply buoyancy');
    nonnegative(buoyancy,'buoyancy');
    nonnegative(drag,'drag');
    flow=coordinates(flow,'flow');
    size=coordinates(size,'size');
    for(const n of size) positive(n/2,'half extent');
    function active() {
      live();
      if(!fields.has(field)) throw Error('Environment has been removed');
    }
    const field=Object.freeze({kind,position:coordinates(position,'position'),size,
      mask:normalizeCollision({mask}).mask,buoyancy,drag,
      get flow(){return flow;},
      setFlow(value){active();flow=coordinates(value,'flow');},
      sample(body){
        active();
        const result=sample(field,body);
        Object.freeze(result.center);
        return Object.freeze(result);
      },
      remove(){fields.delete(field);if(!fields.size) cache.clear();}
    });
    fields.add(field);
    return field;
  }

  function beforeStep() {
    if(!fields.size) return;
    const gravity=api.gravity;
    for(const body of api.bodies) {
      if(body.type!=='dynamic' || body.sensor) continue;
      const raw=lookup(body), motion=zero();
      let rate=0;
      for(const field of fields) {
        if(!(field.mask & body.layer)) continue;
        const {fraction,volume,center}=sample(field,body);
        if(!fraction) continue;
        if(field.buoyancy) {
          // Displaced weight acts at the wet centroid. Uneven immersion
          // therefore produces a restoring torque even on a compound hull.
          const lift=gravity.map(g=>-g*volume*field.buoyancy);
          raw.addForceAtPoint(vector(lift),vector(center),true);
          forced.add(raw);
          torques.add(raw);
        }
        const contribution=fraction*field.drag;
        rate+=contribution;
        for(let i=0;i<d;i++) motion[i]+=field.flow[i]*contribution;
      }
      if(!rate) continue;
      // Blend overlapping currents by drag rate and solve the linear decay
      // analytically. A high drag or slow tick can never reverse a velocity.
      const blend=-Math.expm1(-rate/tickRate), mass=body.mass;
      const impulse=body.velocity.map((v,i)=>(motion[i]/rate-v)*blend*mass);
      raw.applyImpulse(vector(impulse),true);
      const spin=raw.angvel();
      raw.setAngvel(d===2?spin*(1-blend):vector(tuple(spin).map(v=>v*(1-blend))),true);
    }
  }
  return {environment,beforeStep,
    afterStep(){for(const raw of torques) raw.resetTorques(false);torques.clear();},
    onRemove(body){cache.delete(body);torques.delete(lookup(body));},
    free(){fields.clear();cache.clear();torques.clear();}
  };
}

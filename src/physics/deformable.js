import {deformationContext} from './deformable-world.js';
import {coordinates,lattice} from './lattice.js';
import {measure,volumeConstraint} from './volume.js';

const length=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1],(b[2]??0)-(a[2]??0));
const frozen=Object.freeze;
const ids=vertices=>frozen(vertices.map(v=>v.body.id));

// Links store references to the shared prediction buffers. Neither cell nor
// bending constraints may connect two fragments through a severed link.
function link(a,b,alpha) {
  const rest=length(a.p,b.p);
  const axis=a.p.map((x,k)=>(b.p[k]-x)/rest);
  return {a,b,axis,alpha,initial:rest,rest,lambda:0,broken:false};
}

function project(edge) {
  const {a,b,alpha,rest}=edge;
  if (!(a.w+b.w)) return;
  const p=a.p,q=b.p;
  const distance=length(p,q);
  const change=(rest-distance-alpha*edge.lambda)/(a.w+b.w+alpha);
  edge.lambda+=change;
  for (let k=0;k<p.length;k++) {
    const offset=change*(distance ? (q[k]-p[k])/distance : edge.axis[k]);
    p[k]-=a.w*offset;
    q[k]+=b.w*offset;
  }
}

// Dampen only motion along a link. Equal and opposite impulses preserve
// centre-of-mass velocity, and a translating or spinning body is unaffected.
function damp({a,b},fraction) {
  if (!(a.w+b.w)) return;
  let dot=0,squared=0;
  for (let k=0;k<a.x.length;k++) {
    const delta=b.x[k]-a.x[k];
    squared+=delta*delta;
    dot+=delta*(b.v[k]-a.v[k]);
  }
  if (!squared) return;
  const impulse=fraction*dot/(squared*(a.w+b.w));
  for (let k=0;k<a.x.length;k++) {
    const delta=impulse*(b.x[k]-a.x[k]);
    a.v[k]+=a.w*delta;
    b.v[k]-=b.w*delta;
  }
}

function components(vertices,edges) {
  const adjacent=new Map(vertices.map(v=>[v,[]]));
  for (const {a,b} of edges) {
    adjacent.get(a).push(b);
    adjacent.get(b).push(a);
  }
  const visited=new Set(), result=[];
  for (const start of vertices) {
    if (visited.has(start)) continue;
    const part=[start];
    visited.add(start);
    for (const v of part) for (const other of adjacent.get(v)) {
      if (visited.has(other)) continue;
      visited.add(other);
      part.push(other);
    }
    result.push(frozen(part.map(v=>v.body)));
  }
  return frozen(result);
}

export function createDeformable(world,options) {
  const context=deformationContext(world);
  const config=lattice(world.dimensions,options);
  const nodes=[];
  try {
    for (const desc of config.bodies) nodes.push(world.ball(desc));
    return assemble(world,context,config,frozen(nodes));
  } catch (error) {
    for (const body of nodes) world.removeBody(body);
    throw error;
  }
}

function assemble(world,context,config,nodes) {
  const {dimensions:d,tickRate:hz}=world;
  const {kind,bulk,iterations,damping,stiffness,bend,tearStrain,yieldStrain,creep,plasticLimit}=config;
  const relaxation=-Math.expm1(-damping/hz),flow=-Math.expm1(-creep/hz);
  let vertices=nodes.map(body=>({body,w:1/body.mass,p:body.position,x:body.position,
    prediction:Array(d).fill(0),v:body.velocity}));
  const at=i=>vertices[i];
  const key=(i,j)=>Math.min(i,j)*nodes.length+Math.max(i,j);
  const byPair=new Map();
  let edges=config.edges.map(([i,j,order])=>{
    // The open weave of a net offers less diagonal support than a sheet.
    const shear=kind==='net' && order>1 ? .06 : 1/order;
    const e=link(at(i),at(j),hz*hz/(shear*stiffness));
    byPair.set(key(i,j),e);
    return e;
  });
  let bends=config.bends.map(([i,j,k])=>({
    edge:link(at(i),at(k),hz*hz/(bend*stiffness)),
    supports:[byPair.get(key(i,j)),byPair.get(key(j,k))]
  }));
  let cells=config.cells.map(indices=>{
    const members=indices.map(at), supports=[];
    for (const i of indices) for (const j of indices) if (i<j) supports.push(byPair.get(key(i,j)));
    const points=members.map(v=>v.p),rest=measure(points);
    return {members,supports,rest,alpha:bulk ? Math.abs(rest)*hz*hz/bulk : 0,
      constraint:bulk ? volumeConstraint(points,members.map(v=>v.w),rest) : null};
  });
  byPair.clear();
  let graph,parts,retired=false;
  function active() {
    if (retired) throw Error('Deformable has been removed');
  }
  function prune() {
    const supported=entry=>!entry.supports.some(e=>e.broken);
    edges=edges.filter(e=>!e.broken);
    cells=cells.filter(supported);
    bends=bends.filter(supported);
    graph=parts=undefined;
  }
  function sever(test) {
    let count=0;
    for (const e of edges) if (test(e)) {
      e.broken=true;
      count++;
    }
    if (count) prune();
    return count;
  }
  function cut(axis,coordinate) {
    active();
    if (!Number.isInteger(axis) || axis<0 || axis>=d || !Number.isFinite(coordinate))
      throw RangeError('Invalid cutting plane');
    for (const v of vertices) v.side=v.body.position[axis]<coordinate;
    return sever(({a,b})=>a.side!==b.side);
  }

  // Project the next free positions, then feed corrections back as velocities.
  // Rapier still advances time exactly once and owns CCD, contacts and sensors.
  // Its force accumulator already contains wind, buoyancy and external loads.
  function solve() {
    const g=world.gravity;
    for (const v of vertices) {
      v.x=v.body.position;
      v.v=v.body.velocity;
      const force=v.w && context.takeForce(v.body);
      for (let k=0;k<d;k++) {
        const dv=v.w ? (g[k]+(force ? force[k]*v.w : 0))/hz : 0;
        // Compare with ballistic motion at the *incoming* velocity. This
        // bundles gravity, loads and projection into one impulse.
        v.prediction[k]=v.x[k]+v.v[k]/hz;
        v.v[k]+=dv;
      }
    }
    for (const e of edges) {
      e.lambda=0;
      if (damping) damp(e,relaxation);
    }
    for (const v of vertices) for (let k=0;k<d;k++) v.p[k]=v.x[k]+v.v[k]/hz;
    for (const {edge} of bends) edge.lambda=0;
    if (bulk) for (const cell of cells) cell.constraint.reset();
    for (let n=0;n<iterations;n++) {
      // Alternate traversal so one end doesn't always receive the last correction.
      for (let i=0;i<edges.length;i++) project(edges[n%2 ? edges.length-1-i : i]);
      for (const {edge} of bends) project(edge);
      if (bulk) for (const cell of cells) cell.constraint.solve(cell.alpha);
    }
    for (const v of vertices) if (v.w) {
      const impulse=v.p.map((x,k)=>(x-v.prediction[k])*hz/v.w);
      if (impulse.some(n=>n!==0)) v.body.applyImpulse(impulse);
    }
  }

  // Evaluate strain after contacts, using the *actual* configuration. Plastic
  // flow only consumes strain beyond yield and is bounded by the original shape.
  function damage() {
    if (tearStrain===undefined && yieldStrain===undefined) return;
    for (const v of vertices) v.x=v.body.position;
    sever(e=>{
      const strain=length(e.a.x,e.b.x)/e.rest-1;
      if (tearStrain!==undefined && strain>=tearStrain) return true;
      if (yieldStrain!==undefined && Math.abs(strain)>yieldStrain) {
        const step=e.rest*flow*(strain-Math.sign(strain)*yieldStrain);
        const next=Math.max(e.initial*(1-plasticLimit),Math.min(e.initial*(1+plasticLimit),e.rest+step));
        if (next!==e.rest) { e.rest=next; graph=undefined; }
      }
      return false;
    });
  }
  function snapshot() {
    active();
    return graph??=frozen({id,kind,nodes:ids(vertices),
      links:frozen(edges.map(({a,b,rest})=>frozen([a.body.id,b.body.id,rest]))),
      cells:frozen(cells.map(cell=>ids(cell.members)))});
  }
  function dispose() {
    retired=true;
    vertices=[]; edges=[]; cells=[]; bends=[];
    graph=parts=undefined;
  }
  function remove(body) {
    const node=vertices.find(v=>v.body===body);
    vertices=vertices.filter(v=>v!==node);
    sever(({a,b})=>a===node || b===node);
    graph=parts=undefined;
    if (!vertices.length) dispose();
    return retired;
  }
  function free() {
    if (retired) return;
    // Detach the graph once for bulk removal, even on a 1024-node mesh.
    edges=[]; cells=[]; bends=[];
    for (const v of vertices) world.removeBody(v.body);
  }
  const mesh=frozen({
    get id(){return id;}, kind,nodes,cut,snapshot,free,
    groups() { active(); return parts??=components(vertices,edges); },
    applyImpulse(value) {
      active();
      const total=coordinates(value,d,'impulse');
      const mobile=vertices.filter(v=>v.w);
      if (!mobile.length) throw Error('No free nodes');
      const share=total.map(x=>x/mobile.length);
      for (const v of mobile) v.body.applyImpulse(share);
    }
  });
  const id=context.attach({mesh,solve,damage,remove,dispose});
  return mesh;
}

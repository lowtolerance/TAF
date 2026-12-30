// Simulation coordinates only. Use the same routes in a text view or a 3D camera.
function integer(n,min,max) {
  return Number.isSafeInteger(n) && n>=min && n<=max;
}

function budget({maxVisited=Number.MAX_SAFE_INTEGER}={}) {
  if (!integer(maxVisited,1,Number.MAX_SAFE_INTEGER)) throw RangeError('Invalid navigation budget');
  return maxVisited;
}

// Equal priorities prefer a shorter remaining distance, then a stable cell or face ID.
function before(a,b) {
  return a.f<b.f || (a.f===b.f && (a.h<b.h || (a.h===b.h && a.id<b.id)));
}

function push(heap,node) {
  let i=heap.length;
  while (i>0) {
    const parent=(i-1)>>1;
    if (!before(node,heap[parent])) break;
    heap[i]=heap[parent];
    i=parent;
  }
  heap[i]=node;
}

function pop(heap) {
  const first=heap[0], last=heap.pop();
  if (!heap.length) return first;
  let i=0;
  while (2*i+1<heap.length) {
    let child=2*i+1;
    if (child+1<heap.length && before(heap[child+1],heap[child])) child++;
    if (!before(heap[child],last)) break;
    heap[i]=heap[child];
    i=child;
  }
  heap[i]=last;
  return first;
}

// Keep only the explored neighborhood. Obsolete heap entries don't consume the
// expansion budget. Zero heuristic and no target produces a reverse flow field.
function search(start,target,limit,estimate,neighbors) {
  const best=new Map(), heap=[];
  let visited=0;
  function enqueue(id,cost,parent) {
    const previous=best.get(id);
    if (previous && (previous.done || cost>=previous.cost)) return;
    const h=estimate(id);
    const node={id,cost,parent,h,f:cost+h,done:false};
    best.set(id,node);
    push(heap,node);
  }
  enqueue(start,0,null);
  while (heap.length) {
    const node=pop(heap);
    if (best.get(node.id)!==node) continue;
    if (visited===limit) return {best,visited,status:'budget'};
    visited++;
    node.done=true;
    if (node.id===target) return {best,visited,status:'found'};
    neighbors(node.id,(id,weight)=>enqueue(id,node.cost+weight,node.id));
  }
  return {best,visited,status:'unreachable'};
}

function trace(best,id) {
  const path=[];
  for (;id!==null;id=best.get(id).parent) path.push(id);
  return path.reverse();
}

function failed(status='unreachable',visited=0) {
  return {status,visited,points:[],cost:null};
}

function weight(value) {
  if (!integer(value,0,65535)) throw RangeError('Invalid navigation cell cost');
  return value;
}

export function createNavGrid({width,height,cost=()=>1,diagonal=false}) {
  if (!integer(width,1,262144) || !integer(height,1,262144) || width*height>262144)
    throw RangeError('Invalid navigation grid size');
  if (typeof cost!=='function' || typeof diagonal!=='boolean')
    throw TypeError('Expected cost function and boolean diagonal');
  const cells=new Uint16Array(width*height);
  for (let i=0;i<cells.length;i++) cells[i]=weight(cost(i%width,Math.floor(i/width)));
  let revision=0;

  function index(x,y) {
    if (!integer(x,0,width-1) || !integer(y,0,height-1))
      throw RangeError('Point outside navigation grid');
    return y*width+x;
  }
  const at=({x,y})=>index(x,y);
  const point=id=>({x:id%width,y:Math.floor(id/width)});
  function setCost(x,y,value) {
    const id=index(x,y);
    if (cells[id]!==weight(value)) {
      cells[id]=value;
      revision++;
    }
  }

  // Integer tenths make route comparisons exact even on large weighted maps.
  // Reversing the search reverses the cost direction as well.
  function edges(reverse) {
    return (id,visit)=>{
      const x=id%width;
      const left=x>0 && cells[id-1], right=x+1<width && cells[id+1];
      const up=cells[id-width], down=cells[id+width];
      function add(next,scale=10) {
        if (cells[next]) visit(next,scale*cells[reverse?id:next]);
      }
      if (left) add(id-1);
      if (right) add(id+1);
      if (up) add(id-width);
      if (down) add(id+width);
      if (diagonal) {
        if (up && left) add(id-width-1,14);
        if (up && right) add(id-width+1,14);
        if (down && left) add(id+width-1,14);
        if (down && right) add(id+width+1,14);
      }
    };
  }

  function path(from,to,options) {
    const start=at(from), goal=at(to), limit=budget(options);
    if (!cells[start] || !cells[goal]) return failed();
    const {x,y}=point(goal);
    function estimate(id) {
      const dx=Math.abs(x-id%width), dy=Math.abs(y-Math.floor(id/width));
      return 10*(dx+dy)-(diagonal?6*Math.min(dx,dy):0);
    }
    const {best,visited,status}=search(start,goal,limit,estimate,edges(false));
    if (status!=='found') return failed(status,visited);
    return {status,visited,points:trace(best,goal).map(point),cost:best.get(goal).cost/10};
  }

  function flow(to,options) {
    const goal=at(to), limit=budget(options), stamp=revision;
    const {best,visited,status}=cells[goal] ? search(goal,null,limit,()=>0,edges(true)) :
      {best:new Map(),visited:0,status:'unreachable'};
    function settled(from) {
      if (revision!==stamp) throw Error('Stale flow field');
      const node=best.get(at(from));
      return node?.done ? node : null;
    }
    return Object.freeze({
      visited,complete:status!=='budget',get stale() { return revision!==stamp; },
      distance(from) { const node=settled(from); return node ? node.cost/10 : Infinity; },
      next(from) { const node=settled(from); return node && node.parent!==null ? point(node.parent) : null; },
    });
  }

  return Object.freeze({width,height,get revision() { return revision; },
    cost:(x,y)=>cells[index(x,y)],setCost,path,flow});
}

function vector({x,y,z}) {
  if (![x,y,z].every(n=>Number.isFinite(n) && Math.abs(n)<=1e9))
    throw RangeError('Invalid navigation mesh point');
  return {x,y,z};
}
const delta=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const length=v=>Math.sqrt(dot(v,v));
const distance=(a,b)=>length(delta(a,b));
const lerp=(a,b,t)=>({x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y),z:a.z+t*(b.z-a.z)});

function surface(a,b,c) {
  const u=delta(b,a), v=delta(c,a), normal=cross(u,v);
  const area2=dot(normal,normal);
  if (area2<=1e-24*Math.max(dot(u,u),dot(v,v))**2)
    throw RangeError('Degenerate navigation triangle');
  // Convert the same world-space tolerance to each barycentric axis.
  const tolerance=1e-6/Math.sqrt(area2);
  const sMargin=length(v)*tolerance, tMargin=length(u)*tolerance;
  const diagonalMargin=length(delta(c,b))*tolerance;
  return {
    center:{x:(a.x+b.x+c.x)/3,y:(a.y+b.y+c.y)/3,z:(a.z+b.z+c.z)/3},
    links:new Map(),blocked:false,
    contains(p) {
      const r=delta(p,a);
      if (Math.abs(dot(normal,r))>1e-6*Math.sqrt(area2)) return false;
      const s=dot(cross(r,v),normal)/area2, t=dot(cross(u,r),normal)/area2;
      return s>=-sMargin && t>=-tMargin && s+t<=1+diagonalMargin;
    },
  };
}

// Minimize the two adjacent segment lengths with the waypoint constrained
// to the shared edge. This also works for two triangles on different slopes.
function crossing([a,b],from,to) {
  const edge=delta(b,a), norm2=dot(edge,edge);
  const p=dot(delta(from,a),edge)/norm2, q=dot(delta(to,a),edge)/norm2;
  const h=distance(from,lerp(a,b,p)), k=distance(to,lerp(a,b,q));
  const t=h+k===0 ? (p+q)/2 : (p*k+q*h)/(h+k);
  return lerp(a,b,Math.max(0,Math.min(1,t)));
}

export function createNavMesh({vertices,triangles}) {
  if (!Array.isArray(vertices) || !integer(vertices.length,3,196608) ||
      !Array.isArray(triangles) || !integer(triangles.length,1,65536))
    throw RangeError('Invalid navigation mesh size');
  const points=Array.from(vertices,vector), faces=[], portals=new Map();
  let revision=0;
  for (const indices of triangles) {
    if (!Array.isArray(indices) || indices.length!==3 ||
        !Array.from(indices).every(i=>integer(i,0,points.length-1)))
      throw RangeError('Invalid navigation triangle');
    const id=faces.length, face=surface(...indices.map(i=>points[i]));
    for (let i=0;i<3;i++) {
      const a=indices[i], b=indices[(i+1)%3];
      const key=Math.min(a,b)*points.length+Math.max(a,b);
      const other=portals.get(key);
      if (other===undefined) portals.set(key,id);
      else {
        if (other===null || face.links.has(other))
          throw RangeError('Non-manifold or repeated navigation triangle');
        const edge=[points[a],points[b]];
        faces[other].links.set(id,edge);
        face.links.set(other,edge);
        portals.set(key,null);
      }
    }
    faces.push(face);
  }

  function locate(point) {
    const p=vector(point);
    const index=faces.findIndex(face=>!face.blocked && face.contains(p));
    return index<0 ? null : index;
  }

  function setBlocked(index,blocked) {
    if (!integer(index,0,faces.length-1) || typeof blocked!=='boolean')
      throw RangeError('Invalid blocked triangle');
    if (faces[index].blocked!==blocked) {
      faces[index].blocked=blocked;
      revision++;
    }
  }

  function path(from,to,options) {
    const a=vector(from), b=vector(to), limit=budget(options);
    const start=locate(a), goal=locate(b);
    if (start===null || goal===null) return {...failed(),triangles:[]};
    const estimate=id=>distance(faces[id].center,faces[goal].center);
    const {best,status,visited}=search(start,goal,limit,estimate,(id,visit)=>{
      for (const next of faces[id].links.keys()) {
        if (!faces[next].blocked) visit(next,distance(faces[id].center,faces[next].center));
      }
    });
    if (status!=='found') return {...failed(status,visited),triangles:[]};
    const route=trace(best,goal), path=[a], edges=[];
    for (let i=1;i<route.length;i++) {
      const edge=faces[route[i-1]].links.get(route[i]);
      edges.push(edge);
      path.push(lerp(...edge,.5));
    }
    path.push(b);
    for (let i=1;i<path.length-1;i++) path[i]=crossing(edges[i-1],path[i-1],path[i+1]);
    for (let i=path.length-2;i>0;i--) path[i]=crossing(edges[i-1],path[i-1],path[i+1]);
    let cost=0;
    for (let i=1;i<path.length;i++) cost+=distance(path[i-1],path[i]);
    return {status,visited,points:path,triangles:route,cost};
  }

  return Object.freeze({get revision() { return revision; },locate,setBlocked,path});
}

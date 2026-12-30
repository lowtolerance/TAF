// All generators work in simulation cells. A renderer needs no random stream.
import {noise} from '../ui/transition-kind.js';

function check(ok,field) {
  if (!ok) throw RangeError('Invalid generation '+field);
}
const integer=(n,min,max)=>Number.isSafeInteger(n) && n>=min && n<=max;
const label=s=>typeof s==='string' && s.length>=1 && s.length<=128;
const point=(id,w)=>({x:id%w,y:Math.floor(id/w)});

function seedKey(seed) {
  check(Number.isSafeInteger(seed) || label(seed),'seed');
  const text=String(seed);
  let n=typeof seed==='number'?1:0x811c9dc5;
  for (let i=0;i<text.length;i++) n=Math.imul(n^text.charCodeAt(i),0x01000193);
  return n;
}

export function createSeededRandom(seed) {
  const key=seedKey(seed);
  let index=0;
  function next() {
    check(index<0x100000000,'stream exhausted');
    return noise(index++,key);
  }
  function int(limit) {
    check(integer(limit,1,0x100000000),'random limit');
    // Reject a partial bucket so every choice has the same probability.
    const end=0x100000000-0x100000000%limit;
    let value;
    do value=next()*0x100000000; while (value>=end);
    return value%limit;
  }
  function restore(save) {
    check(save?.version===1 && save.seed===seed && integer(save.index,0,0x100000000),'random cursor');
    index=save.index;
  }
  return Object.freeze({next,int,restore,snapshot:()=>({version:1,seed,index})});
}

function dimensions(w,h,min,area=65536) {
  check(integer(w,min,512) && integer(h,min,512) && w*h<=area,'dimensions');
}
function index(p,w,h) {
  check(integer(p?.x,0,w-1) && integer(p.y,0,h-1),'point');
  return p.y*w+p.x;
}
function grid({width:w,height:h,rows}) {
  dimensions(w,h,1);
  check(Array.isArray(rows) && rows.length===h,'rows');
  const cells=new Uint8Array(w*h);
  for (let y=0;y<h;y++) {
    const row=rows[y];
    check(typeof row==='string' && row.length===w && /^[.#]+$/.test(row),'row');
    for (let x=0;x<w;x++) cells[y*w+x]=Number(row[x]==='.');
  }
  return cells;
}

// Orthogonal breadth-first traversal. The last point is a farthest endpoint.
function flood(open,w,start,seen=new Uint8Array(open.length)) {
  const queue=[];
  function visit(i) {
    if (open[i] && !seen[i]) {
      seen[i]=1;
      queue.push(i);
    }
  }
  visit(start);
  for (let n=0;n<queue.length;n++) {
    const i=queue[n];
    if (i%w) visit(i-1);
    if (i%w<w-1) visit(i+1);
    visit(i-w);
    visit(i+w);
  }
  return queue;
}
export function validateConnectivity(map,from) {
  const open=grid(map),{width:w,height:h}=map;
  const start=from===undefined ? open.indexOf(1) : index(from,w,h);
  const total=open.reduce((n,v)=>n+v,0), reachable=flood(open,w,start).length;
  return {connected:total>0 && total===reachable,reachable,total};
}
function layout(cells,w,h) {
  const start=flood(cells,w,cells.indexOf(1)).at(-1);
  const end=flood(cells,w,start).at(-1);
  const rows=[];
  for (let i=0;i<cells.length;i+=w) rows.push(Array.from(cells.subarray(i,i+w),v=>v?'.':'#').join(''));
  return {width:w,height:h,rows,spawn:point(start,w),exit:point(end,w)};
}

// Divide each axis into strips. Each room reserves one tile for its outer wall.
function strips(length,span) {
  const count=Math.min(Math.floor((length-1)/4),Math.ceil((length-1)/span));
  return Array.from({length:count+1},(_,i)=>Math.floor(i*(length-1)/count));
}

// A module may contain walls or pillars. Every open cell must reach the
// center, where the corridor carver enters the module.
function roomModules(modules) {
  check(Array.isArray(modules) && modules.length<=32,'room modules');
  const ids=new Set();
  return Array.from(modules,({id,rows})=>{
    const width=rows?.[0]?.length,height=rows?.length;
    check(label(id) && !ids.has(id) && integer(width,3,31) && integer(height,3,31) &&
      validateConnectivity({width,height,rows},{x:width>>1,y:height>>1}).connected,'room module');
    ids.add(id);
    return {id,width,height,rows};
  });
}

export function generateDungeon({width:w,height:h,seed,roomSpan=8,modules=[]}) {
  dimensions(w,h,9);
  check(integer(roomSpan,4,32),'room span');
  const rng=createSeededRandom(seed), cells=new Uint8Array(w*h), rooms=[];
  const xs=strips(w,roomSpan),ys=strips(h,roomSpan),patterns=roomModules(modules);
  function size(a,b,length=3+rng.int(b-a-3)) {
    return [a+1+rng.int(b-a-length),length];
  }
  function carve(a,b) {
    let x=a.x+(a.width>>1),y=a.y+(a.height>>1);
    const tx=b.x+(b.width>>1),ty=b.y+(b.height>>1);
    function horizontal() {
      while (x!==tx) { x+=Math.sign(tx-x); cells[y*w+x]=1; }
    }
    function vertical() {
      while (y!==ty) { y+=Math.sign(ty-y); cells[y*w+x]=1; }
    }
    if (rng.int(2)) { horizontal(); vertical(); }
    else { vertical(); horizontal(); }
  }
  for (let j=1;j<ys.length;j++) for (let i=1;i<xs.length;i++) {
    let pattern;
    if (patterns.length) {
      const fits=patterns.filter(p=>p.width<xs[i]-xs[i-1] && p.height<ys[j]-ys[j-1]);
      check(fits.length,'room module fit');
      pattern=fits[rng.int(fits.length)];
    }
    const [x,width]=size(xs[i-1],xs[i],pattern?.width);
    const [y,height]=size(ys[j-1],ys[j],pattern?.height);
    for (let row=0;row<height;row++) for (let col=0;col<width;col++)
      if (!pattern || pattern.rows[row][col]==='.') cells[(row+y)*w+x+col]=1;
    const room={x,y,width,height};
    if (pattern) room.module=pattern.id;
    const left=i>1 && rooms.at(-1), up=j>1 && rooms.at(1-xs.length);
    // Always connect to the existing tree. Occasionally carve a second route.
    if (left && up) {
      const extra=rng.int(4)===0;
      if (extra || rng.int(2)) carve(room,left);
      else carve(room,up);
      if (extra) carve(room,up);
    } else if (left || up) carve(room,left || up);
    rooms.push(room);
  }
  return {...layout(cells,w,h),rooms};
}

export function generateCave({width:w,height:h,seed,density=.45,rounds=4}) {
  dimensions(w,h,5);
  check(Number.isFinite(density) && density>=0 && density<=1 && integer(rounds,0,16),'cave rules');
  const rng=createSeededRandom(seed);
  let cells=new Uint8Array(w*h), next=new Uint8Array(w*h);
  for (let y=1;y<h-1;y++) for (let x=1;x<w-1;x++) cells[y*w+x]=Number(rng.next()>=density);
  for (let turn=0;turn<rounds;turn++) {
    for (let y=1;y<h-1;y++) for (let x=1;x<w-1;x++) {
      const i=y*w+x;
      const count=cells[i-1]+cells[i+1]+cells[i-w-1]+cells[i-w]+cells[i-w+1]+
        cells[i+w-1]+cells[i+w]+cells[i+w+1];
      next[i]=count===4?cells[i]:Number(count>4);
    }
    [cells,next]=[next,cells];
  }
  // Strip isolated pockets and guarantee a small refuge even after full erosion.
  const seen=new Uint8Array(w*h);
  let largest=[];
  for (let i=0;i<cells.length;i++) if (cells[i] && !seen[i]) {
    const component=flood(cells,w,i,seen);
    if (component.length>largest.length) largest=component;
  }
  cells.fill(0);
  if (largest.length>=9) for (const i of largest) cells[i]=1;
  else for (let y=(h>>1)-1;y<=(h>>1)+1;y++) {
    const left=y*w+(w>>1)-1;
    cells.fill(1,left,left+3);
  }
  return layout(cells,w,h);
}

export function generateCity({width:w,height:h,seed,blockSize=7}) {
  dimensions(w,h,9);
  check(integer(blockSize,4,32),'block size');
  const rng=createSeededRandom(seed), cells=new Uint8Array(w*h), blocks=[];
  function streets(length) {
    const roads=[1];
    while (length-2-roads.at(-1)>=8) {
      const limit=Math.min(blockSize,length-2-roads.at(-1)-4);
      roads.push(roads.at(-1)+4+rng.int(limit-3));
    }
    roads.push(length-2);
    return roads;
  }
  const vertical=streets(w),horizontal=streets(h);
  for (const x of vertical) for (let y=1;y<h-1;y++) cells[y*w+x]=1;
  for (const y of horizontal) cells.fill(1,y*w+1,y*w+w-1);
  const zones=['market','works','housing','housing','park'];
  for (let j=1;j<horizontal.length;j++) for (let i=1;i<vertical.length;i++) {
    const x=vertical[i-1]+1,y=horizontal[j-1]+1,width=vertical[i]-x,height=horizontal[j]-y;
    const zone=zones[rng.int(zones.length)];
    blocks.push({x,y,width,height,zone});
    if (zone==='park') {
      for (let row=y;row<y+height;row++) cells.fill(1,row*w+x,row*w+x+width);
    } else if (zone==='market') {
      const row=y+rng.int(height-2)+1;
      cells.fill(1,row*w+x,row*w+x+width);
    }
  }
  return {...layout(cells,w,h),blocks};
}

export function placeLoot(map,{seed,count,exclude=[],minDistance=1,allow=()=>true,from}) {
  const cells=grid(map), {width:w,height:h}=map;
  check(integer(count,0,Math.min(4096,cells.length)) && integer(minDistance,1,w+h) &&
    Array.isArray(exclude) && exclude.length<=cells.length && typeof allow==='function','loot rules');
  const rng=createSeededRandom(seed), distances=new Uint16Array(w*h).fill(w+h);
  for (const point of exclude) distances[index(point,w,h)]=0;
  // Two passes give exact Manhattan clearance even with many excluded cells.
  for (let i=0;i<distances.length;i++) {
    if (i%w) distances[i]=Math.min(distances[i],distances[i-1]+1);
    if (i>=w) distances[i]=Math.min(distances[i],distances[i-w]+1);
  }
  for (let i=distances.length-1;i>=0;i--) {
    if (i%w<w-1) distances[i]=Math.min(distances[i],distances[i+1]+1);
    if (i<distances.length-w) distances[i]=Math.min(distances[i],distances[i+w]+1);
  }
  const start=from===undefined ? cells.indexOf(1) : index(from,w,h);
  const candidates=flood(cells,w,start), result=[];
  while (result.length<count && candidates.length) {
    const i=rng.int(candidates.length), id=candidates[i];
    candidates[i]=candidates.at(-1);
    candidates.pop();
    if (distances[id]<minDistance) continue;
    const {x,y}=point(id,w),ok=allow(x,y);
    check(typeof ok==='boolean','loot predicate');
    if (!ok) continue;
    result.push({x,y});
    // Carve the forbidden diamond around each accepted point.
    for (let row=Math.max(0,y-minDistance+1);row<=Math.min(h-1,y+minDistance-1);row++) {
      const radius=minDistance-1-Math.abs(row-y);
      distances.fill(0,row*w+Math.max(0,x-radius),row*w+Math.min(w,x+radius+1));
    }
  }
  check(result.length===count,'loot capacity');
  return result;
}

// 2D Perlin gradient noise, sampled directly from world coordinates.
const fade=t=>t*t*t*(t*(t*6-15)+10);
const mix=(a,b,t)=>a+t*(b-a);
function gradients(seed) {
  const key=seedKey(seed);
  return (x,y,dx,dy)=>{
    const hash=Math.imul(x,0x2c1b3c6d)+Math.imul(y,0x297a2d39);
    const n=Math.floor(noise(hash,key)*8);
    if (n<4) return (n&1?-1:1)*(n<2?dx:dy);
    return ((n&1?-dx:dx)+(n&2?-dy:dy))*Math.SQRT1_2;
  };
}
function checkSample(x,y) {
  check(Number.isFinite(x) && Number.isFinite(y) && Math.max(Math.abs(x),Math.abs(y))<=2**28,'noise point');
}
export function createGradientNoise(seed) {
  const dot=gradients(seed);
  return (x,y)=>{
    checkSample(x,y);
    const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j;
    return mix(mix(dot(i,j,u,v),dot(i+1,j,u-1,v),fade(u)),
      mix(dot(i,j+1,u,v-1),dot(i+1,j+1,u-1,v-1),fade(u)),fade(v));
  };
}

// Skew the plane into a triangular lattice. Only the three corners of
// the containing triangle contribute. Their weights vanish at the edges.
export function createSimplexNoise(seed) {
  const dot=gradients(seed);
  const skew=(Math.sqrt(3)-1)/2,unskew=(3-Math.sqrt(3))/6;
  function corner(i,j,u,v) {
    const t=.5-u*u-v*v;
    return t>0 ? t*t*t*t*dot(i,j,u,v) : 0;
  }
  return (x,y)=>{
    checkSample(x,y);
    const s=(x+y)*skew,i=Math.floor(x+s),j=Math.floor(y+s);
    const t=(i+j)*unskew,u=x-i+t,v=y-j+t;
    const a=u>v?1:0,b=1-a;
    return 70*(corner(i,j,u,v)+corner(i+a,j+b,u-a+unskew,v-b+unskew)+
      corner(i+1,j+1,u-1+2*unskew,v-1+2*unskew));
  };
}

const biomes=['water','beach','meadow','forest','desert','mountain','snow'];
const bound=2**24;
const coordinate=n=>integer(n,-bound,bound-1);
const clamp=n=>Math.max(0,Math.min(255,n));
const keyOf=(x,y)=>x+','+y;

export function createTerrain({seed,size=16,scale=32}) {
  check(integer(size,4,64) && integer(scale,4,4096),'terrain dimensions');
  const field=createGradientNoise(seed),edits=new Map(),dirty=new Set();
  let active=new Map();
  function base(x,y) {
    const u=x/scale,v=y/scale;
    const land=field(u,v)+field(u*2,v*2)*.45+field(u*4,v*4)*.2;
    const height=clamp(Math.round(126+land*122));
    const wet=field(u*.6+52.4,v*.6-18.7);
    const biome=height<98?'water':height<110?'beach':height>188?'snow':
      height>160?'mountain':wet<-.17?'desert':wet>.12?'forest':'meadow';
    return Object.freeze({height,biome});
  }
  function sample(x,y) {
    check(coordinate(x) && coordinate(y),'world point');
    return edits.size ? edits.get(keyOf(x,y))?.cell ?? base(x,y) : base(x,y);
  }
  function set(x,y,value) {
    check(coordinate(x) && coordinate(y),'world point');
    const key=keyOf(x,y);
    if (value===null) {
      if (!edits.delete(key)) return;
    } else {
      const {height,biome}=value;
      check(integer(height,0,255) && biomes.includes(biome),'terrain cell');
      const previous=edits.get(key)?.cell;
      if (previous?.height===height && previous.biome===biome) return;
      const original=base(x,y);
      if (original.height===height && original.biome===biome) return set(x,y,null);
      check(edits.has(key) || edits.size<4096,'terrain edit count');
      edits.set(key,{x,y,cell:Object.freeze({height,biome})});
    }
    const id=keyOf(Math.floor(x/size),Math.floor(y/size));
    if (active.has(id)) dirty.add(id);
  }
  function validChunk(x,y) {
    check(Number.isSafeInteger(x) && Number.isSafeInteger(y) && coordinate(x*size) &&
      coordinate(y*size) && coordinate(x*size+size-1) && coordinate(y*size+size-1),'chunk point');
  }
  function chunk(x,y) {
    validChunk(x,y);
    const id=keyOf(x,y);
    if (active.has(id) && !dirty.has(id)) return active.get(id);
    const cells=[];
    for (let j=0;j<size;j++) for (let i=0;i<size;i++) cells.push(sample(x*size+i,y*size+j));
    return Object.freeze({id,x,y,size,cells:Object.freeze(cells)});
  }
  // Only stream() changes residency. A preview query cannot evict a player's terrain.
  function stream(x,y,radius=1) {
    check(integer(radius,0,8) && ((2*radius+1)*size)**2<=65536,'stream size');
    validChunk(x,y);
    validChunk(x-radius,y-radius);
    validChunk(x+radius,y+radius);
    const loaded=[],next=new Map();
    for (let j=y-radius;j<=y+radius;j++) for (let i=x-radius;i<=x+radius;i++) {
      const item=chunk(i,j);
      if (active.get(item.id)!==item) loaded.push(item);
      next.set(item.id,item);
    }
    const unloaded=Array.from(active.keys()).filter(id=>!next.has(id));
    active=next;
    dirty.clear();
    return {loaded,unloaded};
  }
  function snapshot() {
    const changes=Array.from(edits.values(),({x,y,cell})=>({x,y,cell:{...cell}}));
    changes.sort((a,b)=>a.y-b.y || a.x-b.x);
    return {version:1,seed,size,scale,edits:changes};
  }
  return Object.freeze({seed,size,scale,sample,chunk,stream,set,snapshot});
}

export function restoreTerrain(save) {
  check(save?.version===1 && integer(save.size,4,64) && integer(save.scale,4,4096) &&
    Array.isArray(save.edits) && save.edits.length<=4096,'terrain save');
  const terrain=createTerrain(save),seen=new Set();
  for (const {x,y,cell} of save.edits) {
    check(coordinate(x) && coordinate(y) && cell!=null,'terrain edit');
    const key=keyOf(x,y);
    check(!seen.has(key),'duplicate terrain edit');
    seen.add(key);
    terrain.set(x,y,cell);
  }
  return terrain;
}

// Wave function collapse over square tiles. Equal labels on opposing edges
// permit a pair. Each bit represents one of the remaining tiles at a cell.
export function collapseTiles({width:w,height:h,seed,tiles,fixed=[],maxDecisions=8192}) {
  dimensions(w,h,1,4096);
  const area=w*h, rng=createSeededRandom(seed);
  check(Array.isArray(tiles) && integer(tiles.length,1,16) &&
    Array.isArray(fixed) && fixed.length<=area && integer(maxDecisions,1,8192),'collapse limits');
  const byId=new Map();
  const rules=Array.from(tiles,({id,edges,weight=1},i)=>{
    check(label(id) && !byId.has(id) && integer(weight,1,65535) &&
      Array.isArray(edges) && edges.length===4 && Array.from(edges).every(label),'tile rule');
    byId.set(id,1<<i);
    return {id,edges,weight};
  });
  const masks=rules.map(({edges})=>edges.map((edge,d)=>
    rules.reduce((mask,other,i)=>other.edges[(d+2)%4]===edge?mask|(1<<i):mask,0)));
  const domain=new Uint16Array(area).fill((1<<rules.length)-1);
  const queued=new Uint8Array(area),queue=[],trail=[],stack=[];
  let decisions=0,updates=0;
  const failed=status=>({status,decisions,cells:[]});
  for (const entry of fixed) {
    const i=index(entry,w,h);
    check(!queued[i] && byId.has(entry.id),'fixed tile');
    domain[i]=byId.get(entry.id);
    queued[i]=1;
  }
  queued.fill(1);
  for (let i=0;i<area;i++) queue.push(i);
  function narrow(i,mask) {
    if (mask===domain[i]) return;
    trail.push(i,domain[i]);
    domain[i]=mask;
    if (!queued[i]) { queued[i]=1; queue.push(i); }
  }
  function propagate() {
    while (queue.length) {
      if (++updates>1048576) return 'budget';
      const i=queue.pop(), x=i%w;
      queued[i]=0;
      const neighbors=[i-w,x<w-1?i+1:-1,i+w,x?i-1:-1];
      for (let d=0;d<4;d++) {
        const j=neighbors[d];
        if (j<0 || j>=area) continue;
        let allowed=0;
        for (let bits=domain[i];bits;bits&=bits-1) allowed|=masks[31-Math.clz32(bits&-bits)][d];
        const remaining=allowed&domain[j];
        if (!remaining) return 'impossible';
        narrow(j,remaining);
      }
    }
    return 'stable';
  }
  function choose(mask) {
    let total=0;
    for (let i=0;i<rules.length;i++) if (mask&(1<<i)) total+=rules[i].weight;
    let roll=rng.int(total);
    for (let i=0;i<rules.length;i++) if (mask&(1<<i)) {
      roll-=rules[i].weight;
      if (roll<0) return 1<<i;
    }
  }
  for (;;) {
    const status=propagate();
    if (status==='budget') return failed(status);
    if (status==='stable') {
      // Minimum remaining choices, preferring earlier cells on ties.
      let best=-1,fewest=rules.length+1;
      for (let i=0;i<area;i++) {
        let choices=0;
        for (let bits=domain[i];bits;bits&=bits-1) choices++;
        if (choices>1 && choices<fewest) { best=i; fewest=choices; }
      }
      if (best<0) return {status:'solved',decisions,
        cells:Array.from(domain,mask=>rules[31-Math.clz32(mask)].id)};
      stack.push({i:best,options:domain[best],checkpoint:trail.length});
    } else {
      // Undo all consequences of the failed branch, including the choice.
      queue.length=0;
      queued.fill(0);
      while (stack.length && !stack.at(-1).options) stack.pop();
      if (!stack.length) return failed('impossible');
      while (trail.length>stack.at(-1).checkpoint) {
        const old=trail.pop();
        domain[trail.pop()]=old;
      }
    }
    if (decisions===maxDecisions) return failed('budget');
    decisions++;
    const frame=stack.at(-1), bit=choose(frame.options);
    frame.options^=bit;
    narrow(frame.i,bit);
  }
}

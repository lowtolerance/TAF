// Simulation coordinates only. The viewport, animation rate and presentation
// tier have no bearing on which occupants or signals an agent can detect.
const extent = 2 ** 30;
const byDistance = (a,b)=>a.distance-b.distance || a.id-b.id;
const validTick = n=>Number.isSafeInteger(n) && n>=0;

function checkPoint(p,grid=false) {
  if (!Number.isFinite(p?.x) || !Number.isFinite(p.y) ||
      Math.abs(p.x)>extent || Math.abs(p.y)>extent ||
      (grid && (!Number.isInteger(p.x) || !Number.isInteger(p.y))))
    throw TypeError(grid ? 'Expected a grid point' : 'Expected a spatial point');
}

// Incrementally update a sparse hash. A bucket owns its own position samples,
// so editing a live position component cannot silently change its membership.
export function createSpatialIndex({cellSize=8}={}) {
  if (!Number.isSafeInteger(cellSize) || cellSize<1 || cellSize>extent)
    throw RangeError('Invalid spatial cell size');
  const buckets = new Map(), positions = new Map();
  const cell = n=>Math.floor(n/cellSize);
  const key = (x,y)=>x+','+y;

  function remove(id) {
    const entry = positions.get(id);
    if (!entry) return false;
    const group = buckets.get(entry.key);
    group.delete(entry);
    if (!group.size) buckets.delete(entry.key);
    return positions.delete(id);
  }

  function set(id,point) {
    if (!Number.isSafeInteger(id) || id<=0) throw TypeError('Expected a positive entity ID');
    checkPoint(point);
    const {x,y} = point, k = key(cell(x),cell(y));
    const old = positions.get(id);
    if (old?.key===k) {
      old.x=x;
      old.y=y;
      return;
    }
    if (old) remove(id);
    const entry = {id,x,y,key:k};
    if (!buckets.has(k)) buckets.set(k,new Set());
    buckets.get(k).add(entry);
    positions.set(id,entry);
  }

  function nearby(center,radius) {
    checkPoint(center);
    if (!Number.isFinite(radius) || radius<0) throw RangeError('Invalid query radius');
    const {x,y} = center, result = [];
    const left=cell(x-radius), right=cell(x+radius), top=cell(y-radius), bottom=cell(y+radius);
    function consider(entry) {
      const dx=entry.x-x, dy=entry.y-y;
      const distance=dx*dx+dy*dy;
      if (Math.sqrt(distance)<=radius) result.push({id:entry.id,distance});
    }
    // A huge, mostly empty query should cost at most one pass over the index.
    if ((right-left+1)*(bottom-top+1)>positions.size) {
      for (const entry of positions.values()) consider(entry);
    } else {
      for (let j=top;j<=bottom;j++) for (let i=left;i<=right;i++) {
        const group = buckets.get(key(i,j));
        if (group) for (const entry of group) consider(entry);
      }
    }
    return result.sort(byDistance).map(entry=>entry.id);
  }

  return Object.freeze({
    get size() { return positions.size; },
    set,remove,nearby,
    clear() { positions.clear(); buckets.clear(); },
  });
}

function checkRay(from,to,range,opaque) {
  checkPoint(from,true);
  checkPoint(to,true);
  if (!Number.isFinite(range) || range<0 || range>65536) throw RangeError('Invalid sense range');
  if (opaque!==undefined && typeof opaque!=='function') throw TypeError('Expected an opacity query');
}

// Visit the interior of a center-to-center ray. Compare exact integer boundary
// crossing times. At a corner either side can block, with one cost for that
// crossing. This makes the traversal symmetric in every octant.
function clearRay(from,to,opaque,range=0,distance=0,cost=1) {
  if (!opaque || !cost) return true;
  let {x,y} = from;
  const dx=to.x-x, dy=to.y-y, sx=Math.sign(dx), sy=Math.sign(dy);
  const w=Math.abs(dx), h=Math.abs(dy);
  let nextX=h, nextY=w, walls=0;
  while (x!==to.x || y!==to.y) {
    if (nextX===nextY && (opaque(x+sx,y) || opaque(x,y+sy))) {
      if (distance+(++walls)*cost>range) return false;
    }
    const crossX=nextX<=nextY, crossY=nextY<=nextX;
    if (crossX) { x+=sx; nextX+=2*h; }
    if (crossY) { y+=sy; nextY+=2*w; }
    if (x===to.x && y===to.y) break;
    if (opaque(x,y)) {
      if (distance+(++walls)*cost>range) return false;
    }
  }
  return true;
}

export function canSee(from,to,{range,facing,fov=360,opaque}) {
  checkRay(from,to,range,opaque);
  if (!Number.isFinite(fov) || fov<0 || fov>360) throw RangeError('Invalid field of view');
  const dx=to.x-from.x, dy=to.y-from.y;
  const distance=Math.sqrt(dx*dx+dy*dy);
  if (facing!==undefined || fov<360) {
    checkPoint(facing);
    const length=Math.hypot(facing.x,facing.y);
    if (!length) throw RangeError('Expected a nonzero facing vector');
    if (distance && fov<360) {
      const dot=dx/distance*(facing.x/length)+dy/distance*(facing.y/length);
      if (dot+1e-14<Math.cos(fov*Math.PI/360)) return false;
    }
  }
  return distance<=range && clearRay(from,to,opaque);
}

export function canHear(from,to,{range,opaque,wallCost=3}) {
  checkRay(from,to,range,opaque);
  if (!Number.isFinite(wallCost) || wallCost<0) throw RangeError('Invalid wall cost');
  const distance=Math.sqrt((to.x-from.x)**2+(to.y-from.y)**2);
  return distance<=range && clearRay(from,to,opaque,range,distance,wallCost);
}

// Store independent observations so hearing can redirect a search without
// overwriting the last confirmed visual contact. Keep the result JSON-only.
export function updateAwareness(previous,{tick,seen,heard,ttl=30}) {
  if (!validTick(tick) || !validTick(ttl)) throw RangeError('Invalid perception tick or TTL');
  function recall(last,now) {
    if (last!=null) {
      checkPoint(last,true);
      if (!validTick(last.tick) || last.tick>tick) throw RangeError('Invalid observation tick');
    }
    if (now!=null) {
      checkPoint(now,true);
      return {x:now.x,y:now.y,tick};
    }
    return last && tick-last.tick<=ttl ? {x:last.x,y:last.y,tick:last.tick} : null;
  }
  const lastSeen=recall(previous?.lastSeen,seen), lastHeard=recall(previous?.lastHeard,heard);
  const visual=lastSeen && (!lastHeard || lastSeen.tick>=lastHeard.tick);
  const best=visual ? lastSeen : lastHeard;
  return {lastSeen,lastHeard,target:best ? {...best} : null,sense:visual ? 'sight' : lastHeard ? 'sound' : null};
}

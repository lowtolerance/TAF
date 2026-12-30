import {createSpatialIndex} from './perception.js';

// Resolve a complete batch of cardinal proposals against the same starting grid.
// An occupied cell can be entered only if its prior occupant actually leaves.
function idSet(rows) {
  if (!Array.isArray(rows)) throw TypeError('Expected an array of agents');
  const ids = new Set();
  for (const {id} of rows) {
    if (!Number.isSafeInteger(id) || id<1 || ids.has(id)) throw RangeError('Invalid or duplicate agent ID');
    ids.add(id);
  }
}

function cell({x,y}) {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw RangeError('Invalid grid cell');
  return x+','+y;
}

export function resolveGridMoves(proposals) {
  idSet(proposals);
  const starts = new Map(), wants = new Map(), stopped = new Set(), queue = [];
  function stop(row) {
    if (!stopped.has(row)) {
      stopped.add(row);
      queue.push(row);
    }
  }
  for (const row of proposals) {
    const {from,to=from,priority=0} = row;
    const start = cell(from), end = cell(to);
    if (starts.has(start) || Math.abs(from.x-to.x)+Math.abs(from.y-to.y)>1 ||
        !Number.isFinite(priority)) throw RangeError('Invalid or overlapping grid proposal');
    starts.set(start,row);
    if (start===end) { stop(row); continue; }
    const other = wants.get(end);
    if (other && ((other.priority??0)>priority ||
        ((other.priority??0)===priority && other.id<row.id))) stop(row);
    else {
      if (other) stop(other);
      wants.set(end,row);
    }
  }
  // Opposite moves would collide in the middle of an edge. Longer rotations
  // stay valid unless a member lost the contest for its destination.
  for (const [end,row] of wants) {
    const other = starts.get(end);
    if (other && wants.get(cell(row.from))===other) stop(row);
  }
  for (let i=0;i<queue.length;i++) {
    const blocked = wants.get(cell(queue[i].from));
    if (blocked) stop(blocked);
  }
  return proposals.map(row=>{
    const moved = !stopped.has(row), {x,y} = moved ? row.to : row.from;
    return {id:row.id,x,y,moved};
  });
}

function vector(p) {
  if (!p || ![p.x,p.y].every(n=>Number.isFinite(n) && Math.abs(n)<=2**30))
    throw RangeError('Invalid steering vector');
  return p;
}

function limit(x,y,max) {
  const length = Math.hypot(x,y);
  if (length<=max) return {x,y};
  return {x:x/length*max,y:y/length*max};
}

// Frame-independent callers run this once per fixed tick. All neighbors are
// sampled before any agent moves. No random draws or implicit world mutation.
export function steerCrowd(agents,{speed=1,acceleration=.25,radius=6,spacing=1,
  alignment=.25,cohesion=.1,separation=1,arrival=2,lookAhead=0}={}) {
  idSet(agents);
  if (![speed,acceleration,radius,spacing,alignment,cohesion,separation,arrival,lookAhead]
    .every(n=>Number.isFinite(n) && n>=0 && n<=65536) || spacing>radius)
    throw RangeError('Invalid steering settings');
  const index = createSpatialIndex({cellSize:Math.max(1,Math.ceil(radius))});
  const byId = new Map();
  for (const agent of agents) {
    const {id,position,velocity,target,targetVelocity,flee} = agent;
    index.set(id,position);
    vector(velocity);
    if (target!==undefined) vector(target);
    if (targetVelocity!==undefined) vector(targetVelocity);
    if (flee!==undefined && typeof flee!=='boolean') throw TypeError('Expected boolean flee');
    byId.set(id,agent);
  }
  return agents.map(({id,position:p,velocity:v,target,targetVelocity,flee})=>{
    let dx=v.x, dy=v.y;
    if (target) {
      const x=target.x+(targetVelocity?.x??0)*lookAhead-p.x;
      const y=target.y+(targetVelocity?.y??0)*lookAhead-p.y;
      const dist=Math.hypot(x,y);
      const strength = flee ? -speed : speed*(arrival ? Math.min(1,dist/arrival) : 1);
      dx=dist ? x/dist*strength : 0;
      dy=dist ? y/dist*strength : 0;
    }
    let count=0, ax=0, ay=0, cx=0, cy=0, sx=0, sy=0;
    for (const neighbor of index.nearby(p,radius)) {
      if (neighbor===id) continue;
      const other=byId.get(neighbor);
      const x=other.position.x-p.x, y=other.position.y-p.y;
      const distance=Math.hypot(x,y);
      ax+=other.velocity.x-v.x;
      ay+=other.velocity.y-v.y;
      cx+=x;
      cy+=y;
      count++;
      if (distance<spacing) {
        // Coincident agents need an antisymmetric tie-break.
        const repel=(1-distance/spacing)*speed;
        sx-=distance ? x/distance*repel : (id<neighbor ? repel : -repel);
        sy-=distance ? y/distance*repel : 0;
      }
    }
    if (count) {
      dx+=(ax*alignment+cx*cohesion)/count+sx*separation;
      dy+=(ay*alignment+cy*cohesion)/count+sy*separation;
    }
    const desired=limit(dx,dy,speed);
    const change=limit(desired.x-v.x,desired.y-v.y,acceleration);
    const velocity=limit(v.x+change.x,v.y+change.y,speed);
    return {id,velocity,position:vector({x:p.x+velocity.x,y:p.y+velocity.y})};
  });
}

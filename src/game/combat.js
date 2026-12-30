// Only inspect the simulation fields. Large actor records can also carry
// sprites or AI state, neither of which should enter collision queries.
const natural=n=>Number.isSafeInteger(n) && n>=0;
function field(obj,key) {
  if (!obj || typeof obj!=='object') throw TypeError('Expected a combat record');
  const desc=Object.getOwnPropertyDescriptor(obj,key);
  if (desc && !Object.hasOwn(desc,'value')) throw TypeError('Expected combat data');
  return desc?.value;
}

export function applyDamage(target,amount,pierce=0) {
  const health=field(target,'hp'),protection=field(target,'armor');
  const armor=protection===undefined?0:protection;
  if (![health,armor,amount,pierce].every(natural)) throw RangeError('Invalid combat amount');
  const blocked=Math.min(amount,Math.max(0,armor-pierce));
  const dealt=Math.min(health,amount-blocked);
  const hp=Math.max(0,health-dealt);
  return Object.freeze({hp,blocked:blocked||0,dealt:dealt||0,defeated:hp===0});
}

function box(value) {
  const x=field(value,'x'),y=field(value,'y'),w=field(value,'w'),h=field(value,'h');
  if (![x,y,w,h].every(Number.isFinite) || !Number.isFinite(x+w) || !Number.isFinite(y+h) ||
    x+w<=x || y+h<=y) throw RangeError('Invalid hitbox');
  return {x,y,w,h};
}

export function hitboxesOverlap(a,b) {
  const p=box(a),q=box(b);
  return p.x<q.x+q.w && q.x<p.x+p.w && p.y<q.y+q.h && q.y<p.y+p.h;
}

// The open interval in which two projections overlap. A stationary shot
// along a wall never enters that wall. A departing edge has exit time zero.
function interval(lo,hi,min,max,v) {
  if (v===0) return lo<max && min<hi ? [-Infinity,Infinity] : null;
  return v>0 ? [(min-hi)/v,(max-lo)/v] : [(max-lo)/v,(min-hi)/v];
}
function earlier(id,other) {
  return typeof id===typeof other ? id<other : typeof id==='number';
}

export function stepProjectile(projectile,targets) {
  const p=box(projectile),vx=field(projectile,'vx'),vy=field(projectile,'vy'),ttl=field(projectile,'ttl');
  if (!Number.isFinite(vx) || !Number.isFinite(vy) || !natural(ttl) || !ttl)
    throw RangeError('Invalid projectile');
  if (!Array.isArray(targets) || targets.length>65536) throw TypeError('Expected a list of hitboxes');
  const seen=new Set();
  let hit=null,time=1;
  for (let i=0;i<targets.length;i++) {
    const t=field(targets,i),id=field(t,'id'),q=box(t);
    if (!(typeof id==='string' && id.length>0 && id.length<=128 || natural(id) && id>0) ||
        seen.has(id)) throw TypeError('Expected unique projectile target IDs');
    seen.add(id);
    const x=interval(p.x,p.x+p.w,q.x,q.x+q.w,vx);
    if (!x) continue;
    const y=interval(p.y,p.y+p.h,q.y,q.y+q.h,vy);
    if (!y) continue;
    const enter=Math.max(0,x[0],y[0]),exit=Math.min(x[1],y[1]);
    // Include an incoming contact at the very end of this tick, but not an
    // instantaneous corner graze. Ties are independent of caller iteration.
    if (enter>=exit || enter>time || (enter===time && hit!==null && !earlier(id,hit))) continue;
    hit=id;
    time=enter;
  }
  const {x,y}=box({...p,x:p.x+vx*time,y:p.y+vy*time});
  const next=hit!==null || ttl===1 ? null : Object.freeze({x,y,w:p.w,h:p.h,vx,vy,ttl:ttl-1});
  return Object.freeze({projectile:next,hit,x,y,time});
}

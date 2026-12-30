// Positions are the top-left corner of a half-open box. All time is measured
// in simulation ticks, irrespective of the host's presentation frame rate.
const defaults = {
  speed:2.5, acceleration:.5, friction:.5, gravity:.4, fallSpeed:8,
  jumpSpeed:6.5, jumpCut:3, coyoteTicks:5, bufferTicks:6,
  dashSpeed:7, dashTicks:8, dashCooldown:12,
  wallSpeed:1.5, kickSpeed:3.5, kickTicks:6, corner:3,
};
const timers = {coyote:'coyoteTicks',buffer:'bufferTicks',dashTicks:'dashTicks',
  dashCooldown:'dashCooldown',kickTicks:'kickTicks'};
const none = Object.freeze([]);
const toward = (n, target, rate) => n + Math.max(-rate,Math.min(rate,target-n));
const abilityNames = ['dash','wallKick','doubleJump'];

function check(condition, name) {
  if (!condition) throw RangeError('Invalid platformer '+name);
}
function bool(value, name) {
  if (typeof value !== 'boolean') throw TypeError('Expected boolean '+name);
  return value;
}
function powers(options, base) {
  check(options && typeof options==='object' && !Array.isArray(options),'abilities');
  for (const key of Object.keys(options)) check(abilityNames.includes(key),key);
  const result = {};
  for (const key of abilityNames)
    result[key] = bool(Object.hasOwn(options,key) ? options[key] : base?.[key],key);
  return Object.freeze(result);
}
function tuning(options, size) {
  check(options && typeof options==='object' && !Array.isArray(options),'tuning');
  const t = {...defaults};
  for (const key of Object.keys(options)) {
    check(Object.hasOwn(t,key),key);
    t[key] = options[key];
  }
  for (const [key,value] of Object.entries(t)) {
    if (Object.values(timers).includes(key)) {
      check(Number.isSafeInteger(value) && value >= (key==='dashTicks' ? 1 : 0),key);
    } else {
      check(Number.isFinite(value) && value >= 0 && value <= 256*size,key);
      if (key !== 'corner' && key !== 'jumpCut') check(value > 0,key);
    }
  }
  return Object.freeze(t);
}

export function createPlatformer({tile,tileSize:size=16,x=0,y=0,width=10,height=14,
  tuning:options={},abilities={}}) {
  if (typeof tile !== 'function') throw TypeError('Expected a tile lookup');
  check(Number.isInteger(size) && size>=1 && size<=65536,'tileSize');
  for (const [key,value] of Object.entries({width,height}))
    check(Number.isInteger(value) && value>=1 && value<=64*size,key);
  const t = tuning(options,size), initial = powers(abilities,{dash:false,wallKick:false,doubleJump:false});
  const floor = n => Math.floor(n/size), ceil = n => Math.ceil(n/size);
  const solid = value => value===1 || value==='#';
  let state, events;

  // Each sweep tests all crossed grid lines in travel order. Fast dashes cannot
  // skip thin walls. Only descending feet can collide with a one-way surface.
  function column(col, top) {
    const end = ceil(top+height);
    for (let row=floor(top); row<end; row++) if (solid(tile(col,row))) return true;
    return false;
  }
  function row(left, line, platforms) {
    const end = ceil(left+width);
    let surface = 0;
    for (let col=floor(left); col<end; col++) {
      const value = tile(col,line);
      if (solid(value)) return 1;
      if (platforms && (value===2 || value==='=')) surface = 2;
    }
    return surface;
  }
  function checkPosition(left, top) {
    for (const n of [left,top]) check(Number.isFinite(n) && Math.abs(n)<=2**40,'position');
    for (let col=floor(left); col<ceil(left+width); col++)
      check(!column(col,top),'position inside solid terrain');
  }
  function sweepX(left, top, dx) {
    const side = Math.sign(dx);
    if (!side) return left;
    const edge = left + (side>0 ? width : 0);
    const first = side>0 ? ceil(edge) : floor(edge);
    for (let i=first; side*(i*size-edge-dx)<=0; i+=side)
      if (column(side>0 ? i : i-1, top)) return i*size - (side>0 ? width : 0);
    return left+dx;
  }
  function contacts(s) {
    const feet = s.y+height, right = s.x+width;
    const ground = s.vy>=0 && feet%size===0 ? row(s.x,feet/size,true) : 0;
    s.grounded = !!ground;
    s.oneWay = ground===2;
    const leftWall = s.x%size===0 && column(s.x/size-1,s.y);
    const rightWall = right%size===0 && column(right/size,s.y);
    s.wall = leftWall && rightWall ? s.facing : leftWall ? -1 : rightWall ? 1 : 0;
  }
  function correctCorner(s, line) {
    if (!t.corner) return false;
    // Move only as far as the nearest clear tile edge. Check the path to it
    // as well as the headroom, so a nudge cannot push through a side wall.
    const offsets = [floor(s.x+width)*size-width-s.x,ceil(s.x)*size-s.x];
    if (Math.abs(offsets[1])<Math.abs(offsets[0])) offsets.reverse();
    for (const dx of offsets) {
      if (!dx || Math.abs(dx)>t.corner || row(s.x+dx,line,false)) continue;
      if (sweepX(s.x,(line+1)*size,dx)===s.x+dx) { s.x+=dx; return true; }
    }
    return false;
  }
  function sweepY(s, drop, out) {
    const side = Math.sign(s.vy);
    if (!side) return;
    const edge = s.y + (side>0 ? height : 0);
    const first = side>0 ? ceil(edge) : floor(edge);
    for (let i=first; side*(i*size-edge-s.vy)<=0; i+=side) {
      const line = side>0 ? i : i-1;
      if (!row(s.x,line,side>0 && !(drop && i===first))) continue;
      if (side<0 && correctCorner(s,line)) continue;
      if (side<0) out.push('ceiling');
      s.y = i*size - (side>0 ? height : 0);
      s.vy = 0;
      return;
    }
    s.y += s.vy;
  }

  function reset() {
    checkPosition(x,y);
    const s = {x,y,vx:0,vy:0,tick:0,facing:1,coyote:0,buffer:0,kickTicks:0,dashTicks:0,
      dashCooldown:0,dashUsed:false,doubleUsed:false,jumpHeld:false,dashHeld:false,abilities:initial};
    contacts(s);
    events = none;
    return state = Object.freeze(s);
  }

  function step({left=false,right=false,jump=false,dash=false,down=false}={}) {
    const direction = Number(bool(right,'right')) - Number(bool(left,'left'));
    const s = {...state}, out = [];
    const pressed = bool(jump,'jump') && !s.jumpHeld;
    const boost = bool(dash,'dash') && !s.dashHeld;
    const drop = bool(down,'down') && pressed && s.oneWay;
    s.jumpHeld = jump;
    s.dashHeld = dash;
    s.tick++;
    check(Number.isSafeInteger(s.tick),'tick');
    if (pressed) s.buffer = t.bufferTicks+1;
    if (!s.dashTicks && !s.kickTicks && direction) s.facing = direction;

    let launched = false;
    if (drop) {
      s.buffer = s.dashTicks = s.coyote = 0;
      out.push('drop');
    } else if (!s.dashTicks && s.buffer) {
      if (s.grounded || s.coyote) {
        out.push('jump');
      } else if (s.wall && s.abilities.wallKick) {
        s.facing = -s.wall;
        s.vx = s.facing*t.kickSpeed;
        s.kickTicks = t.kickTicks;
        out.push('wallKick');
      } else if (s.abilities.doubleJump && !s.doubleUsed) {
        s.doubleUsed = true;
        out.push('doubleJump');
      }
      if (out.length) {
        launched = true;
        s.vy = -t.jumpSpeed;
        s.coyote = s.buffer = 0;
      }
    }
    if (boost && !drop && !launched && s.abilities.dash && !s.dashUsed && !s.dashCooldown && !s.dashTicks) {
      s.dashTicks = t.dashTicks;
      s.kickTicks = 0;
      out.push('dash');
    }

    const dashing = s.dashTicks>0;
    if (dashing) {
      s.vx = s.facing*t.dashSpeed;
      s.vy = 0;
    } else {
      if (s.dashCooldown) s.dashCooldown--;
      if (s.kickTicks) s.kickTicks--;
      else s.vx = toward(s.vx,direction*t.speed,direction ? t.acceleration : t.friction);
      if (!jump) s.vy = Math.max(-t.jumpCut,s.vy);
      s.vy = Math.min(t.fallSpeed,s.vy+t.gravity);
      if (s.abilities.wallKick && direction && s.wall===direction) s.vy = Math.min(s.vy,t.wallSpeed);
    }
    const target = s.x+s.vx;
    s.x = sweepX(s.x,s.y,s.vx);
    if (s.x!==target) s.vx = 0;
    sweepY(s,drop,out);
    contacts(s);
    if (s.wall && s.wall===Math.sign(s.vx)) s.vx = 0;
    if (dashing) {
      s.dashTicks = s.vx ? s.dashTicks-1 : 0;
      if (!s.dashTicks) {
        s.dashCooldown = t.dashCooldown;
        s.vx = Math.sign(s.vx)*t.speed;
      }
    }
    if (s.buffer) s.buffer--;
    if (s.grounded) {
      if (!state.grounded) out.push('land');
      s.coyote = 0;
      s.doubleUsed = s.dashUsed = false;
    } else {
      if (dashing) s.dashUsed = true;
      if (state.grounded && !launched && !drop) s.coyote = t.coyoteTicks;
      else if (s.coyote) s.coyote--;
    }
    check(Math.abs(s.x)<=2**40 && Math.abs(s.y)<=2**40,'position');
    events = out.length ? Object.freeze(out) : none;
    return state = Object.freeze(s);
  }

  // Restore only known fields. Derive contacts from the map again and reject
  // mismatches before swapping the live state.
  function restore(snapshot) {
    const {x,y,vx,vy,tick,facing,abilities} = snapshot;
    checkPosition(x,y);
    check(Number.isSafeInteger(tick) && tick>=0,'tick');
    check(facing===-1 || facing===1,'facing');
    check(Number.isFinite(vx) && Math.abs(vx)<=Math.max(t.speed,t.dashSpeed,t.kickSpeed),'vx');
    check(Number.isFinite(vy) && vy>=-t.jumpSpeed && vy<=t.fallSpeed,'vy');
    const s = {x,y,vx,vy,tick,facing,abilities:powers(abilities)};
    for (const [key,limit] of Object.entries(timers)) {
      check(Number.isInteger(snapshot[key]) && snapshot[key]>=0 && snapshot[key]<=t[limit],key);
      s[key] = snapshot[key];
    }
    for (const key of ['dashUsed','doubleUsed','jumpHeld','dashHeld']) s[key] = bool(snapshot[key],key);
    check((!s.dashTicks || s.abilities.dash) && (!s.kickTicks || s.abilities.wallKick),'abilities');
    contacts(s);
    for (const key of ['grounded','oneWay','wall']) check(s[key]===snapshot[key],key);
    events = none;
    return state = Object.freeze(s);
  }
  function setAbilities(changes) {
    const abilities = powers(changes,state.abilities);
    const s = {...state,abilities};
    if (!abilities.dash && s.dashTicks) { s.dashTicks = 0; s.vx = s.facing*t.speed; }
    if (!abilities.wallKick) s.kickTicks = 0;
    return state = Object.freeze(s);
  }
  reset();
  return Object.freeze({width,height,tileSize:size,tuning:t,step,reset,restore,setAbilities,
    get state() { return state; }, get events() { return events; }, snapshot:() => state});
}

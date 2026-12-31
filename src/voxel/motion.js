import { BLOCK } from './world.js';

// Metres are one block. The player position is the centre of the feet.
export const EYE = 1.6;
const RADIUS = 0.29, HEIGHT = 1.8, EPS = 1e-8;
const WALK = 4.2, GRAVITY = 24, JUMP = 8.25;
const REACH = 5, PITCH_LIMIT = Math.PI / 2 - 0.01;
const materials = new Set(Object.values(BLOCK));
materials.delete(BLOCK.AIR);
materials.delete(BLOCK.BEDROCK);

function collides(world, x, y, z) {
  // Half-open body. Sliding along a wall or standing on a floor is legal.
  const right = Math.floor(x + RADIUS - EPS);
  const top = Math.floor(y + HEIGHT - EPS);
  const back = Math.floor(z + RADIUS - EPS);
  for (let i = Math.floor(x - RADIUS + EPS); i <= right; i++) {
    for (let j = Math.floor(y + EPS); j <= top; j++) {
      for (let k = Math.floor(z - RADIUS + EPS); k <= back; k++) {
        if (world.get(i, j, k)) return true;
      }
    }
  }
  return false;
}

// A returning player's old position may have been built over while away.
export function canOccupy(world, {x,y,z}) {
  return Number.isFinite(x+y+z) && Math.abs(x)<2**25 && Math.abs(z)<2**25 && y>=1 && y<=50 && !collides(world,x,y,z);
}

export function createPlayer(world) {
  const { x, y, z } = world.spawn;
  return { x, y, z, yaw: 0, pitch: -0.20, vy: 0,
    grounded: collides(world, x, y - 2 * EPS, z) };
}

export function direction({ yaw, pitch }) {
  const flat = Math.cos(pitch);
  return { x: Math.sin(yaw) * flat, y: Math.sin(pitch), z: Math.cos(yaw) * flat };
}

// Each axis moves by less than one cell per substep. Snap the leading face
// flush to the obstacle and allow the other axes to keep moving.
function move(world, p, axis, delta) {
  if (delta === 0) return false;
  p[axis] += delta;
  if (!collides(world, p.x, p.y, p.z)) return false;
  if (delta > 0) {
    const extent = axis === 'y' ? HEIGHT : RADIUS;
    p[axis] = Math.floor(p[axis] + extent) - extent;
  } else {
    const extent = axis === 'y' ? 0 : RADIUS;
    p[axis] = Math.floor(p[axis] - extent) + 1 + extent;
  }
  return true;
}

function axis(n) {
  return Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
}

export function step(world, p, input, dtSeconds) {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return p;
  // Limit catch-up after a stalled terminal and keep jump height consistent
  // across different display rates.
  const dt = Math.min(dtSeconds, 0.25);
  const count = Math.ceil(dt * 120), h = dt / count;
  const forward = axis(input.forward), strafe = axis(input.strafe);
  const turn = axis(input.turn) * 2.4 * h, look = axis(input.look) * 1.8 * h;
  const distance = WALK * h / Math.max(1, Math.hypot(forward, strafe));
  if (input.jump && p.grounded && collides(world, p.x, p.y - 2 * EPS, p.z)) p.vy = JUMP;
  for (let i = 0; i < count; i++) {
    p.yaw = (p.yaw + turn) % (2 * Math.PI);
    p.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, p.pitch + look));
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
    move(world, p, 'x', (sin * forward + cos * strafe) * distance);
    move(world, p, 'z', (cos * forward - sin * strafe) * distance);
    p.vy = Math.max(-32, p.vy - GRAVITY * h);
    const blocked = move(world, p, 'y', p.vy * h);
    p.grounded = blocked && p.vy < 0;
    if (blocked) p.vy = 0;
  }
  return p;
}

// Grid DDA. distance is t in origin + t * direction, so a pinhole renderer
// can use unnormalised rays and obtain camera depth without a fisheye warp.
export function raycast(world, x, y, z, dx, dy, dz, reach) {
  if (!Number.isFinite(x + y + z + dx + dy + dz + reach) || reach < 0 ||
      (dx === 0 && dy === 0 && dz === 0)) return null;
  let ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1, sz = dz < 0 ? -1 : 1;
  const ax = Math.abs(1 / dx), ay = Math.abs(1 / dy), az = Math.abs(1 / dz);
  let tx = (dx < 0 ? x - ix : ix + 1 - x) * ax;
  let ty = (dy < 0 ? y - iy : iy + 1 - y) * ay;
  let tz = (dz < 0 ? z - iz : iz + 1 - z) * az;
  let distance = 0, nx = 0, ny = 0, nz = 0;
  // Bound the work even for caller-provided extreme ray lengths.
  for (let visited = 0; visited < 8192; visited++) {
    const id = world.get(ix, iy, iz);
    if (id) return { x: ix, y: iy, z: iz, id, nx, ny, nz, distance };
    distance = Math.min(tx, ty, tz);
    if (!(distance <= reach)) break;
    // At an edge/corner, skip cells that are merely touched. Pick a stable
    // single normal for editing, in X, Y, Z priority order.
    nx = tx === distance ? -sx : 0;
    ny = !nx && ty === distance ? -sy : 0;
    nz = !nx && !ny ? -sz : 0;
    if (tx === distance) { ix += sx; tx += ax; }
    if (ty === distance) { iy += sy; ty += ay; }
    if (tz === distance) { iz += sz; tz += az; }
  }
  return null;
}

export function target(world, p) {
  const d = direction(p);
  return raycast(world, p.x, p.y + EYE, p.z, d.x, d.y, d.z, REACH);
}

export function mine(world, p) {
  const hit = target(world, p);
  if (!hit || !materials.has(hit.id)) return null;
  return world.set(hit.x, hit.y, hit.z, BLOCK.AIR) ? hit : null;
}

function overlaps(p,x,y,z) {
  return x < p.x + RADIUS - EPS && x + 1 > p.x - RADIUS + EPS &&
    y < p.y + HEIGHT - EPS && y + 1 > p.y + EPS &&
    z < p.z + RADIUS - EPS && z + 1 > p.z - RADIUS + EPS;
}

export function place(world, p, id, occupants = []) {
  if (!materials.has(id)) return null;
  const hit = target(world, p);
  if (!hit) return null;
  const x = hit.x + hit.nx, y = hit.y + hit.ny, z = hit.z + hit.nz;
  if (world.get(x, y, z)) return null;
  if (overlaps(p,x,y,z)) return null;
  for (const other of occupants) if (overlaps(other,x,y,z)) return null;
  return world.set(x, y, z, id) ? hit : null;
}

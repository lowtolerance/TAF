import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK, canOccupy, createPlayer, createWorld, direction, EYE, mine, place, raycast, step, target,
} from '@lowtolerance/taf/voxel';

function arena() {
  const cells = new Map();
  return {
    spawn: { x: 0.5, y: 1, z: 0.5 },
    get(x, y, z) {
      return y <= 0 ? BLOCK.BEDROCK : cells.get([x, y, z].join()) ?? BLOCK.AIR;
    },
    set(x, y, z, id) {
      cells.set([x, y, z].join(), id);
      return true;
    },
  };
}

function near(a, b) {
  assert.ok(Math.abs(a - b) < 1e-8, `Expected ${a} to be close to ${b}`);
}

test('diagonal motion has walking speed, turning changes heading and pitch is bounded', () => {
  const world = arena(), p = createPlayer(world);
  assert.ok(p.grounded);
  step(world, p, { forward: 1, strafe: 1 }, 0.25);
  near(Math.hypot(p.x - 0.5, p.z - 0.5), 1.05);
  near(p.x, p.z);
  for (let i = 0; i < 5; i++) step(world, p, { look: 1, turn: 1 }, 0.2);
  assert.ok(p.pitch > 1.5 && p.pitch < Math.PI / 2);
  const d = direction(p);
  near(Math.hypot(d.x, d.y, d.z), 1);
  assert.ok(d.x > 0 && d.z < 0 && d.y > 0);
  const before = { ...p };
  step(world, p, { forward: 1 }, NaN);
  step(world, p, { strafe: 1 }, -1);
  assert.deepEqual(p, before);
  step(world, p, { forward: 4 }, 30);
  near(Math.hypot(p.x - before.x, p.z - before.z), 1.05);
});

test('wall collision slides at head height in either direction across signed coordinates', () => {
  for (const side of [-1, 1]) {
    const world = arena(), p = createPlayer(world);
    for (let z = 0; z < 4; z++) world.set(side, 2, z, BLOCK.STONE);
    step(world, p, { strafe: side, forward: 1 }, 0.25);
    near(p.x, 0.5 + side * 0.21);
    assert.ok(p.z > 1);
    assert.equal(p.y, 1);
  }
});

test('jump clears a single step and gravity lands without a second midair jump', () => {
  const world = arena(), p = createPlayer(world);
  world.set(0, 1, 1, BLOCK.STONE);
  step(world, p, { forward: 1 }, 0.25);
  near(p.z, 0.71);
  step(world, p, { jump: true, forward: 1 }, 0.25);
  assert.ok(p.y > 2 && p.y < 2.5 && p.z > 1 && !p.grounded);
  step(world, p, { jump: true }, 0.2);
  assert.ok(p.vy < 0);
  step(world, p, {}, 0.2);
  near(p.y, 2);
  assert.ok(p.grounded);
  world.set(0, 1, 1, BLOCK.AIR);
  step(world, p, { jump: true }, 0.1);
  assert.ok(p.y < 2 && !p.grounded);
  step(world, p, {}, 0.25);
  near(p.y, 1);
  assert.ok(p.grounded);
});

test('jump stops at a ceiling and high falls cannot tunnel through the floor', () => {
  const world = arena(), p = createPlayer(world);
  world.set(0, 3, 0, BLOCK.WOOD);
  step(world, p, { jump: true }, 1 / 30);
  near(p.y, 1.2);
  assert.equal(p.vy, 0);
  p.y = 8;
  p.vy = -32;
  step(world, p, {}, 0.25);
  near(p.y, 4);
  assert.ok(p.grounded);
});

test('DDA returns nearest face and ray parameter, including a negative grid boundary', () => {
  const world = arena();
  world.set(-1, 2, 0, BLOCK.EARTH);
  world.set(-2, 2, 0, BLOCK.WOOD);
  const cast = (x, reach) => raycast(world, x, 2, 0, -2, 0, -0, reach);
  assert.equal(cast(3, 1.499), null);
  assert.deepEqual(cast(3, 1.5), {
    x: -1, y: 2, z: 0, id: BLOCK.EARTH, nx: 1, ny: 0, nz: 0, distance: 1.5,
  });
  near(cast(0, 1).distance, 0);
  assert.equal(cast(3, Infinity), null);
  assert.equal(raycast(world, 0, 1, 0, 0, 0, 0, 5), null);
});

test('a diagonal ray skips cells touched only at an edge and selects a single face', () => {
  const world = arena();
  world.set(1, 1, 0, BLOCK.WOOD);
  world.set(1, 1, 1, BLOCK.CRYSTAL);
  const hit = raycast(world, 0.5, 1.5, 0.5, 1, 0, 1, 4);
  assert.equal(hit.id, BLOCK.CRYSTAL);
  assert.deepEqual([hit.nx, hit.ny, hit.nz], [-1, 0, 0]);
  near(hit.distance, 0.5);
});

test('the starting view can mine the first crystal and replace it against the next face', () => {
  const world = createWorld(), p = createPlayer(world);
  const hit = target(world, p);
  const d = direction(p);
  assert.deepEqual(hit, raycast(world, p.x, p.y + EYE, p.z, d.x, d.y, d.z, 5));
  assert.equal(hit.id, BLOCK.CRYSTAL);
  assert.deepEqual(mine(world, p), hit);
  assert.equal(world.get(hit.x, hit.y, hit.z), BLOCK.AIR);
  assert.ok(place(world, p, BLOCK.WOOD));
  assert.equal(world.get(hit.x, hit.y, hit.z), BLOCK.WOOD);
  assert.equal(target(world, p).id, BLOCK.WOOD);
});

test('editing enforces reach, supported faces, valid materials and player clearance', () => {
  const world = arena(), p = createPlayer(world);
  p.pitch = 0;
  world.set(0, 2, 6, BLOCK.STONE);
  assert.equal(mine(world, p), null);
  assert.equal(place(world, p, BLOCK.WOOD), null);
  world.set(0, 2, 3, BLOCK.STONE);
  for (const id of [BLOCK.AIR, BLOCK.BEDROCK, 99, '2', null]) {
    assert.equal(place(world, p, id), null);
  }
  assert.ok(place(world, p, BLOCK.LEAF));
  assert.equal(world.get(0, 2, 2), BLOCK.LEAF);
  p.z = 0.8; // Centre is still in cell 0, but the body extends into cell 1.
  assert.equal(place(world, p, BLOCK.WOOD), null);
  assert.equal(world.get(0, 2, 1), BLOCK.AIR);
  p.pitch = -Math.PI / 2;
  assert.equal(target(world, p).ny, 1);
  assert.equal(mine(world, p), null);
  assert.equal(place(world, p, BLOCK.WOOD), null);
  assert.equal(world.get(0, 0, 0), BLOCK.BEDROCK);
});

test('placement respects other bodies and occupied reconnect positions',()=>{
  const w=createWorld(), p=createPlayer(w), other={x:1.2,y:12,z:4.5};
  assert.equal(canOccupy(w,other),false);
  mine(w,p);
  assert.equal(canOccupy(w,other),true);
  assert.equal(place(w,p,BLOCK.WOOD,[other]),null);
  other.x=1.3;
  assert.ok(place(w,p,BLOCK.WOOD,[other]));
  assert.equal(canOccupy(w,other),true);
  assert.equal(canOccupy(w,{...other,x:1e100}),false);
});

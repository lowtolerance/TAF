import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, createWorld } from '@lowtolerance/taf/voxel';

test('the moss shelf supports a clear approach to the first shard for every seed', () => {
  for (const seed of [0, 1701, -255, Number.MAX_SAFE_INTEGER]) {
    const { get, spawn } = createWorld(seed);
    assert.deepEqual(spawn, { x: 0.5, y: 12, z: 0.5 });
    for (let z = 0; z < 4; z++) {
      assert.equal(get(0, 11, z), BLOCK.MOSS);
      assert.equal(get(0, 12, z), BLOCK.AIR);
      assert.equal(get(0, 13, z), BLOCK.AIR);
    }
    assert.equal(get(0, 12, 4), BLOCK.CRYSTAL);
    assert.equal(get(0, 12, 5), BLOCK.STONE);
  }
});

test('generation depends on the seed and world coordinates, never visit order', () => {
  function sample(seed, reverse) {
    const { get } = createWorld(seed);
    const columns = [];
    for (let z = -95; z <= 95; z += 5) {
      for (let x = -95; x <= 95; x += 5) columns.push([x, z]);
    }
    if (reverse) columns.reverse();
    const result = columns.map(([x, z]) => Array.from({ length: 48 }, (_, y) => get(x, y, z)));
    return (reverse ? result.reverse() : result).flat();
  }
  const landscape = sample(1701, false);
  assert.deepEqual(landscape, sample(1701, true));
  assert.notDeepEqual(landscape, sample(1702, false));
  assert.deepEqual(new Set(landscape), new Set(Object.values(BLOCK)));
});

test('a canopy reaches over a negative chunk boundary before its trunk is visited', () => {
  const { get } = createWorld();
  assert.equal(get(-145, 15, -84), BLOCK.LEAF);
  assert.equal(get(-144, 15, -84), BLOCK.WOOD);
});

test('mining, construction and undo survive two cache turnovers without leaking between worlds', () => {
  const world = createWorld();
  const travel = () => {
    for (let i = 1; i <= 150; i++) world.get(i * 16, 1, 0);
  };
  assert.ok(world.set(0, 12, 4, BLOCK.AIR));
  assert.ok(world.set(-1, 47, -1, BLOCK.WOOD));
  assert.ok(world.set(-1, 47, -1, BLOCK.LEAF));
  assert.ok(world.set(-17, 47, -1, BLOCK.CRYSTAL));
  assert.equal(createWorld().get(0, 12, 4), BLOCK.CRYSTAL);
  travel();
  assert.equal(world.get(0, 12, 4), BLOCK.AIR);
  assert.equal(world.get(-1, 47, -1), BLOCK.LEAF);
  assert.equal(world.get(-17, 47, -1), BLOCK.CRYSTAL);
  assert.ok(world.set(-1, 47, -1, BLOCK.AIR));
  assert.ok(world.set(0, 12, 4, BLOCK.CRYSTAL));
  travel();
  assert.equal(world.get(-1, 47, -1), BLOCK.AIR);
  assert.equal(world.get(0, 12, 4), BLOCK.CRYSTAL);
});

test('world limits protect bedrock and prevent invalid writes from aliasing real cells', () => {
  assert.throws(() => createWorld(NaN), TypeError);
  const { get, set } = createWorld();
  assert.equal(get(1, -1, 0), BLOCK.BEDROCK);
  assert.equal(get(0, 48, 0), BLOCK.AIR);
  for (const id of [-1, BLOCK.BEDROCK, 9, 256, 2.5, NaN, BLOCK.CRYSTAL]) {
    assert.equal(set(0, 12, 4, id), false);
  }
  for (const [x, y, z] of [[0, 0, 4], [0, 48, 4], [0.1, 12, 4], [2 ** 25, 12, 4], [0, 12, Infinity]]) {
    assert.equal(set(x, y, z, BLOCK.STONE), false);
  }
  assert.equal(get(0, 12, 4), BLOCK.CRYSTAL);
});

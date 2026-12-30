import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, createPlayer, createVoxelViewport, createWorld, mine, place, step, target } from '@lowtolerance/taf/voxel';

test('biome names follow the seeded surface material even across negative cell edges', () => {
  const w = createWorld();
  assert.equal(w.biome(0.5, 0.5), 'Sunspire');
  assert.equal(w.biome(-27.01, 0), 'Grove');
  assert.equal(w.biome(-27, 0), 'Sunspire');
  assert.throws(() => w.biome(NaN, 0), RangeError);
  assert.throws(() => w.biome(0, 2 ** 25), RangeError);
  for (const [name, x, surface] of [
    ['Grove', -85, [BLOCK.MOSS, BLOCK.LEAF]],
    ['Crags', -55, [BLOCK.STONE, BLOCK.CRYSTAL]],
    ['Dunes', 32, [BLOCK.SAND]],
  ]) {
    assert.equal(w.biome(x, 0), name);
    const caps = new Set();
    for (let i = x; i < x + 10; i++) {
      for (let z = 0; z < 10; z++) {
        let y = 47;
        while (y && !w.get(i, y, z)) y--;
        caps.add(w.get(i, y, z));
      }
    }
    assert.deepEqual(caps, new Set(surface));
  }
  const sample = seed => {
    const { biome } = createWorld(seed);
    return Array.from({ length: 60 }, (_, i) => biome(i * 13, i * -9));
  };
  assert.deepEqual(sample(42), sample(42));
  assert.notDeepEqual(sample(42), sample(43));
});

test('the two beacons frame a walkable descent across a chunk seam and a jumpable return', () => {
  for (const seed of [0, 1701, -7, Number.MAX_SAFE_INTEGER]) {
    const w = createWorld(seed), p = createPlayer(w);
    for (const x of [-2, 2]) assert.equal(w.get(x, 13, -5), BLOCK.CRYSTAL);
    for (let i = 0; i < 155; i++) step(w, p, { forward: -1 }, 1 / 30);
    assert.ok(p.z < -20 && p.grounded && p.y === 5);
    assert.ok(w.get(0, 11, -21)); // Under the ridge.
    for (let i = 0; i < 200 && p.z < 0; i++) step(w, p, { forward: 1, jump: true }, 1 / 30);
    assert.ok(p.z >= 0 && p.y >= 12);
  }
});

test('connected underground passages reach across signed chunks and open into daylight', () => {
  const { get } = createWorld();
  // Flood-fill only walkable floor with two blocks of headroom and one-step
  // changes in height. Exclude the surface route through the starting shelf.
  const queue = [[0, 5, -21]], seen = new Set();
  let west = false, east = false, opening = false;
  for (const [x, y, z] of queue) {
    west ||= x === -48;
    east ||= x === 48;
    if (!opening && Math.abs(x) > 17) {
      let top = y;
      while (top < 48 && !get(x, top, z)) top++;
      opening = top === 48;
    }
    for (const [u, v] of [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]]) {
      const key = u + ',' + v;
      if (Math.abs(u) > 48 || Math.abs(v + 21) > 32 || seen.has(key)) continue;
      for (let feet = y - 1; feet <= Math.min(7, y + 1); feet++) {
        if (!get(u, feet - 1, v) || get(u, feet, v) || get(u, feet + 1, v)) continue;
        seen.add(key);
        queue.push([u, feet, v]);
        break;
      }
    }
  }
  assert.ok(west && east && opening);
});

for (const tier of ['ansi16', 'indexed256', 'truecolor', 'graphics']) {
  test(tier + ' sees the same underground edit through a narrow viewport', () => {
    const w = createWorld();
    const p = { ...createPlayer(w), y: 5, z: -20.5, yaw: Math.PI / 2, pitch: -0.9 };
    const v = createVoxelViewport({ tier, cols: 40, rows: 14, width: 128, height: 72 });
    const before = structuredClone(v.render(w, p));
    const { x, y, z, id } = target(w, p);
    assert.deepEqual([x, y, z, id], [1, 4, -21, BLOCK.STONE]);
    assert.ok(mine(w, p));
    assert.notDeepEqual(v.render(w, p), before);
    assert.ok(place(w, p, id));
    assert.deepEqual(v.render(w, p), before);
    assert.deepEqual([...w.changes()], []);
  });
}

test('sparse overrides include mined air and round-trip signed coordinates after eviction', () => {
  const w = createWorld(42), copy = createWorld(42);
  const lo = -(2 ** 25), hi = -lo - 1;
  const edits = [[0, 12, 4, BLOCK.AIR], [-17, 47, -1, BLOCK.WOOD],
    [lo, 47, lo, BLOCK.MOSS], [hi, 47, lo, BLOCK.SAND], [lo, 47, hi, BLOCK.STONE]];
  for (const edit of edits) assert.ok(w.set(...edit));
  assert.equal(w.override(0, 12, 4), BLOCK.AIR);
  assert.equal(w.override(0, 12, 4 + 2 ** 32), null);
  for (let i = 0; i < 150; i++) w.get(16 * i, 1, 0);
  assert.deepEqual([...w.changes()], edits);
  for (const edit of w.changes()) assert.ok(copy.set(...edit));
  for (const [x, y, z, id] of edits) {
    assert.equal(copy.get(x, y, z), id);
    assert.ok(w.set(x, y, z, id === BLOCK.AIR ? BLOCK.CRYSTAL : BLOCK.AIR));
    assert.equal(w.override(x, y, z), null);
  }
  assert.deepEqual([...w.changes()], []);
});

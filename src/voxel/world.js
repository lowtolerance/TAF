// The origin is a moss shelf above a winding, dry riverbed. All coordinates
// are world-space block indices. A column includes its surface block.
export const BLOCK = Object.freeze({
  AIR: 0, BEDROCK: 1, STONE: 2, EARTH: 3, MOSS: 4,
  WOOD: 5, LEAF: 6, SAND: 7, CRYSTAL: 8,
});

const { AIR, BEDROCK, STONE, EARTH, MOSS, WOOD, LEAF, SAND, CRYSTAL } = BLOCK;
const HEIGHT = 48;
const LIMIT = 1 << 25;
const CACHE_SIZE = 121;

// No PRNG stream: a grove has the same silhouette whichever side a caller
// approaches first, including when its canopy crosses a chunk boundary.
function hash(seed, x, z) {
  let n = seed ^ Math.imul(x, 0x2c1b3c6d) ^ Math.imul(z, 0x297a2d39);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

const smooth = t => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

function noise(seed, x, z) {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const t = smooth(x - i);
  return mix(
    mix(hash(seed, i, j), hash(seed, i + 1, j), t),
    mix(hash(seed, i, j + 1), hash(seed, i + 1, j + 1), t),
    smooth(z - j),
  ) / 4294967296;
}

// Keep the two spires and the tutorial shelf in a central valley. Outside it
// broad climate bands select a ground cover and modify the relief gradually.
function region(seed, x, z) {
  if (x * x + z * z < 28 * 28) return 'Sunspire';
  const climate = noise(seed + 5, x / 48, z / 48);
  return climate < 0.38 ? 'Dunes' : climate > 0.62 ? 'Crags' : 'Grove';
}

function surface(seed, x, z, biome) {
  const r = Math.sqrt(x * x + z * z);
  if (r < 6) return 11;
  const detail = noise(seed + 1, x / 5, z / 5) * 3;
  const hills = noise(seed + 2, x / 16, z / 16);
  const ridge = 1 - Math.abs(2 * noise(seed + 3, x / 35, z / 35) - 1);
  let land = 5 + detail + 8 * hills + 14 * ridge ** 4;
  if (biome === 'Dunes' || biome === 'Crags') {
    const climate = noise(seed + 5, x / 48, z / 48);
    const weight = smooth(Math.min(1, (Math.abs(climate - 0.5) - 0.12) * 6));
    const relief = biome === 'Dunes' ? 6 + 4 * hills + detail : land + 3 + 5 * ridge;
    land = mix(land, relief, weight);
  }
  if (r >= 76) return Math.floor(land);

  // Frame a low pass between two fluted spires, then blend into the hills.
  const bank = Math.abs(x - 3 * Math.sin(z * 0.28));
  const valley = Math.max(
    6 + detail + Math.min(5, bank * 0.55),
    19 - 1.9 * Math.abs(x + 5) - Math.abs(z - 23),
    21 - 1.4 * Math.abs(x - 9) - 0.95 * Math.abs(z - 24),
  );
  if (r < 12) return Math.round(mix(11, valley, smooth((r - 6) / 6)));
  return Math.round(mix(valley, land, smooth((r - 12) / 64)));
}

// Two families of warped tunnels meet in wider chambers. Both sample the
// same slowly varying floor so crossings always connect. The central chamber
// opens onto a three-wide stair behind spawn, clear of the starting view.
function column(seed, x, z, biome) {
  // Raise a low ridge to keep the entrance covered even on dry riverbeds.
  const h = Math.max(surface(seed, x, z, biome),
    13 - Math.floor((Math.abs(x) + Math.abs(z + 18)) / 3));
  if (Math.abs(x) <= 1 && z <= -4 && z >= -17) {
    const floor = 11 - Math.floor((-z - 2) / 2);
    return { h, floor, roof: z > -11 ? h : floor + 5 };
  }
  if (x * x + z * z < 14 * 14) return { h, floor: h, roof: 0 };
  const warp = Math.min(1, Math.max(0, (Math.hypot(x, z + 21) - 6) / 20));
  const u = x + warp * 16 * (noise(seed + 6, x / 24, z / 24) - 0.5);
  const v = z + 21 + warp * 16 * (noise(seed + 7, x / 24, z / 24) - 0.5);
  const dx = Math.abs(u - 48 * Math.round(u / 48));
  const dz = Math.abs(v - 48 * Math.round(v / 48));
  const edge = Math.min(dx, dz) - Math.max(0, 4 - Math.max(dx, dz) * 0.6);
  if (edge > 2.5) return { h, floor: h, roof: 0 };
  const floor = 4 + Math.round(warp * (noise(seed + 8, x / 16, z / 16) * 3 - 1));
  return { h, floor, roof: floor + Math.round(4 - edge * 0.5) };
}

function generate(seed, cx, cz) {
  const data = new Uint8Array(256 * HEIGHT);
  const ox = cx * 16;
  const oz = cz * 16;
  // Local x and z occupy the low byte. Y grows upward, one 16×16 plane at a time.
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      const i = z * 16 + x;
      const wx = ox + x, wz = oz + z;
      const biome = region(seed, wx, wz);
      const { h, floor, roof } = column(seed, wx, wz, biome);
      const cap = biome === 'Dunes' ? SAND : biome === 'Crags' ? STONE :
        biome === 'Grove' ? MOSS : h <= 8 ? SAND : h >= 14 ? STONE : MOSS;
      const vein = hash(seed, wx, wz);
      data[i] = BEDROCK;
      for (let y = 1; y < h; y++) {
        data[i + y * 256] = y >= h - 2 ? (cap === MOSS ? EARTH : cap)
          : (vein & 63) === y ? CRYSTAL : STONE;
      }
      data[i + h * 256] = cap;
      if (floor < h) {
        for (let y = floor + 1; y <= roof && y <= h; y++) data[i + y * 256] = AIR;
        data[i + floor * 256] = (vein & 15) === 0 ? CRYSTAL : STONE;
        if (roof + 1 < h && (vein & 15) === 1) data[i + (roof + 1) * 256] = CRYSTAL;
      }
    }
  }

  function grow(x, y, z, block) {
    const dx = x - ox;
    const dz = z - oz;
    if (dx < 0 || dx > 15 || dz < 0 || dz > 15) return;
    const i = dx + dz * 16 + y * 256;
    if (data[i] === AIR || data[i] === LEAF) data[i] = block;
  }

  // Evaluate roots in a two-block halo and clip their branches to this chunk.
  for (let z = oz - 2; z < oz + 18; z++) {
    for (let x = ox - 2; x < ox + 18; x++) {
      const n = hash(seed + 4, x, z);
      const clearing = x * x + z * z < 144 || (z > 0 && z < 55 && Math.abs(x) < z * 0.82);
      const landmark = (x === -5 && z === 7) || (x === 8 && z === 10);
      // A stone backing lets the first mined shard be replaced immediately.
      if (x === 0 && z === 5) grow(x, 12, z, STONE);
      // Twin beacons mark the way down when a caller turns around.
      const shard = z === -5 && Math.abs(x) === 2 ? 2 :
        z === 4 && x === 0 ? 1 : z === 6 && (x === 2 || x === 3) ? 4 - x : 0;
      if (!landmark && !shard && (clearing || (n % 29 && n % 37))) continue;
      const biome = region(seed, x, z);
      if (!landmark && !shard && (biome === 'Dunes' || (n % 29 && biome !== 'Grove'))) continue;
      const { h, roof } = column(seed, x, z, biome);
      if (roof >= h) continue; // No floating trunks over openings.
      if (shard || biome === 'Crags' || (biome === 'Sunspire' && (h >= 14 || (!landmark && (n & 7) === 0)))) {
        const height = shard || 1 + (n % 3);
        for (let i = 1; i <= height; i++) grow(x, h + i, z, CRYSTAL);
      } else if (landmark || biome === 'Grove' || h > 8) {
        const crown = h + (landmark ? (x > 0 ? 5 : 3) : 3 + n % 3);
        for (let y = h + 1; y <= crown; y++) grow(x, y, z, WOOD);
        // Two broad tiers and a tuft leave windows between the trunks.
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const d = Math.abs(dx) + Math.abs(dz);
            if (d <= 3) grow(x + dx, crown, z + dz, LEAF);
            if (d <= 1) grow(x + dx, crown + 1, z + dz, LEAF);
          }
        }
        grow(x, crown + 2, z, LEAF);
      }
    }
  }
  return data;
}

const offset = (x, y, z) => (x & 15) | ((z & 15) << 4) | (y << 8);
// One key per chunk within the horizontal world limits. Fits exactly in 44 bits.
const STRIDE = 2 * LIMIT / 16;
const key = (cx, cz) => cx * STRIDE + cz;
const inside = v => Number.isInteger(v) && v >= -LIMIT && v < LIMIT;

export function createWorld(seed = 1701) {
  if (!Number.isSafeInteger(seed)) throw new TypeError('Expected an integer world seed');
  seed = (seed ^ Math.imul(Math.trunc(seed / 4294967296), 0x297a2d39)) >>> 0;
  const cache = new Map();
  const edits = new Map();
  let lastX, lastZ, last, edit = null;

  // Most DDA steps stay in the previous chunk. On crossing a boundary,
  // promote the visited chunk to the end of the LRU insertion order.
  function chunk(cx, cz) {
    if (cx === lastX && cz === lastZ) return last;
    const k = key(cx, cz);
    let data = cache.get(k);
    if (data) {
      cache.delete(k);
    } else {
      data = generate(seed, cx, cz);
      const saved = edits.get(k);
      if (saved) for (const [i, value] of saved) data[i] = value & 255;
      if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value);
    }
    cache.set(k, data);
    lastX = cx;
    lastZ = cz;
    last = data;
    return data;
  }

  function get(x, y, z) {
    if (!inside(x) || !inside(z) || !Number.isInteger(y) || y <= 0) return BEDROCK;
    if (y >= HEIGHT) return AIR;
    return chunk(x >> 4, z >> 4)[offset(x, y, z)];
  }

  function set(x, y, z, id) {
    if (!inside(x) || !inside(z) || !Number.isInteger(y) || y <= 0 || y >= HEIGHT ||
        !Number.isInteger(id) || id < AIR || id === BEDROCK || id > CRYSTAL) return false;
    const data = chunk(x >> 4, z >> 4);
    const i = offset(x, y, z);
    if (data[i] === id) return false;

    // The upper byte remembers the generated value. Undoing an edit removes
    // it entirely, so only differences outlive the bounded chunk cache.
    const k = key(x >> 4, z >> 4);
    const saved = edits.get(k) ?? new Map();
    const original = saved.has(i) ? saved.get(i) >> 8 : data[i];
    if (id === original) {
      saved.delete(i);
      if (!saved.size) edits.delete(k);
    } else {
      saved.set(i, (original << 8) | id);
      edits.set(k, saved);
    }
    data[i] = id;
    // A single immutable change record suffices. A viewer that missed two
    // writes must retrace, even if the second change undoes an override.
    edit = Object.freeze({ x, y, z, revision: (edit?.revision ?? 0) + 1 });
    return true;
  }

  function biome(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !inside(Math.floor(x)) || !inside(Math.floor(z)))
      throw new RangeError('Outside world bounds');
    return region(seed, Math.floor(x), Math.floor(z));
  }

  function override(x, y, z) {
    if (!inside(x) || !inside(z) || !Number.isInteger(y) || y <= 0 || y >= HEIGHT) return null;
    const value = edits.get(key(x >> 4, z >> 4))?.get(offset(x, y, z));
    return value === undefined ? null : value & 255;
  }

  function* changes() {
    for (const [k, saved] of edits) {
      // Signed chunk Z is in [-STRIDE/2, STRIDE/2), including the lower tie.
      const cx = Math.round(k / STRIDE), cz = k - cx * STRIDE;
      for (const [i, value] of saved)
        yield [cx * 16 + (i & 15), i >> 8, cz * 16 + ((i >> 4) & 15), value & 255];
    }
  }

  const world = {
    get, set, biome, override, changes, spawn: Object.freeze({ x: 0.5, y: 12, z: 0.5 }),
    // A wrapper may supply an independent read path. It cannot inherit
    // our cache guarantees by copying this method.
    lastEdit() { return this === world && this.get === get ? edit : undefined; },
  };
  return world;
}

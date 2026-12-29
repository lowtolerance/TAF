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

function surface(seed, x, z) {
  const r = Math.sqrt(x * x + z * z);
  if (r < 6) return 11;
  const detail = noise(seed + 1, x / 5, z / 5) * 3;
  const hills = noise(seed + 2, x / 16, z / 16);
  const ridge = 1 - Math.abs(2 * noise(seed + 3, x / 35, z / 35) - 1);
  const land = 5 + detail + 8 * hills + 14 * ridge ** 4;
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

function generate(seed, cx, cz) {
  const data = new Uint8Array(256 * HEIGHT);
  const ox = cx * 16;
  const oz = cz * 16;
  // Local x and z occupy the low byte. Y grows upward, one 16×16 plane at a time.
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      const i = z * 16 + x;
      const h = surface(seed, ox + x, oz + z);
      const cap = h <= 8 ? SAND : h >= 14 ? STONE : MOSS;
      const vein = hash(seed, ox + x, oz + z);
      data[i] = BEDROCK;
      for (let y = 1; y < h; y++) {
        data[i + y * 256] = y >= h - 2 ? (cap === MOSS ? EARTH : cap)
          : (vein & 63) === y ? CRYSTAL : STONE;
      }
      data[i + h * 256] = cap;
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
      const shard = z === 4 && x === 0 ? 1 : z === 6 && (x === 2 || x === 3) ? 4 - x : 0;
      if (!landmark && !shard && (clearing || n % 29)) continue;
      const h = surface(seed, x, z);
      if (shard || h >= 14 || (!landmark && (n & 7) === 0)) {
        const height = shard || 1 + (n % 3);
        for (let i = 1; i <= height; i++) grow(x, h + i, z, CRYSTAL);
      } else if (landmark || h > 8) {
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
const key = (cx, cz) => cx * (2 * LIMIT / 16) + cz;
const inside = v => Number.isInteger(v) && v >= -LIMIT && v < LIMIT;

export function createWorld(seed = 1701) {
  if (!Number.isSafeInteger(seed)) throw new TypeError('Expected an integer world seed');
  seed = (seed ^ Math.imul(Math.trunc(seed / 4294967296), 0x297a2d39)) >>> 0;
  const cache = new Map();
  const edits = new Map();
  let lastX, lastZ, last;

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
    return true;
  }

  return { get, set, spawn: Object.freeze({ x: 0.5, y: 12, z: 0.5 }) };
}

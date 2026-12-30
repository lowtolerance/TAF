// A bounded window over a TAF-Voxel source. Grid indices denote lower corners.
// Stay within the range where a float32 collider centre can represent half units.
const MAX_CELLS = 16384, LIMIT = 2 ** 23, AIR = 0, BEDROCK = 1;

function block(id) {
  if (!Number.isInteger(id) || id < 0 || id > 255) throw RangeError('Expected a voxel byte');
  return id;
}

export function createVoxelTerrain(world, {source, min, size}) {
  if (typeof source?.get !== 'function' || typeof source.set !== 'function')
    throw TypeError('Expected a voxel source with get and set');
  const dim = world.dimensions;
  function point(v, check = Number.isSafeInteger) {
    if (!Array.isArray(v) || v.length !== dim || !Array.from(v).every(check))
      throw TypeError('Invalid voxel coordinates');
    return [...v];
  }
  const lower = point(min), extent = point(size);
  const [width,height,depth = 1] = extent;
  const volume = width * height * depth;
  if (volume > MAX_CELLS || extent.some((n,i) => n < 1 || lower[i] < -LIMIT || lower[i] + n > LIMIT))
    throw RangeError('Invalid voxel window or more than 16384 cells');
  const [x0,y0,z0 = 0] = lower;
  const vec = (x,y,z) => dim === 2 ? [x,y] : [x,y,z];
  let runs = new Map(), cells = [], closed = false;

  function live() {
    if (closed) throw Error('Voxel terrain has been freed');
    // The public getter also rejects a freed world, even with an empty window.
    void world.gravity;
  }

  function sync() {
    live();
    // Read the entire window before changing any collider. A malformed source
    // cannot leave a partially rebuilt scene, even during initial construction.
    const ids = new Uint8Array(volume);
    let index = 0;
    for (let z = z0; z < z0 + depth; z++)
      for (let y = y0; y < y0 + height; y++)
        for (let x = x0; x < x0 + width; x++) ids[index++] = block(source.get(x,y,z));

    const present = new Set(world.bodies), next = new Map(), solid = [];
    // Join adjacent solids along X to avoid seams under moving characters.
    // Keep unchanged bodies (and sleeping contacts) across distant edits.
    for (let row = 0; row < volume; row += width) {
      const y = y0 + row / width % height, z = z0 + Math.floor(row / (width * height));
      for (let i = row; i < row + width;) {
        if (ids[i] === AIR) { i++; continue; }
        const start = i;
        while (i < row + width && ids[i] !== AIR) i++;
        const n = i - start;
        let body = runs.get(start);
        if (!present.has(body) || body.size[0] !== n) {
          body = world.box({type:'fixed', size:vec(n,1,1),
            position:vec(x0 + start - row + n/2, y + .5, z + .5)});
        }
        next.set(start, body);
        for (let k = start; k < i; k++) {
          const position = Object.freeze(vec(x0 + k - row,y,z));
          solid.push(Object.freeze({position, id:ids[k], body}));
        }
      }
    }
    for (const [start,body] of runs)
      if (next.get(start) !== body && present.has(body)) world.removeBody(body);
    runs = next;
    cells = Object.freeze(solid);
  }

  function set(position, id) {
    live();
    const p = point(position);
    block(id);
    if (id === BEDROCK || p.some((n,i) => n < lower[i] || n >= lower[i] + extent[i])) return false;
    const [x,y,z = 0] = p;
    const old = block(source.get(x,y,z));
    if (old === BEDROCK || old === id) return false;
    const accepted = source.set(x,y,z,id);
    sync();
    return accepted === true && source.get(x,y,z) === id;
  }

  function destroy(center, radius) {
    live();
    const [cx,cy,cz = .5] = point(center, Number.isFinite);
    if (!Number.isFinite(radius) || radius < 0) throw RangeError('Invalid destruction radius');
    const removed = [];
    try {
      for (const {position} of cells) {
        const [x,y,z = 0] = position;
        if (Math.hypot(x+.5-cx,y+.5-cy,z+.5-cz) > radius) continue;
        const id = block(source.get(x,y,z));
        if (id === AIR || id === BEDROCK) continue;
        if (source.set(x,y,z,AIR) && source.get(x,y,z) === AIR) removed.push({position,id});
      }
    } finally {
      // Reconcile once per blast, including partial acceptance by the source.
      sync();
    }
    return removed;
  }

  function free() {
    if (closed) return;
    const present = new Set(world.bodies);
    for (const body of runs.values()) if (present.has(body)) world.removeBody(body);
    runs.clear();
    cells = Object.freeze([]);
    closed = true;
  }

  sync();
  return Object.freeze({get cells() { return cells; }, set, destroy, sync, free});
}

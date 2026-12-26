// Cell allocation has no retries per cell. A capped item leaves the pool
// once. Round cumulative fractions in source order to keep exact totals.
export function size(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Expected a non-negative integer size');
  return n;
}

export function clamp(item, axis, value) {
  const min = axis==='w' ? item.props.minW : item.props.minH;
  const max = axis==='w' ? item.props.maxW : item.props.maxH;
  if (min===undefined && max===undefined) return value;
  if (size(min ?? 0)>size(max ?? Number.MAX_SAFE_INTEGER)) throw RangeError('Inverted layout constraints');
  return Math.max(min ?? 0, Math.min(value,max ?? Number.MAX_SAFE_INTEGER));
}

export function offset(align, free) {
  if (align === 'center') return Math.floor(free / 2);
  if (align === 'end') return free;
  if (align === 'start') return 0;
  throw new TypeError('Invalid layout alignment');
}

function distribute(pool, delta, sign) {
  let weight = 0;
  for (const item of pool) weight = size(weight + item.weight);
  if (!weight) return delta;
  // Consume binding limits before rounding. A fixed tie order makes
  // allocation independent of sort stability for the remaining cells.
  const limited = pool.filter(item=>item.room<delta);
  limited.sort((a,b)=>a.room/a.weight - b.room/b.weight);
  for (const item of limited) {
    if (item.room > delta * (item.weight/weight)) break;
    item.length += sign * item.room;
    delta -= item.room;
    weight -= item.weight;
    item.weight = 0;
    if (!weight || !delta) return delta;
  }
  let used = 0, sum = 0;
  for (const item of pool) {
    if (!item.weight) continue;
    sum += item.weight;
    const share = Math.round(delta * (sum / weight));
    item.length += sign * (share-used);
    used = share;
  }
  return 0;
}

function allocate(line, axis, extent) {
  const delta = extent-line.used;
  let growth, pools;
  for (const item of line.items) {
    item.length = item.basis;
    if (delta===0) continue;
    item.weight = delta>0 ? item.grow : item.shrink;
    if (!item.weight) continue;
    if (delta>0) {
      item.room = clamp(item,axis,Number.MAX_SAFE_INTEGER)-item.basis;
      (growth ??= []).push(item);
    } else {
      item.room = item.basis-clamp(item,axis,0);
      pools ??= new Map();
      if (!pools.has(item.priority)) pools.set(item.priority,[]);
      pools.get(item.priority).push(item);
    }
  }
  line.free = growth ? distribute(growth,delta,1) : Math.max(0,delta);
  if (!pools) return;
  let deficit = -delta;
  for (const priority of [...pools.keys()].sort((a,b)=>a-b)) {
    deficit = distribute(pools.get(priority),deficit,-1);
    if (!deficit) break;
  }
}

// Fixed and intrinsic items reserve their cells. Flexible children start
// with the existing zero basis unless given an explicit size or minimum.
export function tracks(node,extent) {
  const axis = node.row ? 'w' : 'h';
  const {gap=0,wrap=false} = node.props;
  const lines = [];
  let line;
  for (const item of node.children) {
    if (item.props.hidden) continue;
    item.basis = clamp(item,axis,item.grow ? item.props[axis] ?? 0 : item[axis]);
    if (!line || (wrap && line.used + gap + item.basis > extent)) {
      line = {items:[],used:0};
      lines.push(line);
    }
    line.used = size(line.used + (line.items.length ? gap : 0) + item.basis);
    line.items.push(item);
  }
  for (const line of lines) allocate(line,axis,extent);
  return lines;
}

export function breadth(node,item,extent) {
  const cross = node.row ? 'h' : 'w';
  const stretch = (node.props.align ?? 'stretch')==='stretch';
  return clamp(item,cross,item.props[cross] ?? (stretch ? extent : Math.min(item[cross],extent)));
}

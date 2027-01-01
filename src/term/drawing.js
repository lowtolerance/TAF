// A picture made of cells can carry the strokes it stands for. A client that
// draws by instruction shows the strokes. Every other caller sees the cells.
const carried = Symbol('drawings');
const most = 16;

/**
 * Describe a finished cell picture as strokes over a plainer one.
 * base repeats the picture without the cells the strokes replace. Operations use
 * cell coordinates: ['line', x0, y0, x1, y1, color, width] and ['disc', x, y, r, color],
 * with width and r in pixels.
 */
export function attachDrawing(picture, {base, ops}) {
  if (base?.cols !== picture.cols || base.rows !== picture.rows) throw RangeError('Expected a base of the same size');
  if (!Array.isArray(ops) || ops.length > 4096 ||
      !ops.every(([name,...n]) => (name === 'line' ? n.length === 5 || n.length === 6 : name === 'disc' && n.length === 4) && n.every(Number.isFinite)))
    throw TypeError('Expected line and disc operations');
  picture[carried] = [{x:0,y:0,cells:picture,base,ops}];
  return picture;
}

/** Call after copying cells from one screen to another, with the same offset. */
export function carryDrawings(from, to, x = 0, y = 0) {
  for (const d of from[carried] ?? []) {
    const next = {...d,x:d.x+x,y:d.y+y};
    const list = (to[carried] ?? []).filter(o => o.x !== next.x || o.y !== next.y || o.cells.cols !== next.cells.cols || o.cells.rows !== next.cells.rows);
    to[carried] = [...list,next].slice(-most);
  }
}

/** Every drawing in a painted view. The session checks which cells still show. */
export function visibleDrawings({nodes,paintNodes = nodes}) {
  const out = [];
  for (const node of paintNodes) {
    const list = node.visible && node.type === 'surface' && node.props.frame?.[carried];
    if (!list) continue;
    let plain = true;
    for (let n = node; n; n = n.parent) if ((n.props.opacity ?? 1) !== 1 || (n.props.blend ?? 'normal') !== 'normal' || n.props.palette) plain = false;
    if (plain) for (const d of list) out.push({...d,x:d.x+node.area.x,y:d.y+node.area.y});
  }
  return out.slice(-most);
}

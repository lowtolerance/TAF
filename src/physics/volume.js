// Signed area (triangle) or volume (tetrahedron). Keeping the sign lets a
// folded cell distinguish inversion from a return to its initial size.
// When requested, write all but the first vertex's gradient into scratch.
function simplex(points, g) {
  const a = points[0], b = points[1], c = points[2];
  const bx = b[0]-a[0], by = b[1]-a[1], cx = c[0]-a[0], cy = c[1]-a[1];
  if (points.length === 3) {
    if (g) {
      g[2] = cy/2; g[3] = -cx/2;
      g[4] = -by/2; g[5] = bx/2;
    }
    return (bx*cy-by*cx)/2;
  }

  const d = points[3], bz = b[2]-a[2], cz = c[2]-a[2];
  const dx = d[0]-a[0], dy = d[1]-a[1], dz = d[2]-a[2];
  const x = cy*dz-cz*dy, y = cz*dx-cx*dz, z = cx*dy-cy*dx;
  if (g) {
    g[3] = x/6; g[4] = y/6; g[5] = z/6;
    g[6] = (dy*bz-dz*by)/6; g[7] = (dz*bx-dx*bz)/6; g[8] = (dx*by-dy*bx)/6;
    g[9] = (by*cz-bz*cy)/6; g[10] = (bz*cx-bx*cz)/6; g[11] = (bx*cy-by*cx)/6;
  }
  return (bx*x+by*y+bz*z)/6;
}

export function measure(points) {
  return simplex(points);
}

// Points are shared with the distance constraints. Inverse mass zero pins a
// vertex. The multiplier belongs to one cell and one fixed step, across all
// solver iterations. Alpha is compliance divided by squared step duration.
export function volumeConstraint(points, weights, rest) {
  const n = points.length, d = n-1;
  const g = new Float64Array(n*d);
  // An almost coincident cell has vanishing gradients. Limit its expansion
  // to two characteristic edge lengths to avoid launching nodes. A stretched
  // cell with a thin rest shape must still be able to contract freely.
  const travel = 2 * (Math.abs(rest) * (d === 2 ? 2 : 6)) ** (1/d);
  const maxWeight = Math.max(...weights);
  let lambda = 0;

  function solve(alpha) {
    const current = simplex(points,g), error = current-rest;
    if (error === 0 && (alpha === 0 || lambda === 0)) return;

    // Translation invariance determines the remaining gradient exactly.
    for (let k=0; k<d; k++) {
      let sum = 0;
      for (let j=k+d; j<g.length; j+=d) sum += g[j];
      g[k] = -sum;
    }
    let norm = 0;
    for (let i=0; i<n; i++) {
      let squared = 0;
      for (let k=0; k<d; k++) squared += g[i*d+k] ** 2;
      norm += weights[i]*squared;
    }
    if (!(norm > 0)) return;
    let delta = -(error + alpha*lambda)/(norm + alpha);
    if (!Number.isFinite(delta)) return;
    // Each squared displacement is <= delta² * maxWeight * norm.
    if (Math.abs(current) < Math.abs(rest) && delta*delta*maxWeight*norm > travel*travel)
      delta = Math.sign(delta)*travel/Math.sqrt(maxWeight*norm);
    lambda += delta;
    for (let i=0; i<n; i++) {
      if (weights[i] === 0) continue;
      const point = points[i], scale = delta*weights[i];
      for (let k=0; k<d; k++) point[k] += scale * g[i*d+k];
    }
  }

  return {solve, reset() { lambda = 0; }};
}

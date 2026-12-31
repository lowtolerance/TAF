// Server side: Highball's recorded drawing calls in general engine terms.
import { hash, lit, mix2 } from '../canvas.mjs';
const TOP = 226,
  LEFT = 1704;
/** The street, which Highball works out per pixel, drawn once as a picture. */
export function street(width, height, [shift, G, N, R]) {
  const b = new Int32Array(width * height);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const u = i + LEFT;
      b[j * width + i] =
        j === 0
          ? mix2(R, 0xffffff, 0.3)
          : j === 1
            ? 3880516
            : j < 3 && u % 22 < 9
              ? lit(N, 0.8)
              : lit(mix2(G, N, 0.4), 0.7 + hash(u >> shift, j + TOP) * 0.5);
    }
  return { w: width, h: height, b };
}
export const glass = [
  [10470614, 0.1],
  [15267583, 0.3],
];
export function translate(ops, ground) {
  let cx = 0,
    cy = 0;
  return ops.map(q => {
    const [n, ...a] = q;
    if (n === 'cam') [cx, cy] = a;
    if (n === 'img') return ['image', a[0], 0, 0, 0, 0];
    if (n === 'layer') return ['image', a[0], -a[1], a[2], 1, 0];
    if (n === 'world') return ['image', a[0], -cx, -cy, 0, 0];
    if (n === 'ground') return ['image', ground, LEFT - cx - a[0], TOP - cy, 0, -a[0] * 0.012];
    if (n === 'beam') return ['beam', a[0], 22, a[1], 0.3];
    if (n === 'iris') return ['iris', ...a, 722960];
    return q;
  });
}

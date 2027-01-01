// Shared by both halves: number coding and the drawing operations.
// Field kinds: i whole number, I J whole camera-relative x and y, q position, X Y camera-relative position,
// c color, a opacity, s scale or angle, f long scroll.
const shapes = { px: 'IJca', rect: 'IJiica', disc: 'XYqca', glow: 'XYqca', line: 'XYXYcqa', stamp: 'iXYisssia' };
export const defs = [
  'mark:',
  'cam:ii',
  'tiles:iiiiiiii',
  'sprites:iiiiiii',
  'fill:iii',
  'image:ifiis',
  'grad:Jcci',
  'beam:qica',
  'wash:ca',
  'iris:sqqc',
  'clear:',
  'p_outline:c',
  ...Object.entries(shapes).flatMap(([k, v]) => [k + ':' + v, 'p_' + k + ':' + v.replace(/[IJ]/g, 'i').replace(/[XY]/g, 'q')]),
  'plane:iiiiiiiiiiiiiiii',
  'objects:iiiiiiiii',
  'turn:iiiiiiiiiiiiiiii',
  'target:i',
  'mix:iiiiii',
  'shut:iii',
  'light:iii',
  'sheet:iiiiiiiiiiiiiii',
  'blend:iiiiiii',
  'fade:iiiiii',
  'columns:iiiiiiiiiiiiiiii',
  'stack:',
].map(s => s.split(':'));
export const lookup = new Map(defs.map(([n], i) => [n, i]));
export const units = Q => ({ i: 1, I: 1, J: 1, q: Q, X: Q, Y: Q, c: 1, a: 8192, s: 4096, f: 64 });
export class Out {
  b = [];
  u(n) {
    while (n > 127) {
      this.b.push((n % 128) | 128);
      n = Math.floor(n / 128);
    }
    this.b.push(n);
  }
  v(n) {
    this.u(n >= 0 ? n * 2 : -n * 2 - 1);
  }
}
export class In {
  constructor(b) {
    this.b = b;
    this.i = 0;
  }
  u() {
    let n = 0,
      m = 1,
      c;
    do {
      if (this.i >= this.b.length) throw Error('Packet ended early');
      c = this.b[this.i++];
      n += (c & 127) * m;
      m *= 128;
    } while (c & 128);
    return n;
  }
  v() {
    const n = this.u();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  }
}

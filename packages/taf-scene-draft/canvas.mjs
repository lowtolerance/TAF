// Drawing operations from Highball, unchanged in behavior so results can be compared pixel by pixel.
const clamp3 = (n, a = 0, b = 1) => (n < a ? a : n > b ? b : n),
  mix2 = (a, b, t) => {
    let r = (a >> 16) & 255,
      g = (a >> 8) & 255,
      l = a & 255;
    return (
      (((r + (((b >> 16) & 255) - r) * t) | 0) << 16) |
      (((g + (((b >> 8) & 255) - g) * t) | 0) << 8) |
      ((l + ((b & 255) - l) * t) | 0)
    );
  },
  lit = (c, k) =>
    (Math.min(255, ((c >> 16) & 255) * k) << 16) | (Math.min(255, ((c >> 8) & 255) * k) << 8) | Math.min(255, (c & 255) * k),
  tint = (c, t) =>
    ((((((c >> 16) & 255) * ((t >> 16) & 255)) / 255) | 0) << 16) |
    ((((((c >> 8) & 255) * ((t >> 8) & 255)) / 255) | 0) << 8) |
    ((((c & 255) * (t & 255)) / 255) | 0),
  hash = (x, y = 0) => {
    let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
    return ((n = Math.imul(n ^ (n >>> 13), 1274126177)), ((n ^ (n >>> 16)) >>> 0) / 4294967296);
  },
  ramp = (stops, t) => {
    t = clamp3(t) * (stops.length - 1);
    let i = Math.min(stops.length - 2, t | 0);
    return mix2(stops[i], stops[i + 1], t - i);
  };
function canvas(w, h, fill = -1) {
  let b = new Int32Array(w * h).fill(fill),
    g = {
      w,
      h,
      b,
      px(x, y, c, a = 1) {
        if (((x |= 0), (y |= 0), x >= 0 && y >= 0 && x < w && y < h)) {
          let i = y * w + x;
          b[i] = a >= 1 || b[i] < 0 ? c : mix2(b[i], c, a);
        }
      },
      rect(x, y, rw, rh, c, a = 1) {
        ((x = Math.round(x)), (y = Math.round(y)));
        let x1 = Math.min(w, x + Math.round(rw)),
          y1 = Math.min(h, y + Math.round(rh));
        x = Math.max(0, x);
        for (let j = Math.max(0, y); j < y1; j++) {
          let o = j * w;
          if (a >= 1) b.fill(c, o + x, Math.max(o + x, o + x1));
          else for (let i = x; i < x1; i++) b[o + i] = b[o + i] < 0 ? b[o + i] : mix2(b[o + i], c, a);
        }
      },
      disc(x, y, r, c, a = 1) {
        for (let j = Math.max(0, Math.ceil(y - r)); j <= Math.min(h - 1, y + r); j++) {
          let k = Math.sqrt(Math.max(0, r * r - (j - y) * (j - y)));
          for (let i = Math.max(0, Math.ceil(x - k)); i <= Math.min(w - 1, x + k); i++) {
            let o = j * w + i;
            b[o] = a >= 1 ? c : b[o] < 0 ? b[o] : mix2(b[o], c, a);
          }
        }
      },
      glow(x, y, r, c, a) {
        let x0 = Math.max(0, (x - r) | 0),
          x1 = Math.min(w - 1, (x + r) | 0),
          y1 = Math.min(h - 1, (y + r) | 0),
          R = (c >> 16) & 255,
          G = (c >> 8) & 255,
          B = c & 255;
        for (let j = Math.max(0, (y - r) | 0); j <= y1; j++)
          for (let i = x0; i <= x1; i++) {
            let d = ((i - x) * (i - x) + (j - y) * (j - y)) / (r * r);
            if (d < 1) {
              let o = j * w + i,
                q = b[o];
              if (q < 0) continue;
              let k = a * (1 - d) * (1 - d);
              b[o] =
                (Math.min(255, ((q >> 16) & 255) + R * k) << 16) |
                (Math.min(255, ((q >> 8) & 255) + G * k) << 8) |
                Math.min(255, (q & 255) + B * k);
            }
          }
      },
      line(x0, y0, x1, y1, c, t = 1, a = 1) {
        let n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
        for (let i = 0; i <= n; i++) {
          let x = x0 + ((x1 - x0) * i) / n,
            y = y0 + ((y1 - y0) * i) / n;
          t <= 1 ? g.px(Math.round(x), Math.round(y), c, a) : g.disc(x, y, t / 2, c, a);
        }
      },
      poly(p, c, a = 1) {
        let lo = 1e9,
          hi = -1e9;
        for (let q of p) ((lo = Math.min(lo, q[1])), (hi = Math.max(hi, q[1])));
        for (let y = Math.max(0, Math.floor(lo)); y <= Math.min(h - 1, hi); y++) {
          let l = 1e9,
            r = -1e9;
          for (let i = 0; i < p.length; i++) {
            let u = p[i],
              v = p[(i + 1) % p.length],
              m = y + 0.5;
            if (u[1] <= m != v[1] <= m) {
              let x = u[0] + ((m - u[1]) / (v[1] - u[1])) * (v[0] - u[0]);
              ((l = Math.min(l, x)), (r = Math.max(r, x)));
            }
          }
          for (let x = Math.max(0, Math.round(l)); x < Math.min(w, Math.round(r)); x++) g.px(x, y, c, a);
        }
      },
      stamp(s, x, y, { flip = !1, sx = 1, sy = 1, turn = 0, flat = -1, a = 1 } = {}) {
        let W = Math.round(s.w * sx),
          H = Math.round(s.h * sy);
        ((x = Math.round(x + (s.w - W) / 2)), (y = Math.round(y + s.h - H)));
        let cs = Math.cos(turn),
          sn = Math.sin(turn),
          plain2 = !turn;
        for (let j = Math.max(0, -y); j < Math.min(H, h - y); j++)
          for (let i = Math.max(0, -x); i < Math.min(W, w - x); i++) {
            let u = (i + 0.5) / sx,
              v = (j + 0.5) / sy;
            if (!plain2) {
              let p = u - s.w / 2,
                q = v - s.h / 2;
              if (((u = p * cs + q * sn + s.w / 2), (v = q * cs - p * sn + s.h / 2), u < 0 || v < 0 || u >= s.w || v >= s.h))
                continue;
            }
            flip && (u = s.w - u - 0.01);
            let c = s.b[(v | 0) * s.w + (u | 0)];
            if (c >= 0) {
              let o = (y + j) * w + x + i;
              b[o] = flat >= 0 ? flat : a >= 1 ? c : mix2(b[o], c, a);
            }
          }
      },
      outline(c) {
        let was = b.slice();
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            let i = y * w + x;
            was[i] < 0 &&
              ((x && was[i - 1] >= 0) ||
                (x < w - 1 && was[i + 1] >= 0) ||
                (y && was[i - w] >= 0) ||
                (y < h - 1 && was[i + w] >= 0)) &&
              (b[i] = c);
          }
        return g;
      },
    };
  return g;
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export { canvas, hash, lit, mix2, clamp3, BAYER };

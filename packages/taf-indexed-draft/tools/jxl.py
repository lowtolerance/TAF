"""JPEG XL comparison: jxl.py FILE w h pal8|rgb24|rgb565 step. Sizes before base64. Needs imagecodecs."""
import sys, time, json, numpy as np, imagecodecs as ic
f, w, h, kind, step = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], int(sys.argv[5])
if kind == 'pal8':
    d = np.memmap(f, np.uint8, 'r').reshape(-1, 768 + w*h); get = lambda i: d[i,:768].reshape(256,3)[d[i,768:]].reshape(h,w,3)
else:
    d = np.memmap(f, np.uint8, 'r').reshape(-1, h, w, 3); get = lambda i: np.array(d[i])
R = {}
def add(k, img, **o):
    t = time.perf_counter(); z = ic.jpegxl_encode(np.ascontiguousarray(img), numthreads=1, **o); e = time.perf_counter()
    b = ic.jpegxl_decode(z, numthreads=1); g = time.perf_counter()
    if o.get('lossless'): assert np.array_equal(b, img)
    R.setdefault(k, []).append((len(z), 1e3*(e-t), 1e3*(g-e)))
for i in range(1, len(d), step):
    a, p = get(i), get(i-1)
    add('lossless e1', a, lossless=True, effort=1); add('lossless e4', a, lossless=True, effort=4)
    add('lossy d1 e3', a, distance=1.0, effort=3)
    add('lossy d3 e3', a, distance=3.0, effort=3)
    m = (a != p).any(2)
    if m.any():
        y = np.flatnonzero(m.any(1)); x = np.flatnonzero(m.any(0)); add('changed box, lossless e1', a[y[0]:y[-1]+1, x[0]:x[-1]+1], lossless=True, effort=1)
    else: R.setdefault('changed box, lossless e1', []).append((0,0,0))
print(f.split('/')[-1], json.dumps({k: dict(zip(('avg','enc_ms','dec_ms'), np.mean(v, 0).round(1).tolist())) for k, v in R.items()}, indent=1))

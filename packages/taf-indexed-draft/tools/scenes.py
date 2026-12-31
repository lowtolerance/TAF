"""Synthetic scenes at other sizes and depths, composited from Freedoom flats: scenes.py freedoom1.wad outdir"""
import struct, sys, numpy as np
wad = open(sys.argv[1],'rb').read(); out = sys.argv[2]
n, off = struct.unpack('<ii', wad[4:12]); L = [struct.unpack('<ii8s', wad[off+16*i:off+16*i+16]) for i in range(n)]
names = [l[2].rstrip(b'\0') for l in L]; pal = np.frombuffer(wad, np.uint8, 768, L[names.index(b'PLAYPAL')][0]).reshape(256,3)
a, b = names.index(b'F_START'), names.index(b'F_END')
flats = [np.frombuffer(wad, np.uint8, 4096, o).reshape(64,64) for o, s, _ in L[a:b] if s == 4096]
rng = np.random.default_rng(5)
def world(W, H): return np.vstack([np.hstack([flats[rng.integers(len(flats))] for _ in range(W)]) for _ in range(H)])
back, front, spr = world(40, 20), world(6, 1), [f[:48,:48] for f in flats[5:13]]
def frame(k, w, h):  # parallax: background 2 px, foreground strip 5 px, eight moving blocks, still status bar
    f = back[k//3:k//3+h, 2*k:2*k+w].copy()
    x = (5*k + np.arange(w)) % 384; f[h-120:h-56] = front[:, x]
    for i, s in enumerate(spr):
        X = int((w-48)*(.5+.5*np.sin(k*.05*(1+i*.2)+i))); Y = int((h-200)*(.5+.5*np.cos(k*.04+i*2))); f[Y:Y+48, X:X+48] = s
    f[h-40:] = np.tile(flats[2], (1, w//64+1))[:40, :w]; return f
for w, h in ((320,240),(640,480)):
    with open(f'{out}/scroll-{w}x{h}.pal8','wb') as o:
        for k in range(90): o.write(pal.tobytes()); o.write(frame(k, w, h).tobytes())
w, h = 640, 480; yy, xx = np.mgrid[:h,:w]
with open(f'{out}/scroll-640x480.rgb24','wb') as o, open(f'{out}/light-640x480.rgb24','wb') as q, open(f'{out}/scroll-640x480.rgb565','wb') as r:
    for k in range(90):
        c = pal[frame(k, w, h)]; o.write(c.tobytes()); r.write((c >> np.array([3,2,3], np.uint8)).tobytes())
        d = np.hypot(xx-320-200*np.sin(k*.05), yy-240); q.write((c*np.clip(1.15-d/420, .25, 1)[...,None]).astype(np.uint8).tobytes())

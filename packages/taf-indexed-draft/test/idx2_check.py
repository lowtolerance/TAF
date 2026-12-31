"""Independent decoder for the draft profile, written from SPEC.md rules rather than the C code.
usage: idx2_check.py frames.idx2   (u32 length, zlib frame, u32 crc32 of palette+pixels, repeated)"""
import struct, sys, zlib
class Dec:
    def __init__(s): s.ref = None
    def frame(s, z):
        d = zlib.decompressobj(); b = d.decompress(z); assert d.eof and not d.unused_data
        ver, fl, seq, fmt, w, h, tl, rz = struct.unpack('<BBBBHHBB', b[:10]); assert ver == 0x82 and not rz
        at = 10; key = fl & 1; n = 3 if fmt else 1; ts = 1 << tl
        if key: pal, prev = bytearray(768), None
        else:
            assert s.ref[:4] == (fmt, w, h, (seq - 1) & 255); pal, prev = bytearray(s.ref[4]), s.ref[5]
        if fl & 2:
            a, c = b[at], b[at+1] + 1; pal[3*a:3*(a+c)] = b[at+2:at+2+3*c]; at += 2 + 3*c
        img = prev
        if fl & 4:
            tw, th = -(-w // ts), -(-h // ts); modes = b[at:at+tw*th]; at += tw*th
            vec = {}
            for t, m in enumerate(modes):
                if m in (1, 2): vec[t] = struct.unpack('<hh', b[at:at+4]); at += 4
            res = b[at:]; cnt = len(res) // n; o = 0; img = bytearray(w*h*n)
            mods = [32, 64, 32] if fmt == 1 else [256]*3
            for y in range(h):
                for tx in range(tw):
                    t = (y // ts)*tw + tx; m = modes[t]; dx, dy = vec.get(t, (0, 0))
                    for x in range(tx*ts, min(w, tx*ts + ts)):
                        i = (y*w + x)*n; p = ((y+dy)*w + x+dx)*n
                        if m < 2: img[i:i+n] = prev[p:p+n]; continue
                        if n == 1:
                            r = res[o]
                            if m == 2:
                                q = prev[p]; r = q if r == 0 else r - 1 if r <= q else r
                            img[i] = r
                        else:
                            if m == 2: q = prev[p:p+3]
                            elif x > tx*ts: q = img[i-3:i]
                            elif y % ts: q = img[i-3*w:i-3*w+3]
                            else: q = b'\0\0\0'
                            r, g, bl = res[o], res[cnt+o], res[2*cnt+o]
                            if fmt == 2: r, bl = r + g, bl + g
                            for k, v in enumerate((r, g, bl)): img[i+k] = (q[k] + v) % mods[k]
                        o += 1
            assert o*n == len(res)
        else: assert at == len(b)
        s.ref = (fmt, w, h, seq, bytes(pal), bytes(img)); return bytes(pal), bytes(img), fmt
f = open(sys.argv[1], 'rb'); d = Dec(); n = 0
while (l := f.read(4)):
    p, i, fmt = d.frame(f.read(struct.unpack('<I', l)[0]))
    assert zlib.crc32(i, 0 if fmt else zlib.crc32(p)) == struct.unpack('<I', f.read(4))[0], n
    n += 1
print(sys.argv[1], n, 'frames match')

"""Best-effort Kitty encoder: smallest of full-area box, transparent patch, and motion copies + patch, per frame.
kitty.py scene.pal8 w h scene.idx2 out"""
import sys, struct, zlib, json, base64, numpy as np
src,W,H,idx,out=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4],sys.argv[5]
D=np.memmap(src,np.uint8,'r').reshape(-1,768+W*H)
def wrap(ctrl,payload):
    b=base64.b64encode(payload); o=[]; first=ctrl
    for i in range(0,len(b),4096):
        o.append(b'\x1b_G'+first+(b',' if first else b'')+b'q=1,m=%d;'%(i+4096<len(b))+b[i:i+4096]+b'\x1b\\'); first=b'a=f' if ctrl.startswith(b'a=f') else b''
    return b''.join(o)
def png(ix,pal,trans):
    h,w=ix.shape; ch=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
    raw=np.zeros((h,w+1),np.uint8); raw[:,1:]=ix
    return b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,3,0,0,0))+ch(b'PLTE',pal.tobytes())+(ch(b'tRNS',b'\0') if trans else b'')+ch(b'IDAT',zlib.compress(raw.tobytes(),1))+ch(b'IEND',b'')
def used(ix,pal,mask=None):
    v=ix if mask is None else ix[mask]; u=np.unique(v); off=0 if mask is None else 1
    if len(u)+off>256: return None
    lut=np.zeros(256,np.uint8); lut[u]=np.arange(off,off+len(u)); r=lut[ix]
    p=pal[u]
    if off: r=np.where(mask,r,0).astype(np.uint8); p=np.vstack([np.zeros((1,3),np.uint8),p])
    return png(r,p,off)
def bbox(m):
    y=np.flatnonzero(m.any(1)); x=np.flatnonzero(m.any(0)); return x[0],y[0],x[-1]+1,y[-1]+1
def patch(target,m,ix,pal,cur):
    """smallest update that fixes the pixels in m on frame `target`"""
    if not m.any(): return b''
    x0,y0,x1,y1=bbox(m); s=np.s_[y0:y1,x0:x1]; pos=b'a=f,i=1,r=%d'%target+(b',x=%d'%x0 if x0 else b'')+(b',y=%d'%y0 if y0 else b'')
    c=[]; p=used(ix[s],pal); c.append(wrap(pos+b',f=100',p))
    p=used(ix[s],pal,m[s])
    if p: c.append(wrap(pos+b',f=100',p))
    else:
        a=np.zeros((y1-y0,x1-x0,4),np.uint8); a[...,:3]=pal[ix[s]]; a[...,3]=255; a[~m[s]]=0
        c.append(wrap(pos+b',f=32,o=z,s=%d,v=%d'%(x1-x0,y1-y0),zlib.compress(a.tobytes(),1)))
    return min(c,key=len)
def vectors(z):
    b=zlib.decompress(z); fl=b[1]; at=10; ts=1<<b[8]
    if fl&2: at+=2+3*(b[11]+1)
    if not fl&4 or fl&1: return None
    tw,th=-(-W//ts),-(-H//ts); m=np.frombuffer(b,np.uint8,tw*th,at).reshape(th,tw); v=np.zeros((th,tw,2),int); k=(m==1)|(m==2)
    v[k]=np.frombuffer(b,'<i2',2*k.sum(),at+tw*th).reshape(-1,2); return ts,v
def rects(ts,v):
    th,tw=v.shape[:2]; done=(v==0).all(2); r=[]
    for y in range(th):
        for x in range(tw):
            if done[y,x]: continue
            q=v[y,x]; same=lambda a,b:(v[a,b]==q).all(-1)&~done[a,b]
            x1=x+1
            while x1<tw and same(y,x1): x1+=1
            y1=y+1
            while y1<th and same(y1,np.s_[x:x1]).all(): y1+=1
            done[y:y1,x:x1]=True; r.append((x*ts,y*ts,min(W,x1*ts),min(H,y1*ts),*map(int,q)))
    return r
f=open(idx,'rb'); o=open(out,'wb'); cur=None; shown=1; tot=[]; mine=[]; kinds={}; n=0
frame=lambda p:len(wrap(b'a=T,i=1,C=1,f=1002,o=z,s=%d,v=%d,c=64,r=24'%(W,H),p))
while (l:=f.read(4)):
    z=f.read(struct.unpack('<I',l)[0]); f.read(4); pal=np.array(D[n,:768]).reshape(256,3); ix=np.array(D[n,768:]).reshape(H,W); rgb=pal[ix]
    if n==0:
        w=wrap(b'a=T,i=1,C=1,f=100,c=64,r=24',used(ix,pal))+wrap(b'a=f,i=1,c=1,f=24,s=1,v=1,X=1',rgb[0,0].tobytes()); kind='key'
    else:
        best=[(patch(shown,(rgb!=cur).any(2),ix,pal,cur),'in-place patch',shown)]
        mv=vectors(z)
        if mv:
            R=rects(*mv); gain=[]; eq=(rgb==cur).all(2)
            for x0,y0,x1,y1,dx,dy in R:
                src_=cur[y0+dy:y1+dy,x0+dx:x1+dx]; gain.append(int((rgb[y0:y1,x0:x1]==src_).all(2).sum()-eq[y0:y1,x0:x1].sum()))
            t=3-shown
            for T in (60,120,250,1000):
                base=cur.copy(); cmd=[b'\x1b_Ga=c,i=1,r=%d,c=%d,C=1,q=1\x1b\\'%(shown,t)]
                for (x0,y0,x1,y1,dx,dy),g in zip(R,gain):
                    if g<T: continue
                    base[y0:y1,x0:x1]=cur[y0+dy:y1+dy,x0+dx:x1+dx]
                    cmd.append(b'\x1b_Ga=c,i=1,r=%d,c=%d,C=1,q=1,w=%d,h=%d,X=%d,Y=%d,x=%d,y=%d\x1b\\'%(shown,t,x1-x0,y1-y0,x0+dx,y0+dy,x0,y0))
                if len(cmd)==1: break
                best.append((b''.join(cmd)+patch(t,(rgb!=base).any(2),ix,pal,base)+b'\x1b_Ga=a,i=1,c=%d,q=1\x1b\\'%t,'motion copies',t))
        w,kind,shown=min(best,key=lambda a:len(a[0])); tot.append(len(w)); mine.append(frame(z)); kinds[kind]=kinds.get(kind,0)+1
        ctl=w.count(b'a=c')
    o.write(struct.pack('<II',len(w),shown)+w+rgb.tobytes()); cur=rgb; n+=1
print(json.dumps(dict(scene=src.split('/')[-1],frames=n,kitty_KB=round(np.mean(tot)/1024,2),idx2_KB=round(np.mean(mine)/1024,2),ratio=round(np.sum(tot)/np.sum(mine),2),used=kinds)))

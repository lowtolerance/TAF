"""Best-effort SyncTERM encoder from the published CTerm spec, checked by replaying the commands on a model screen.
syncterm.py scene.pal8 w h scene.idx2 step effort"""
import sys,re,json,struct,base64,numpy as np,imagecodecs as ic
exec(open(__file__.replace('syncterm.py','kitty.py')).read().split("f=open(idx,'rb')")[0].replace("sys.argv[5]","'x'").split('def patch')[0])
exec('def vectors'+open(__file__.replace('syncterm.py','kitty.py')).read().split('def vectors')[1].split("f=open(idx,'rb')")[0])
step,effort=int(sys.argv[5]),int(sys.argv[6])
P=lambda s:b'\x1b_SyncTERM:'+s+b'\x1b\\'
jx=lambda a:ic.jpegxl_encode(np.ascontiguousarray(a),lossless=True,effort=effort,numthreads=1)
def draw(a,x,y,extra=b''):
    return P(b'C;DrawJXLBlob;'+(b'DX=%d;'%x if x else b'')+(b'DY=%d;'%y if y else b'')+extra+base64.b64encode(jx(a)))
def boxes(m,ts):
    th,tw=-(-H//ts),-(-W//ts); pad=np.zeros((th*ts,tw*ts),bool); pad[:H,:W]=m; g=pad.reshape(th,ts,tw,ts).any((1,3)); r=[]
    for y in range(th):
        for x in range(tw):
            if not g[y,x]: continue
            x1=x+1
            while x1<tw and g[y,x1]: x1+=1
            y1=y+1
            while y1<th and g[y1,x:x1].all(): y1+=1
            g[y:y1,x:x1]=False; s=m[y*ts:min(H,y1*ts),x*ts:min(W,x1*ts)]; a,b,c,d=bbox(s); r.append((x*ts+a,y*ts+b,x*ts+c,y*ts+d))
    return r
def fix(rgb,m):
    if not m.any(): return b'',''
    x0,y0,x1,y1=bbox(m); c=[(draw(rgb[y0:y1,x0:x1],x0,y0),'one box')]
    for ts in (16,32,64):
        B=boxes(m,ts)
        if 1<len(B)<=40: c.append((b''.join(draw(rgb[b:d,a:c_],a,b) for a,b,c_,d in B),'boxes'))
    s=np.where(m[y0:y1,x0:x1,None],rgb[y0:y1,x0:x1],0); bits=np.packbits(m[y0:y1,x0:x1].ravel()).tobytes()
    c.append((draw(s,x0,y0,b'MW=%d;MH=%d;MASK='%(x1-x0,y1-y0)+base64.b64encode(bits)+b';'),'mask'))
    return min(c,key=lambda a:len(a[0]))
def replay(screen,w,buf=[None]):
    for m in re.finditer(rb'\x1b_SyncTERM:([^\x1b]*)\x1b\\',w):
        p=m[1].decode().split(';'); k=dict(a.split('=',1) for a in p[2:] if re.match(r'^[A-Z]+=',a)); g=lambda n,d=0:int(k.get(n,d))
        if p[1]=='Copy': buf[0]=screen.copy()
        elif p[1]=='Paste': screen[g('DY'):g('DY')+g('SH'),g('DX'):g('DX')+g('SW')]=buf[0][g('SY'):g('SY')+g('SH'),g('SX'):g('SX')+g('SW')]
        else:
            a=ic.jpegxl_decode(base64.b64decode(p[-1])); h,w_=a.shape[:2]; t=screen[g('DY'):g('DY')+h,g('DX'):g('DX')+w_]
            if 'MASK' in k: b=np.unpackbits(np.frombuffer(base64.b64decode(k['MASK']),np.uint8))[:h*w_].reshape(h,w_).astype(bool); t[b]=a[b]
            else: t[:]=a
    return screen
f=open(idx,'rb'); cur=None; tot=[]; mine=[]; used_={}; n=0
frame=lambda p:len(wrap(b'a=T,i=1,C=1,f=1002,o=z,s=%d,v=%d,c=64,r=24'%(W,H),p))
while (l:=f.read(4)):
    z=f.read(struct.unpack('<I',l)[0]); f.read(4); rgb=D[n,:768].reshape(256,3)[D[n,768:]].reshape(H,W,3)
    if n and n%step==0:
        best=[fix(rgb,(rgb!=cur).any(2))]; mv=vectors(z)
        if mv:
            R=rects(*mv); eq=(rgb==cur).all(2)
            G=[int((rgb[b:d,a:c]==cur[b+dy:d+dy,a+dx:c+dx]).all(2).sum()-eq[b:d,a:c].sum()) for a,b,c,d,dx,dy in R]
            for T in (120,400,1500):
                base=cur.copy(); cmd=[P(b'P;Copy')]
                for (a,b,c,d,dx,dy),g in zip(R,G):
                    if g>=T: base[b:d,a:c]=cur[b+dy:d+dy,a+dx:c+dx]; cmd.append(P(b'P;Paste;SX=%d;SY=%d;SW=%d;SH=%d;DX=%d;DY=%d'%(a+dx,b+dy,c-a,d-b,a,b)))
                if len(cmd)==1: break
                w,k=fix(rgb,(rgb!=base).any(2)); best.append((b''.join(cmd)+w,'motion + '+k))
        w,k=min(best,key=lambda a:len(a[0])); assert np.array_equal(replay(cur.copy(),w),rgb),n
        tot.append(len(w)); mine.append(frame(z)); used_[k]=used_.get(k,0)+1
    cur=rgb; n+=1
print(json.dumps(dict(scene=src.split('/')[-1],effort=effort,frames=len(tot),syncterm_KB=round(np.mean(tot)/1024,2),idx2_KB=round(np.mean(mine)/1024,2),ratio=round(sum(tot)/sum(mine),2),used=used_)))

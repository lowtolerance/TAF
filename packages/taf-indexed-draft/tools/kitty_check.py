"""Replay kitty.py output in the real engine: kitty +launch kitty_check.py stream w h"""
import sys, struct
from kitty.fast_data_types import Screen, set_options
from kitty.options.types import defaults
set_options(defaults)
class CB:
    out=b''
    def write(s,d): s.out+=bytes(d) if not isinstance(d,str) else d.encode()
    def __getattr__(s,n): return lambda *a,**k:None
def pb(s,d):
    d=memoryview(d)
    while d:
        t=s.test_create_write_buffer(); k=s.test_commit_write_buffer(d,t); d=d[k:]; s.test_parse_written_data()
c=CB(); s=Screen(c,30,80,0,10,20,0,c); W,H=int(sys.argv[2]),int(sys.argv[3]); f=open(sys.argv[1],'rb'); n=bad=0
while (h:=f.read(8)):
    l,sh=struct.unpack('<II',h); pb(s,f.read(l)); want=f.read(W*H*3); im=s.grman.image_for_client_id(1)
    d=im['data'] if sh==1 else im['extra_frames'][0]['data']
    if len(d)==W*H*4: q=bytearray(W*H*3); q[0::3],q[1::3],q[2::3]=d[0::4],d[1::4],d[2::4]; d=bytes(q)
    bad+=bytes(d)!=want or im['current_frame_index']!=sh-1; n+=1
print('   real Kitty 0.51.1:',n,'frames,',bad,'wrong, errors:',c.out[:200])

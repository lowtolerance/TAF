"""Add a drawing recorder to a saved copy of the Highball page: hb.html in, hbrec.html out, in the current folder."""
s=open('hb.html').read()
def r(a,b,n=1):
    global s
    assert s.count(a)==n,(a,s.count(a)); s=s.replace(a,b)
r('(g=canvas(w,h,0),pixels=new Uint16Array(w*h),skyKey="",cut=!0)','(g=__R(canvas(w,h,0),0),pixels=new Uint16Array(w*h),skyKey="",cut=!0)')
r('pad=canvas(56,56),chain','pad=__R(canvas(56,56),1),chain')
r('pad.b.fill(-1);','pad.b.fill(-1);__O("clear");')
r('let jx=calm?0','__B();let jx=calm?0')
r('b.set(sky.b),L.dust','b.set(sky.b),__O("img",__A(sky)),L.dust')
r('for(let j=Math.max(0,Y(198));j<h;j++)b.fill(','__O("cam",cx,cy);__O("grad",Y(198),L.mid,L.near,18);for(let j=Math.max(0,Y(198));j<h;j++)b.fill(')
r('for(let j=Math.max(0,-y0);j<q2.h&&','__O("layer",__A(q2),off,y0);for(let j=Math.max(0,-y0);j<q2.h&&')
r('let below=y0+q2.h;if(below<h)','let below=y0+q2.h;if(below<h&&speed>.3)__O("grad",below,L.near,L.ground,20);if(below<h)')
r('for(let y=Math.max(0,Y(226));y<h;y++){let v=y+cy;','__O("ground",tr.s,tr.v>5?3:1,L.ground,L.near,L.rim);for(let y=Math.max(0,Y(226));y<h;y++){let v=y+cy;')
r('let q=set.g;for(','let q=set.g;__O("world",__A(q));for(')
r('let x=w+40-u;for(let i=0;i<22','let x=w+40-u;__O("beam",x,L.near);for(let i=0;i<22')
r('let k=Math.min(.7,flash);for(','let k=Math.min(.7,flash);__O("wash",level.theme==="storm"?14676479:16773856,k);for(')
r('function iris(k,x,y){','function iris(k,x,y){__O("iris",k,x,y);')
r('return{width:w,height:h,pixels}}let porterGhost','__D(w,h,pixels);return{width:w,height:h,pixels}}let porterGhost')
hook='''<script>(()=>{const ids=new Map,assets=[],pads=new Set;let ops=[];window.FR=[];window.AS=assets;window.rec=false;
window.__O=(...a)=>{ops.push(a)};window.__B=()=>{ops=[]};
window.__A=q=>{if(!ids.has(q.b)){ids.set(q.b,assets.length);assets.push({w:q.w,h:q.h,b:q.b.slice()})}return ids.get(q.b)};
window.__R=(g,t)=>{const o={w:g.w,h:g.h,b:g.b};if(t)pads.add(g.b);const p=t?"p_":"";
for(const n of["px","rect","disc","glow","line"])o[n]=(...a)=>{ops.push([p+n,...a]);g[n](...a)};
o.poly=(q,c,a=1)=>{ops.push([p+"poly",c,a,...q.flat()]);g.poly(q,c,a)};o.outline=c=>{ops.push([p+"outline",c]);g.outline(c);return o};
o.stamp=(s,x,y,e={})=>{ops.push([p+"stamp",pads.has(s.b)?-1:__A(s),x,y,e.flip?1:0,e.sx??1,e.sy??1,e.turn??0,e.flat??-1,e.a??1]);g.stamp(s,x,y,e)};return o};
window.__D=(w,h,px)=>{if(window.rec)FR.push({w,h,ops,px:px.slice()})}})()</script>'''
s=s.replace('<style>',hook+'<style>',1); open('hbrec.html','w').write(s)

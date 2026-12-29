import {createElement as h,createSurface,presentationTier,runView} from '@lowtolerance/taf';
import {createScene,createViewport3D,sampleCamera} from '@lowtolerance/taf/3d';

const colors=[0x39ffd6,0xff7372,0xffc349,0xa388ff,0xf3f3ec];
const initial=()=>[
  {x:-2,y:1,z:6,scale:1,color:0},
  {x:0,y:1.5,z:8,scale:1.5,color:1},
  {x:2,y:.75,z:5,scale:.75,color:2},
];
const keys=[{t:0,x:-3,y:2.5,yaw:.42},{t:5,x:0,y:1.6},{t:10,x:3,y:1.2,yaw:-.44}];
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const breaks={rgb:{client:{color:'truecolor'}},indexed:{client:{color:256}},plain:{client:{plain:true}}};

// Rebuild from a short editable list. The studio stepper can always reproduce
// a scene by replaying input. No caller data or file writes are involved.
export function stage(items,selected) {
  const scene=createScene({ambient:.47,far:22,fogStart:7,fog:0x151428});
  scene.box(0,-.11,8,20,.2,24,0x7793ad);
  for(let i=-8;i<=8;i++){
    scene.box(i,0,8,.025,.01,20,0x273153);
    scene.box(0,0,8+i,19,.01,.025,0x273153);
  }
  items.forEach(({x,y,z,color,scale},index)=>{
    const obj=scene.group({x,y,z,scale});
    obj.box(0,0,0,1.2,2,1.2,colors[color]);
    obj.box(0,.77,0,1.22,.11,1.22,{color:colors[color],emissive:1});
    if(index===selected) obj.box(0,1.14,0,.38,.1,.38,{color:0xffffff,emissive:1});
    obj.light(0,-.25,-1,colors[color],3.1,1.7);
  });
  return scene;
}

export default function workshop(ui) {
  let items=initial(),i=0,t=5,help=false,cache;
  const history=[];
  function change(fn) {
    history.push({items:structuredClone(items),i,t});
    if(history.length>40) history.shift();
    fn(items[i]);
  }
  function content({cols:w,rows:hgt,active},encoding) {
    if(w<36||hgt<10) return h('text',{},'Resize to 36x10. Q exits.');
    const cols=Math.min(w,240),rows=Math.min(100,hgt-4);
    const tier=presentationTier({encoding,color:active.includes('rgb')?'truecolor':active.includes('indexed')?256:16});
    const {x,y,z,scale,color}=items[i];
    const title='Scene workshop   '+(i+1)+'/'+items.length+'   Shot '+t+'/10';
    const stats='X '+x+'  Y '+y+'  Z '+z+'  Size '+scale+'  Ink '+(color+1);
    if(!cache || cache.cols!==cols || cache.rows!==rows || cache.tier!==tier)
      cache={cols,rows,tier,view:createViewport3D({tier,cols,rows}),frame:createSurface(cols,rows)};
    const {frame,view}=cache;
    const description='Selected column '+(i+1)+' of '+items.length+'. '+stats;
    const plain=active.includes('plain');
    if(!plain) view.render(stage(items,i),sampleCamera(keys,t)).paint(frame);
    const hints=help ? ['N add   X remove   U undo   R reset','C color   + - size   W S height']
      : ['Enter select   Arrows move   H help','[ ] camera   C color   Q exit'];
    return h('layer',{w,h:hgt},
      h('text',{y:0,fg:14},title),
      plain?h('text',{y:2},description):h('surface',{id:'stage',y:1,w:cols,h:rows,frame,describe:()=>description}),
      h('text',{y:rows+1,fg:11},stats),
      h('text',{y:rows+2,fg:15},hints[0]),
      h('text',{y:rows+3,fg:7},hints[1]));
  }
  return runView(ui,()=>h('container',{breakpoints:breaks},content),{
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      // Edits are discrete seeks. Discard the previous frame's palette hysteresis.
      cache=undefined;
      if(ch==='q'||key.name==='escape') return ctx.exit(structuredClone(items));
      if(ch==='h') help=!help;
      if(key.name==='enter') i=(i+1)%items.length;
      if(ch==='u'&&history.length) ({items,i,t}=history.pop());
      if(ch==='r') change(()=>{items=initial();i=0;t=5;});
      if(ch==='n'&&items.length<12) change(o=>{
        items.push({...o,x:o.x>=3?o.x-1.5:o.x+1.5,color:(o.color+1)%colors.length});
        i=items.length-1;
      });
      if(ch==='x'&&items.length>1) change(()=>{items.splice(i,1);i%=items.length;});
      if(ch==='c') change(o=>o.color=(o.color+1)%colors.length);
      if(ch==='['||ch===']') t=clamp(t+(ch==='['?-1:1),0,10);
      const delta={left:['x',-.5],right:['x',.5],up:['z',.5],down:['z',-.5],
        w:['y',.25],s:['y',-.25],'+':['scale',.25],'-':['scale',-.25]}[ch??key.name];
      if(delta) change(o=>{
        const [field,d]=delta;
        const [lo,hi]={x:[-4,4],y:[o.scale,4],z:[3,11],scale:[.25,2]}[field];
        const offset=o.y-o.scale;
        o[field]=clamp(o[field]+d,lo,hi);
        if(field==='scale') o.y=Math.min(4,offset+o.scale);
      });
    }
  });
}

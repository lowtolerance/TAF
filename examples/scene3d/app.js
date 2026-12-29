import {createElement as h,createSurface,presentationTier,runView} from '@lowtolerance/taf';
import {createScene,createViewport3D,sampleCamera} from '@lowtolerance/taf/3d';

// Start with legal terminal inks. Richer tiers refine the same surfaces.
const colors=[
  [[6,14,4],[30,86,24],[0x0b9390,0x39ffd6,0x133454]],
  [[1,9,5],[161,210,89],[0xc12e50,0xff7372,0x631743]],
  [[3,11,1],[172,228,130],[0xdc842a,0xffdf64,0x953625]],
  [[5,13,4],[92,177,54],[0x6839bb,0xdf88ff,0x38266b]],
  [[7,15,8],[250,231,60],[0xbdb9ce,0xf3f3ec,0x555979]],
];
const tiers=['ansi16','indexed256','truecolor'];
const names=['ANSI 16','Indexed 256','Truecolor'];
const initial=()=>[
  {x:-2,y:1,z:6,scale:1,color:0},
  {x:0,y:1.5,z:8,scale:1.5,color:1},
  {x:2,y:.75,z:5,scale:.75,color:2},
];
const keys=[{t:0,x:-3,y:2.5,yaw:.42},{t:5,x:0,y:1.6},{t:10,x:3,y:1.2,yaw:-.44}];
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const breaks={rgb:{client:{color:'truecolor'}},indexed:{client:{color:256}},plain:{client:{plain:true}}};

function lacquer(index,inlay) {
  const [ansi16,indexed256,truecolor]=colors[index].map(([base,light,shade])=>({
    base,light,shade,edge:light,...(inlay && {pattern:['     ',' ┌─┐ ',' │ │ ',' └─┘ ','     '],ink:light}),
  }));
  return {ansi16,indexed256,truecolor,color:truecolor.base};
}
function solid(ansi,index,rgb) {
  return {ansi16:{base:ansi},indexed256:{base:index},truecolor:{base:rgb},color:rgb,emissive:1};
}

// The skyline and the slatted sun are world geometry. Their parallax follows
// the camera when scrubbing, including in the two synchronized preview panes.
function skyline(s) {
  const sky=solid(0,17,0x120f2a), dusk=solid(4,54,0x33235f);
  const violet=solid(5,127,0x912966), dark=solid(0,16,0x0b1024);
  const rays=[solid(15,230,0xfff0b7),solid(11,221,0xffc352),
    solid(9,209,0xfe8444),solid(13,198,0xed3982)];
  s.box(0,8,20,66,20,.1,sky);
  s.box(0,4,19,65,4,.1,dusk);
  s.box(0,2.4,18,64,2.9,.1,violet);
  for(let k=0;k<10;k++){
    const v=(k-4.5)/5, w=6*Math.sqrt(1-v*v);
    s.box(5,6-v*3,16,w,k<4?.61:.42-(k-4)*.03,.04,rays[Math.floor(k*.4)]);
  }
  for(let i=-15;i<=15;i++){
    const h=1.6+((i+15)*7%11)*.2;
    s.box(i,h/2,14.7,.98,h,.25,dark);
    if(i%3===0) s.box(i,h+.32,14.7,.11,.64,.1,dark);
    if(i%2) s.box(i,h-.48,14.55,.42,.3,.05,violet);
  }
  s.box(0,-.11,8,24,.2,24,solid(0,17,0x0c1331));
  const line=solid(4,61,0x464689);
  for(let i=-8;i<=8;i++) s.box(i*1.5,0,8,.11,.01,20,line);
  for(const z of [2,2.6,3.5,5,7.5,11,13.5]) s.box(0,.01,z,24,.02,.19,line);
  for(const side of [-1,1]) s.box(side*5.4,.09,8,.16,.18,20,rays[3]);
}

// The studio stepper can reproduce all changes by replaying input.
export function stage(items,selected) {
  const scene=createScene({ambient:.28,far:44,fogStart:22,fog:0x151428});
  skyline(scene);
  items.forEach(({x,y,z,color,scale,inlay},index)=>{
    const obj=scene.group({x,y,z,scale,yaw:.54});
    const [classic,indexed,rgb]=colors[color];
    const rim=solid(classic[1],indexed[1],rgb[1]);
    obj.box(0,0,0,1.2,2,1.2,lacquer(color,inlay));
    obj.box(0,.81,0,1.25,.22,1.25,rim);
    obj.box(0,-.86,0,1.26,.14,1.26,rim);
    if(index===selected) obj.box(0,1.18,0,.65,.16,.38,solid(15,231,0xffffff));
    obj.light(-.48,.2,-1.6,rgb[1],3.1,.73);
  });
  return scene;
}

export default function workshop(ui) {
  let items=initial(),i=0,t=5,help=false,level=0,compare=false,max=0;
  const history=[];
  function change(fn) {
    history.push({items:structuredClone(items),i,t});
    if(history.length>40) history.shift();
    fn(items[i]);
  }
  function content({cols:w,rows:hgt,active},encoding) {
    if(w<36||hgt<10) return h('text',{},'Resize to 36x10. Q exits.');
    const cols=Math.min(w,240),rows=Math.min(100,hgt-4);
    const plain=active.includes('plain');
    const allowed=presentationTier({encoding,plain,color:active.includes('rgb')?'truecolor':active.includes('indexed')?256:16});
    max=tiers.indexOf(allowed);
    const selected=Math.min(level,max);
    const split=compare && cols>=80 && selected>0;
    const width=split?Math.floor((cols-1)/2):cols;
    const {x,y,z,scale,color,inlay}=items[i];
    const title=(cols<40?'Workshop':'Scene workshop')+'   '+(i+1)+'/'+items.length+'   Shot '+t+'/10';
    const stats=['X '+x,'Y '+y,'Z '+z,'Size '+scale,'Ink '+(color+1)+(inlay?' *':'')].join(cols<40?' ':'  ');
    const description='Selected column '+(i+1)+' of '+items.length+'. '+stats;
    const tag=split?'ANSI 16  /  '+names[selected]:names[selected];
    const badge=cols>=title.length+tag.length+2?tag:['16','256','RGB'][selected];

    // Each still is independent. Editing then undoing must reproduce the
    // exact original cells, including every edge of the column.
    const scene=plain?null:stage(items,i);
    const pose=sampleCamera(keys,t);
    function pane(level,x,id) {
      const frame=createSurface(width,rows);
      const view=createViewport3D({tier:tiers[level],cols:width,rows});
      view.render(scene,pose).paint(frame);
      return h('surface',{id,x,y:1,w:width,h:rows,frame,describe:()=>names[level]+'. '+description});
    }
    const hints=help ? ['N add   X remove   U undo   R reset','B inlay  +/- size  WS lift  H back']
      : ['Enter select   Arrows move   H help','[ ] shot  C ink  '+(max?'T tier  ':'')+'Q exit'];
    if(max&&cols>=80) hints[1]+='    V compare';
    return h('layer',{w,h:hgt},
      h('text',{y:0,fg:14},title),
      h('text',{y:0,x:cols-badge.length,fg:11},badge),
      plain?h('text',{y:2},description):pane(selected,split?cols-width:0,'stage'),
      split&&pane(0,0,'baseline'),
      h('text',{y:rows+1,fg:11},stats),
      h('text',{y:rows+2,fg:15},hints[0]),
      h('text',{y:rows+3,fg:7},hints[1]));
  }
  return runView(ui,()=>h('container',{breakpoints:breaks},content),{
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      if(ch==='q'||key.name==='escape') return ctx.exit(structuredClone(items));
      if(ch==='h') help=!help;
      if(ch==='t'&&max){
        if(ctx.cols<80) compare=false;
        level=compare?level%max+1:(level+1)%(max+1);
      }
      if(ch==='v'&&ctx.cols>=80&&max){
        compare=!compare;
        if(compare&&!level) level=max;
      }
      if(key.name==='enter') i=(i+1)%items.length;
      if(ch==='u'&&history.length) ({items,i,t}=history.pop());
      if(ch==='r') change(()=>{items=initial();i=0;t=5;});
      if(ch==='n'&&items.length<12) change(o=>{
        items.push({...o,x:o.x>=3?o.x-1.5:o.x+1.5,color:(o.color+1)%colors.length});
        i=items.length-1;
      });
      if(ch==='x'&&items.length>1) change(()=>{items.splice(i,1);i%=items.length;});
      if(ch==='b') change(o=>o.inlay=!o.inlay);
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

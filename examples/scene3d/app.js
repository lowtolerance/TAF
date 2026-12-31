import {createElement as h,createSurface,Bitmap,presentationTier,presentationTiers,runView} from '@lowtolerance/taf';
import {tierGrid} from '@lowtolerance/taf/ui/tier-grid';
import {createScene,createViewport3D,sampleCamera} from '@lowtolerance/taf/3d';

// Start with legal terminal inks. Richer tiers refine the same surfaces.
const colors=[
  [[6,14,4],[30,86,24],[0x0b9390,0x39ffd6,0x133454]],
  [[1,9,5],[161,210,89],[0xc12e50,0xff7372,0x631743]],
  [[3,11,1],[172,228,130],[0xdc842a,0xffdf64,0x953625]],
  [[5,13,4],[92,177,54],[0x6839bb,0xdf88ff,0x38266b]],
  [[7,15,8],[250,231,60],[0xbdb9ce,0xf3f3ec,0x555979]],
];
const tiers=['ansi16','indexed256','truecolor','graphics'];
const names=['ANSI 16','Indexed 256','Truecolor','Pixels'];
const lights=[
  {name:'Dusk',ambient:.28,intensity:.73},
  {name:'Day',ambient:.83,intensity:.35},
  {name:'Night',ambient:.08,intensity:1.5},
];
const initial=()=>[
  {x:-2,y:1,z:6,scale:1,color:0},
  {x:0,y:1.5,z:8,scale:1.5,color:1},
  {x:2,y:.75,z:5,scale:.75,color:2},
];
const keys=[{t:0,x:-3,y:2.5,yaw:.42},{t:5,x:0,y:1.6},{t:10,x:3,y:1.2,yaw:-.44}];
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));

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
export function stage(items,selected,light=0,backdrop) {
  const {ambient,intensity}=lights[light];
  const scene=createScene({ambient,far:44,fogStart:22,fog:0x151428});
  if(backdrop) scene.children.push(...backdrop.children);
  else skyline(scene);
  items.forEach(({x,y,z,color,scale,inlay},index)=>{
    const obj=scene.group({x,y,z,scale,yaw:.54});
    const [classic,indexed,rgb]=colors[color];
    const rim=solid(classic[1],indexed[1],rgb[1]);
    obj.box(0,0,0,1.2,2,1.2,lacquer(color,inlay));
    obj.box(0,.81,0,1.25,.22,1.25,rim);
    obj.box(0,-.86,0,1.26,.14,1.26,rim);
    if(index===selected) obj.box(0,1.18,0,.65,.16,.38,solid(15,231,0xffffff));
    obj.light(-.48,.2,-1.6,rgb[1],3.1,intensity);
  });
  return scene;
}

// Keep only the panes in the current layout. A dropped grant or a collapsed
// layout releases the old image, even if the next key just toggles the HUD.
function previews({reuse=true,viewport=createViewport3D}) {
  let panes=new Map(),backdrop,model,shot,pose;
  return function draw(items,i,light,t,layout,description) {
    const previous=panes;
    panes=new Map();
    if(!layout.length) return [];
    // Edits replace the item array. Camera scrubbing only changes projection.
    if(!reuse || !model || model.items!==items || model.i!==i || model.light!==light) {
      if(reuse && !backdrop) {
        backdrop=createScene();
        skyline(backdrop);
      }
      model={items,i,light,scene:stage(items,i,light,backdrop)};
    }
    if(!reuse || shot!==t) {
      pose=sampleCamera(keys,t);
      shot=t;
    }
    return layout.map(({id,tier,x,y,w,h:rows})=>{
      const pixels=tier==='graphics';
      let pane=reuse && previous.get(id);
      if(!pane || pane.tier!==tier || pane.w!==w || pane.rows!==rows) {
        // Integer supersampling keeps the exact cell camera aspect in pixels.
        const scale=Math.min(6,Math.floor(480/w),Math.floor(400/(rows*2)));
        const width=w*scale,height=2*rows*scale;
        const view=viewport({tier,cols:w,rows,width,height});
        const frame=pixels?{width,height,pixels:new Uint16Array(width*height)}:createSurface(w,rows);
        pane={tier,w,rows,view,frame};
      }
      if(pane.model!==model || pane.t!==t) {
        const image=pane.view.render(model.scene,pose);
        if(pixels) {
          const {rgba}=image,{pixels:out}=pane.frame;
          for(let j=0,k=0;j<out.length;j++,k+=4)
            out[j]=(rgba[k]>>3)<<11 | (rgba[k+1]>>2)<<5 | rgba[k+2]>>3;
        } else image.paint(pane.frame);
        pane.model=model;
        pane.t=t;
      }
      panes.set(id,pane);
      return h(pixels?Bitmap:'surface',{id,x,y,w,h:rows,frame:pane.frame,
        describe:()=>names[tiers.indexOf(tier)]+'. '+description});
    });
  };
}

// A regional pixel view can coexist with the native editor controls only on
// a host that grants web regions. A terminal bitmap grant is full-screen.
function choices(caps) {
  const available=presentationTiers(caps,caps.graphicsMode==='web'?'web':'text');
  return {max:tiers.indexOf(presentationTier(caps)),pixels:available.includes('graphics')};
}

export default function workshop(ui,options={}) {
  let items=initial(),i=0,t=5,light=0,help=false,level=0,mode='single';
  const draw=previews(options),history=[];
  function change(fn) {
    history.push({items,i,t,light});
    if(history.length>40) history.shift();
    items=structuredClone(items);
    fn(items[i]);
  }
  function content({cols:w,rows:hgt}) {
    if(w<36||hgt<10) {
      draw(items,i,light,t,[]);
      return h('text',{},'Resize to 36x10. Q exits.');
    }
    const cols=Math.min(w,240),rows=Math.min(100,hgt-4);
    const caps=ui.capabilities,{plain}=caps;
    const {max,pixels}=choices(caps);
    const canCompare=max>0 && cols>=80,canGrid=canCompare && hgt>=18;
    const grid=mode==='grid' && canGrid;
    const split=mode==='split' && canCompare;
    const selected=mode==='pixels'?(pixels?3:max):Math.min(level,max);
    const {x,y,z,scale,color,inlay}=items[i];
    const title=(cols<40?'Workshop':'Scene workshop')+'   '+(i+1)+'/'+items.length+'   Shot '+t+'/10';
    const stats=['X '+x,'Y '+y,'Z '+z,'Size '+scale,'Ink '+(color+1)+(inlay?' *':'')].join(cols<40?' ':'  ');
    const description='Selected column '+(i+1)+' of '+items.length+'. '+stats+'. Shot '+t+'/10. '+lights[light].name+'.';
    const tag=grid?'All views':split?'ANSI 16  /  '+names[selected]:names[selected];
    const badge=cols>=title.length+tag.length+2?tag:['16','256','RGB','PIX'][selected];
    const layout=[],labels=[];
    if(grid) {
      const panels=tierGrid(caps,{y:1,w:cols,h:rows});
      panels.forEach(panel=>{
        const {tier,x,y,w}=panel,n=tiers.indexOf(tier);
        labels.push(h('text',{x,y:y-1,w,h:1,fg:n?15:0,bg:[6,4,5,1][n]},
          (' '+names[n]+'   Shot '+t+'/10').padEnd(w)));
        layout.push({id:tier,...panel});
      });
      if(panels.length===3) {
        const x=panels[1].x+1,y=panels[2].y-1;
        labels.push(h('text',{x,y,fg:7},'3 views available'),
          h('text',{x,y:y+2,fg:14},'Same camera and lighting'),
          h('text',{x,y:y+3,fg:15},'[ ] shot   L light   A return'));
      }
    } else if(!plain) {
      const width=split?Math.floor((cols-1)/2):cols;
      layout.push({id:'stage',tier:tiers[selected],x:cols-width,y:1,w:width,h:rows});
      if(split) layout.push({id:'baseline',tier:tiers[0],x:0,y:1,w:width,h:rows});
    }
    const hints=help ? ['N add   X remove   U undo   R reset','B inlay  +/- size  WS lift  H back']
      : ['Enter select   Arrows move   H help','[ ] shot  C ink  '+(max?'T tier  ':'')+'Q exit'];
    if(canCompare) hints[1]+='    V compare';
    if(canGrid) hints[1]+='    A all';
    if(pixels) {
      if(cols>=48) hints[1]+='    P pixels';
      else if(!help) hints[1]='[] shot C ink T tier P pixels Q exit';
    }
    const lighting='L '+lights[light].name;
    return h('layer',{w,h:hgt},
      h('text',{y:0,fg:14},title),
      h('text',{y:0,x:cols-badge.length,fg:11},badge),
      plain && h('text',{y:2},description),
      ...labels,...draw(items,i,light,t,layout,description),
      h('text',{y:rows+1,fg:11},stats),
      stats.length+lighting.length<cols && h('text',{y:rows+1,x:cols-lighting.length,fg:14},lighting),
      h('text',{y:rows+2,fg:15},hints[0]),
      h('text',{y:rows+3,fg:7},hints[1]));
  }
  return runView(ui,content,{
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      if(ch==='q'||key.name==='escape') return ctx.exit(structuredClone(items));
      const {max,pixels}=choices(ui.capabilities);
      if(ch==='h') help=!help;
      if(ch==='t'&&max){
        if(mode!=='split'||ctx.cols<80) mode='single';
        level=mode==='split'?level%max+1:(Math.min(level,max)+1)%(max+1);
      }
      if(ch==='v'&&ctx.cols>=80&&max){
        mode=mode==='split'?'single':'split';
        if(mode==='split'&&!level) level=max;
      }
      if(ch==='a'&&ctx.cols>=80&&ctx.rows>=18&&max) mode=mode==='grid'?'single':'grid';
      if(ch==='p'&&pixels) mode=mode==='pixels'?'single':'pixels';
      if(key.name==='enter') i=(i+1)%items.length;
      if(ch==='u'&&history.length) ({items,i,t,light}=history.pop());
      if(ch==='l') change(()=>light=(light+1)%lights.length);
      if(ch==='r') change(()=>{items=initial();i=0;t=5;light=0;});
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

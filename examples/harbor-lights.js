// Run with node src/dev/cli.js start examples/harbor-lights.js
import {createElement as h,runView,presentationTier} from '@lowtolerance/taf';
import {hex} from '@lowtolerance/taf/term/screen';
import {textArt,texture} from '@lowtolerance/taf/term/text-art';

const classic={sky:[4,6,14],sea:[4,6,14,15],beam:11,rim:6,spray:14,stone:7};
const indexed={sky:[17,54,204,222],sea:[17,24,73,230],beam:230,rim:73,spray:116,stone:224};
const dusk={
  sky:['171637','543666','e67965','ffbe72'].map(hex),
  sea:['132343','244c69','4eafb2','ffe8b3'].map(hex),
  beam:hex('fff3bd'),rim:hex('5aafb8'),spray:hex('93d9e1'),stone:hex('f1ccc0'),
};

export function harborFrame(w,h,caps,atMs,mode,detail=false) {
  const art=textArt(w,h,caps,{atMs,mode}),t=art.atMs/1000;
  if (caps.plain || caps.color===0) {
    art.type.label(0,0,w,'Cape Henry lighthouse shines across the water at dusk.');
    return art.frame;
  }
  const tier=presentationTier(caps);
  const c=tier==='ansi16' ? classic : tier==='indexed256' ? indexed : dusk;
  const sea=Math.floor(h*.66),tower=Math.round(w*.26),lamp=Math.round(h*.29);
  const inner={x:1,y:1,w:w-2,h:h-2};
  // A slowly drifting bank of clouds, with a screen-space halo at the lantern.
  art.layer((x,y)=>.13+.57*(y/sea)**2+.18*texture(x/9,y/2,8),{
    clip:{...inner,h:sea-1},dx:.35,ink:c.sky,dither:'spatial',
    lights:[{x:tower+.5,y:lamp+.5,radius:h*.65,strength:.68}],
  }).particles({clip:{...inner,h:lamp},seed:21,count:Math.floor(w*h/24),dy:0,ink:c.spray});

  const sweep=.1*Math.sin(t*.6);
  art.layer((x,y)=>{
    const distance=x-tower;
    if (distance<=0) return null;
    const width=.33+.055*distance;
    const offset=Math.abs(y-lamp-.5-sweep*distance);
    return offset>width ? null : (1-offset/width)*(1-.5*distance/w);
  },{clip:{...inner,h:sea-1},mask:detail?'braille':'shade',ink:c.beam,dither:'spatial'});

  // Near ripples pass the tower faster than the clouds. The reflection stays anchored.
  art.layer((x,y)=>.08+.55*texture(x/4,4*y,3),{
    dx:1.6,clip:{...inner,y:sea,h:h-sea-1},ink:c.sea,dither:'spatial',
    lights:[{x:tower+.5,y:sea,radius:h*.7,strength:.55}],
  });
  art.layer((x,y)=>y>sea+.7-2.7*Math.exp(-(((x-tower)/(w*.12))**2)) ? 1 : null,
    {mask:'quadrants',ink:0,clip:{x:1,y:sea-2,w:Math.floor(w*.47),h:3}});
  const s=art.frame;
  for (let y=lamp+1;y<=sea-1;y++) {
    const half=y>=(sea+lamp)/2 ? 2 : 1;
    s.fill(tower-half,y,half*2+1,1,'█',{fg:y%3===0 ? 1 : c.stone,bg:0});
    s.set(tower+half,y,'▓',8,0);
    if (y%3===2) s.set(tower,y,'■',0,c.stone);
  }
  art.type.label(tower-2,lamp-1,5,' /-\\ ',{fg:c.stone,bg:0})
    .label(tower-2,lamp,5,'[###]',{fg:c.beam,bg:0})
    .box(0,0,w,h,{fg:c.rim,bg:0})
    .label(2,0,w-4,' H A R B O R   L I G H T S ',{fg:c.spray,bg:0})
    .label(2,h-1,w-4,' Cape Henry ',{align:'right',fg:c.stone,bg:0});
  return s;
}

export default function harborLights(ui) {
  let detail=false;
  const caps=ui.capabilities;
  const still=caps.plain || caps.reducedMotion || caps.maxFPS===0;
  return runView(ui,ctx=>{
    if (ctx.cols<40 || ctx.rows<14) return h('text',{overflow:'clip'},'Resize to 40x14 or Q to quit');
    const w=Math.min(110,ctx.cols),height=Math.min(28,ctx.rows-1);
    const live=ui.capabilities;
    const frame=harborFrame(w,height,live,ctx.animationMs,ctx.motion.mode,detail);
    return h('layer',{center:true,w,h:height+1},
      h('surface',{frame,describe:()=>'Cape Henry lighthouse shines across the water at dusk.'}),
      h('text',{y:height,h:1,w,align:'center'},live.encoding==='utf8' && !live.plain ?
        'B  '+(detail?'Block':'Braille')+' beam     Q  Quit' : 'Q  Quit'));
  },{
    tickMs:still ? undefined : Math.ceil(1000/Math.min(8,Math.max(1,caps.maxFPS))),
    onKey({key},ctx) {
      if (key.name==='escape' || key.ch?.toLowerCase()==='q') return ctx.exit();
      if (key.ch?.toLowerCase()==='b' && ui.capabilities.encoding==='utf8' && !ui.capabilities.plain) detail=!detail;
    },
  });
}

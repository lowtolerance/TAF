import {createElement as h,createSurface,Bitmap,Layer,Surface,Text,presentationTier,presentationTiers,runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createCourse,goal,roofs} from './course.js';
import {cells,bitmap} from './art.js';

export const touchPad={buttons:[{key:'z',label:'Jump'},{key:'x',label:'Dash'},
  {key:'v',label:'Demo'},{key:'t',label:'Tier'}],system:[{key:'r',label:'Reset'},{key:'q',label:'Quit'}]};
export const gamepad={south:'z',west:'x',start:'r',north:'v',east:'t'};
const tiers=['ansi16','indexed256','truecolor','graphics'];
const names=['ANSI 16','ANSI 256','RGB','PIXEL'];

// The strip charts the entire route, including the four gaps. The bright
// marker follows the same world coordinate as the distance counter.
function route(width,x) {
  const strip=createSurface(width,1);
  const column=world=>Math.round(world*(width-1)/goal);
  for (const [a,b] of roofs) {
    for (let i=column(a*16);i<Math.min(width,column(b*16));i++)
      strip.set(i,0,'▄',i<column(x)?14:4,0);
  }
  strip.set(width-1,0,'▐',10,0);
  strip.set(column(x),0,'█',11,0);
  return strip;
}

export default function roofline(ui) {
  let course=createCourse(),demo=false,screen,taps={};
  let selected=ui.capabilities.graphicsMode==='web'?'ansi16':presentationTier(ui.capabilities);
  function tierAt(step=0) {
    const caps=ui.capabilities, choices=presentationTiers(caps,caps.graphicsMode==='web'?'web':'text');
    const tier=choices.includes(selected)?selected:presentationTier(caps);
    return choices[(choices.indexOf(tier)+step)%choices.length];
  }
  return runView(ui,({cols,rows})=>{
    if (cols<40 || rows<14) return h(Text,{},'Need 40x14. Q quits.');
    const tier=tierAt(),slot=tiers.indexOf(tier),pixels=tier==='graphics';
    const frame=course.frame(),{s,steps}=frame,end=course.result();
    const w=pixels?cols:Math.min(120,cols),height=pixels?rows:Math.min(42,rows);
    const pad=(rows-height)>>1,left=(cols-w)>>1,bottom=pad+height-1;
    const remain=Math.max(0,Math.ceil((goal-s.x)/16));
    const edge=roofs.find(([a,b])=>a*16<=s.x+5 && s.x+5<b*16)?.[1];
    const gap=edge && edge*16<goal ? Math.ceil((edge*16-s.x-5)/16) : 0;
    const title=names[slot]+'   '+s.motion.toUpperCase(),mapWidth=w>=66?w-44:0;
    const status=end==='delivered' ? 'DELIVERED   '+steps+' steps   R reset' :
      end==='missed' ? 'MISSED   R retry   V demo' :
      (demo ? 'DEMO   ' : '')+(s.grounded && gap && gap<=2 ? 'Jump now!' : 'Reach the beacon')+
      (s.dashUsed || s.dashCooldown ? '   Charging' : '   Dash ready');
    const describe=()=>'Courier '+s.motion+' facing '+(s.facing===1?'right':'left')+
      '. Beacon '+remain+' metres right. '+(gap ? 'Edge in '+gap+' metres.' : s.grounded?'Final roof.':'Over the gap.');
    const line=(y,fg,str,bg=0,x=0,width=w)=>{
      const centered=str.padStart((width+str.length)>>1).padEnd(width);
      return h(Text,{x:left+x,w:width,h:1,y,fg,bg},centered);
    };
    return h(Layer,{w:cols,h:rows},
      line(pad,15,'ROOFLINE',5,0,12),
      line(pad,14,title,0,12,mapWidth?22:w-20),
      mapWidth>0 && h(Surface,{x:left+34,y:pad,w:mapWidth,h:1,frame:route(mapWidth,s.x),
        describe:()=>'Beacon '+remain+' metres right.'}),
      line(pad,11,remain+'m',4,w-8,8),
      pixels ? h(Bitmap,{y:1,w,h:height-4,describe,frame:bitmap(frame,
        screen??=createRenderer2D({width:320,height:160,tier}),ui.reducedMotion)}) :
        h(Surface,{x:left,y:pad+1,w,h:height-4,describe,frame:cells(frame,tier,ui.reducedMotion,w,height-4)}),
      line(bottom-2,end==='delivered'?10:end?15:11,status,end==='missed'?1:4),
      line(bottom-1,15,'Hold right   Z jump twice   X dash'),
      line(bottom,7,'V demo   T tier   R reset   Q quit'));
  },{
    actions:{left:['left','a'],right:['right','d'],jump:['up','z','space'],dash:['x','down']},
    onAction({name,phase}) {
      // Byte terminals have taps. Latch short presses between physics ticks too.
      if (phase==='tap') taps[name]=name==='jump'?12:8;
      if (phase==='press') taps[name]=name==='jump'?5:1;
    },
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase()??key.name;
      if (ch==='q' || ch==='escape') ctx.exit();
      if (ch==='t') selected=tierAt(1);
      if (ch==='r' || ch==='v') { course=createCourse(); taps={}; demo=ch==='v'; }
    },
    simulation:{tickRate:40,maxFPS:ui.reducedMotion?10:20,maxSteps:6,update(dt,tick,queue,ctx) {
      if (course.result()) return;
      const input={demo};
      for (const name of ['left','right','jump','dash']) {
        input[name]=ctx.actions.held(name) || taps[name]>0;
        if (taps[name]) taps[name]--;
      }
      course.step(input);
    }},
  });
}

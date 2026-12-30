import {createElement as h,Bitmap,Layer,Surface,Text,presentationTier,runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createCourse,goal,roofs} from './course.js';
import {cells,bitmap} from './art.js';

export const touchPad={buttons:[{key:'z',label:'Jump'},{key:'x',label:'Dash'},
  {key:'v',label:'Demo'},{key:'t',label:'Tier'}],system:[{key:'r',label:'Reset'},{key:'q',label:'Quit'}]};
export const gamepad={south:'z',west:'x',start:'r',north:'v',east:'t'};
const tiers=['ansi16','indexed256','truecolor','graphics'];
const names=['ANSI 16','ANSI 256','RGB','PIXEL'];

export default function roofline(ui) {
  let course=createCourse(),demo=false,screen,taps={};
  const maxTier=()=>tiers.indexOf(presentationTier(ui.capabilities,
    ui.capabilities.graphicsMode==='web' ? 'web' : 'text'));
  let selected=ui.capabilities.graphicsMode==='web' ? 0 : maxTier();
  return runView(ui,({cols,rows})=>{
    if (cols<40 || rows<14) return h(Text,{},'Need 40x14. Q quits.');
    const slot=Math.min(selected,maxTier()),tier=tiers[slot],pixels=tier==='graphics';
    const frame=course.frame(),{s,steps}=frame,end=course.result();
    const pad=pixels ? 0 : (rows-14)>>1;
    const remain=Math.max(0,Math.ceil((goal-s.x)/16));
    const edge=roofs.find(([a,b])=>a*16<=s.x+5 && s.x+5<b*16)?.[1];
    const gap=edge && edge*16<goal ? Math.ceil((edge*16-s.x-5)/16) : 0;
    const title='ROOFLINE   '+names[slot]+'   '+s.motion.toUpperCase()+'   '+remain+'m';
    const status=end==='delivered' ? 'DELIVERED   '+steps+' steps   R reset' :
      end==='missed' ? 'MISSED   R retry   V demo' :
      (demo ? 'DEMO   ' : '')+(s.grounded && gap && gap<=2 ? 'Jump now!' : 'Reach the beacon >')+
      (s.dashUsed || s.dashCooldown ? '   Charging' : '   Dash ready');
    const describe=()=>'Courier '+s.motion+' facing '+(s.facing===1?'right':'left')+
      '. Beacon '+remain+' metres right. '+(gap ? 'Edge in '+gap+' metres.' : s.grounded?'Final roof.':'Over the gap.');
    const line=(y,fg,str)=>h(Text,{w:cols,h:1,y,align:'center',fg,bg:0},str);
    return h(Layer,{w:cols,h:rows},
      line(pad,11,title),
      pixels ? h(Bitmap,{y:1,w:cols,h:rows-4,describe,frame:bitmap(frame,
        screen??=createRenderer2D({width:320,height:160,tier}),ui.reducedMotion)}) :
        h(Surface,{x:(cols-40)>>1,y:pad+1,w:40,h:10,describe,frame:cells(frame,tier,ui.reducedMotion)}),
      line(rows-pad-3,end==='delivered'?10:end?12:14,status),
      line(rows-pad-2,15,'Hold right   Z jump twice   X dash'),
      line(rows-pad-1,7,'V demo   T tier   R reset   Q quit'));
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
      if (ch==='t') selected=(selected+1)%(maxTier()+1);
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

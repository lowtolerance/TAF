import {Bitmap,Layer,Surface,Text,createElement as h,presentationTier,runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createWatch,directions,height,width,wall} from './simulation.js';
import {bitmap,cells,facingName,pixels} from './art.js';

export const touchPad={buttons:[{key:'x',label:'Whistle'},{key:'space',label:'Wait'},
  {key:'i',label:'Intel'},{key:'t',label:'Tier'}],system:[{key:'r',label:'Reset'},{key:'q',label:'Quit'}]};
export const touchKeys=[...Object.keys(directions).map(key=>({key,label:key})),
  ...touchPad.buttons,{key:'r',label:'Reset'}];
export const gamepad={south:'x',west:'space',north:'i',start:'r',east:'q'};

function report(watch,inspect) {
  const {game:{world},player,guards,pos}=watch;
  const {x,y}=pos(player);
  const safe=Object.entries(directions).filter(([,d])=>{
    const dest={x:x+d.x,y:y+d.y};
    return !wall(dest.x,dest.y) && !watch.visible(dest) &&
      !guards.some(id=>pos(id).x===dest.x && pos(id).y===dest.y);
  }).map(([name])=>name);
  const guardsText=guards.map((id,index)=>{
    const {x,y}=pos(id);
    return 'Guard '+(index+1)+' '+world.get(id,'mind').state+' at '+x+','+y+
      ' facing '+facingName(world.get(id,'facing'))+'.';
  });
  return 'You at '+x+','+y+'. '+(world.get(player,'key') ? 'Exit 17,8.' : 'Key 8,1.')+
    ' Outside current sight: '+(safe.join(', ') || 'none')+'. '+guardsText.join(' ')+
    (inspect ? ' Plus signs show the selected route.' : '');
}

export default function nightWatch(ui) {
  let watch=createWatch(), inspect=0, screen, selected=ui.capabilities.graphicsMode==='web' ? 0 : 3;
  const tiers=['ansi16','indexed256','truecolor','graphics'];
  const labels=['ANSI 16','ANSI 256','RGB','PIXEL'];
  const maxTier=()=>tiers.indexOf(presentationTier(ui.capabilities,
    ui.capabilities.graphicsMode==='web' ? 'web' : 'text'));
  return runView(ui,({cols,rows})=>{
    if (cols<width*2 || rows<height+4) return h(Text,{},'Need 38x14. Q quits.');
    const {game:{world},guards,player}=watch;
    const slot=Math.min(selected,maxTier()), tier=tiers[slot];
    const pad=tier==='graphics' ? 0 : (rows-14)>>1;
    const row=(y,fg,text)=>h(Text,{w:cols,h:1,y,fg,bg:0,align:'center'},text);
    const describe=()=>report(watch,inspect);
    const key=world.get(player,'key'), end=watch.result();
    const states=guards.map(id=>world.get(id,'mind').state.toUpperCase());
    const title='NIGHT WATCH  '+labels[slot]+'  '+(key?'KEY HELD':'GET K')+'  T'+world.tick;
    let status='1 '+states[0]+'   2 '+states[1]+(tier==='graphics' ? '   Red = sight' : '   : sight');
    if (inspect) {
      const id=guards[inspect-1], point=watch.destination(id);
      const memory=world.get(id,'memory');
      status='G'+inspect+' '+states[inspect-1]+'  '+(memory?.sense??'post')+' '+point.x+','+point.y+'  + path';
    }
    const goal=end==='caught' ? 'CAUGHT   R to retry' : end==='escaped' ? 'ESCAPED   R to replay' :
      key ? 'Reach E   X whistle   Space wait' : 'Steal K   X whistle   Space wait';
    return h(Layer,{w:cols,h:rows},
      row(pad,11,title),
      tier==='graphics'
        ? h(Bitmap,{y:1,w:cols,h:rows-4,describe,frame:bitmap(watch,inspect,
          screen??=createRenderer2D({...pixels,tier}))})
        : h(Surface,{x:(cols-width*2)>>1,y:pad+1,w:width*2,h:height,describe,frame:cells(watch,inspect,tier)}),
      row(rows-pad-3,states.includes('CHASE')?12:15,status),
      row(rows-pad-2,end==='caught'?12:end==='escaped'?10:14,goal),
      row(rows-pad-1,7,'WASD   I intel   T tier   R reset   Q'));
  },{
    actions:{left:['left','a'],right:['right','d'],up:['up','w'],down:['down','s']},
    onAction({name,phase}) { if (phase!=='release') watch.move(name); },
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      if (ch==='r') { watch=createWatch(); inspect=0; }
      if (ch==='t') selected=(selected+1)%(maxTier()+1);
      if (ch==='i') inspect=(inspect+1)%3;
      if (ch==='x') watch.move('whistle');
      if (ch===' ' || key.name==='space') watch.move('wait');
      if (ch==='q' || key.name==='escape') ctx.exit();
    },
  });
}

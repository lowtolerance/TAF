import {Bitmap,Layer,Surface,Text,createElement as h,createSurface,presentationTier,presentationTiers,runView} from '@lowtolerance/taf';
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
  let watch=createWatch(), inspect=0, screen, selected=ui.capabilities.graphicsMode==='web'?'ansi16':presentationTier(ui.capabilities);
  function tierAt(step=0) {
    const caps=ui.capabilities, choices=presentationTiers(caps,caps.graphicsMode==='web'?'web':'text');
    const tier=choices.includes(selected)?selected:presentationTier(caps);
    return choices[(choices.indexOf(tier)+step)%choices.length];
  }
  const tiers=['ansi16','indexed256','truecolor','graphics'];
  const labels=['ANSI 16','ANSI 256','RGB','PIXEL'];
  return runView(ui,({cols,rows})=>{
    if (cols<width*2 || rows<height+4) return h(Text,{},'Need 38x14. Q quits.');
    const {game:{world},guards,player}=watch;
    const tier=tierAt(),slot=tiers.indexOf(tier);
    const graphics=tier==='graphics';
    const describe=()=>report(watch,inspect);
    const frame=graphics ? bitmap(watch,inspect,screen??=createRenderer2D({...pixels,tier})) :
      cells(watch,inspect,tier,{cols,rows:rows-4,reducedMotion:ui.reducedMotion});
    const w=graphics ? cols : frame.cols, boardRows=graphics ? rows-4 : frame.rows;
    const pad=(rows-boardRows-4)>>1, bottom=pad+boardRows+1;
    const full=cols>=56;
    const key=world.get(player,'key'), end=watch.result();
    const states=guards.map(id=>world.get(id,'mind').state.toUpperCase());

    // Each ribbon reads as a single line, without purely visual ornaments.
    function strip(y,parts) {
      const text=parts.map(([s])=>s).join('');
      const frame=createSurface(text.length,1);
      let x=0;
      for (const [s,fg,bg=0] of parts) x=frame.put(x,0,s,{fg,bg});
      return h(Surface,{x:(cols-text.length)>>1,y,w:text.length,h:1,frame,
        describe:()=>text.replace(/[░▒▓█■]+/gu,'').trim()});
    }
    const gap=full ? '    ' : ' ';
    const title=[[' NIGHT WATCH ',15,4],[gap+labels[slot]+gap,12],
      [' '+(key?'KEY HELD':'GET K')+' ',key?10:11],[' T'+world.tick,14]];
    if (full) {
      title.unshift(['░▒▓█',4]);
      title.push([' █▓▒░',4]);
    }

    let status=[[full ? '■ You'+gap : 'You',14]];
    for (const [i,state] of states.entries()) {
      status.push([' G'+(i+1)+' '+state+gap,state==='CHASE'?9:state==='PATROL'?7:11]);
    }
    status.push([full ? ' ▓▒ Red sight' : 'Red sight',9]);
    if (inspect) {
      const id=guards[inspect-1], point=watch.destination(id);
      const memory=world.get(id,'memory');
      status=[['G'+inspect+' '+states[inspect-1],15],['  '+(memory?.sense??'post')+' '+point.x+','+point.y,11],
        ['  + path',13]];
    }
    const goal=end==='caught' ? [[' CAUGHT ',15,1],['   R to retry',9]] :
      end==='escaped' ? [[' ESCAPED ',0,2],['   R to replay',10]] :
      [[key ? 'Reach E' : 'Steal K',key?10:11],[full && !key ? ' then reach E' : '',10],
        [gap+' X ',14],['whistle'+gap,7],[' Space ',14],['wait',7]];
    const controls=[['WASD',14],[' move'+gap,7],['I ',14],['intel'+gap,7],['T ',14],
      ['tier'+gap,7],['R ',14],['reset'+gap,7],['Q',14],[full ? ' quit' : '',7]];
    return h(Layer,{w:cols,h:rows},
      strip(pad,title),
      h(graphics ? Bitmap : Surface,{x:(cols-w)>>1,y:pad+1,w,h:boardRows,describe,frame}),
      strip(bottom,status),strip(bottom+1,goal),strip(bottom+2,controls));
  },{
    actions:{left:['left','a'],right:['right','d'],up:['up','w'],down:['down','s']},
    onAction({name,phase}) { if (phase!=='release') watch.move(name); },
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      if (ch==='r') { watch=createWatch(); inspect=0; }
      if (ch==='t') selected=tierAt(1);
      if (ch==='i') inspect=(inspect+1)%3;
      if (ch==='x') watch.move('whistle');
      if (ch===' ' || key.name==='space') watch.move('wait');
      if (ch==='q' || key.name==='escape') ctx.exit();
    },
  });
}

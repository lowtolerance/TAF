import {Bitmap,Layer,Surface,Text,createElement as h,createSurface,presentationTier,presentationTiers,runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {tierGrid} from '@lowtolerance/taf/ui/tier-grid';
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
  let compare=false;
  const panels=(cols,rows)=>tierGrid(ui.capabilities,{w:cols,h:Math.max(0,rows-3),y:1,minWidth:width*2,minHeight:height});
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
    const panes=panels(cols,rows),grid=compare && panes.length>0;
    const describe=()=>report(watch,inspect);
    // A comparison is another projection of the same turn, never a second patrol.
    let pad=0, bottom=rows-2;
    function board({tier,x,y,w,h:space}) {
      const graphics=tier==='graphics';
      const frame=graphics ? bitmap(watch,inspect,screen??=createRenderer2D({...pixels,tier})) :
        cells(watch,inspect,tier,{cols:w,rows:space,reducedMotion:ui.reducedMotion});
      const cw=graphics?w:frame.cols,ch=graphics?space:frame.rows;
      if (!grid) { pad=(space-ch)>>1; bottom=y+pad+ch; }
      return h(graphics?Bitmap:Surface,{x:x+((w-cw)>>1),y:y+((space-ch)>>1),w:cw,h:ch,describe,frame});
    }
    const views=grid ? panes.flatMap(p=>{
      const n=tiers.indexOf(p.tier);
      return [h(Text,{x:p.x,y:p.y-1,w:p.w,h:1,fg:n?15:0,bg:[6,4,5,1][n]},
        (' '+labels[n]+'   Tick '+world.tick).padEnd(p.w)),board(p)];
    }) : board({tier,x:0,y:1,w:cols,h:rows-4});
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
    const title=[[' NIGHT WATCH ',15,4],[gap+(grid?panes.length+' VIEWS':labels[slot])+gap,12],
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
    if (panes.length) controls.push([grid?'   C single':'   C compare',14]);
    return h(Layer,{w:cols,h:rows},
      strip(pad,title),views,
      grid ? strip(bottom,[...status,['   ',7],...goal.slice(0,1)]) : strip(bottom,status),
      !grid && strip(bottom+1,goal),strip(bottom+(grid?1:2),controls));
  },{
    actions:{left:['left','a'],right:['right','d'],up:['up','w'],down:['down','s']},
    onAction({name,phase}) { if (phase!=='release') watch.move(name); },
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      if (ch==='r') { watch=createWatch(); inspect=0; }
      if (ch==='c' && panels(ctx.cols,ctx.rows).length) compare=!compare;
      if (ch==='t') { compare=false; selected=tierAt(1); }
      if (ch==='i') inspect=(inspect+1)%3;
      if (ch==='x') watch.move('whistle');
      if (ch===' ' || key.name==='space') watch.move('wait');
      if (ch==='q' || key.name==='escape') ctx.exit();
    },
  });
}

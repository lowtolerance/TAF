import {createSurface,createElement as h,Layer,Surface,Bitmap,Text,presentationTier,presentationTiers,runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {expedition,rate} from './vault.js';
import {palette,helmets,cells,bitmap,pixels} from './art.js';

export const touchPad={buttons:[{key:'x',label:'Sonar'},{key:'v',label:'Auto'},
  {key:'n',label:'New'},{key:'t',label:'Tier'}],system:[{key:'r',label:'Reset'},{key:'q',label:'Quit'}]};
export const gamepad={south:'x',west:'v',north:'n',start:'r',east:'q'};
const tiers=['ansi16','indexed256','truecolor','graphics'];
const labels=['ANSI 16','ANSI 256','RGB','PIXEL'];

// A low-profile instrument panel keeps all ten map rows even at 40 x 14.
function consoleFrame({cols,rows,tier,slot,seed,state,auto,scan,status,graphic}) {
  const panel=createSurface(cols,rows),ink=palette(tier),wide=cols>=66;
  const put=(x,y,s,fg,bg=0)=>panel.put(x,y,s,{fg:ink[fg],bg:ink[bg]});
  const center=(y,s,fg,bg)=>put((cols-s.length)>>1,y,s,fg,bg);
  const telemetry='#'+seed+'  T'+state.tick;
  const label=' '+labels[slot]+' ';
  const safe=state.meta.safe;
  panel.fill(0,0,cols,rows,' ',{fg:ink[7],bg:ink[0]});
  put(0,0,'▐',14);
  put(1,0,' ECHO VAULT ',0,6);
  put(13,0,'▌',6);
  const tag=cols-telemetry.length-label.length-2;
  if (wide && tag>=47) {
    put(15,0,'───■▄█▄▀▄■───',6);
    put(20,0,'█▄▀',14);
    const crew=tag-18;
    put(crew,0,'CREW',8);
    for (const actor of state.entities) {
      const x=crew+2+3*actor.id;
      if (actor.safe) put(x,0,'▄▄',10);
      else {
        put(x,0,'▀',helmets[actor.id],6);
        put(x+1,0,'▀',helmets[actor.id],4);
      }
    }
  }
  put(tag,0,label,15,4);
  put(tag+label.length+1,0,telemetry,14);
  if (!graphic) {
    for (let j=1;j<rows-3;j++) {
      put(0,j,'▐',6);
      put(cols-1,j,'▌',6);
    }
  }
  const goal=state.entities[0].charged?10:11;
  const y=rows-3;
  if (wide) {
    put(0,y,'▐',6);
    put(1,y,' '+(scan?'SONAR ON ':'SONAR OFF')+' ',scan?0:14,scan?6:4);
    put(cols-11,y,' SAFE '+safe+'/4 ',15,4);
    put(cols-1,y,'▌',6);
  }
  center(y,status,goal);
  const cmds=(row,items)=>{
    const gap=wide?'    ':'  ';
    const size=items.join(gap).length;
    let x=(cols-size)>>1;
    for (const item of items) {
      const [key,verb]=item.split(' ');
      const lit=key==='X' && scan || key==='V' && auto;
      put(x,row,key,lit?0:14,lit?6:0);
      put(x+key.length+1,row,verb,lit?10:7);
      x+=item.length+gap.length;
    }
  };
  if (safe===4) center(y+1,'All beacons recovered',15);
  else cmds(y+1,['WASD move','X sonar',auto?'V AUTO':'V auto',...(wide?[]:['Safe '+safe+'/4'])]);
  cmds(y+2,['N new','T tier','R reset','Q quit']);
  return panel;
}

export default async function echoVault(ui) {
  let seed=17,game=expedition(seed),auto=false,scan=false,screen,audio,pendingPing=0;
  let selected=ui.capabilities.graphicsMode==='web'?'ansi16':presentationTier(ui.capabilities);
  function tierAt(step=0) {
    const caps=ui.capabilities, choices=presentationTiers(caps,caps.graphicsMode==='web'?'web':'text');
    const tier=choices.includes(selected)?selected:presentationTier(caps);
    return choices[(choices.indexOf(tier)+step)%choices.length];
  }
  function sound(retries=0) {
    pendingPing=0;
    if (!ui.services.audio?.stream || ui.services.audio.muted || ui.services.audio.blocked) return;
    try {
      audio??=ui.services.audio.stream({channel:'effects'});
      if (audio.active) audio.push(game.level.sonar(game.state.entities[0]),rate);
      // A first tap can reach the game before the browser grants audio.
      else pendingPing=retries;
    } catch { /* The caption and path remain available if the device goes away. */ }
  }
  function reset() {
    game.close();
    game=expedition(seed);
    auto=scan=false;
    pendingPing=0;
  }
  function turn(action) {
    if (game.state.meta.safe===4) return;
    pendingPing=0;
    const before=game.state.entities[0];
    game.turn(action);
    const after=game.state.entities[0];
    if (!after.safe && (scan || before.charged!==after.charged)) sound();
    if (game.state.meta.safe===4) auto=false;
  }
  try {
    return await runView(ui,({cols,rows,simulation})=>{
      const {state,level}=game,me=state.entities[0],{safe}=state.meta;
      // Idle cell and pixel clients both wait for input. Leave the clock
      // running for automatic turns, crew who are still out, or an audio retry.
      if (auto || (me.safe && safe<4) || pendingPing) simulation.resume();
      else simulation.pause();
      if (cols<40 || rows<14) return h(Text,{},'Need 40x14. Q quits.');
      const tier=tierAt(),slot=tiers.indexOf(tier),graphic=tier==='graphics';
      const width=graphic?cols:Math.min(cols,116);
      const height=graphic?rows:Math.min(rows,width<59?24:34);
      const x=(cols-width)>>1,y=(rows-height)>>1;
      const status=safe===4?'VAULT CLEAR    4/4 SAFE':me.safe?'At exit   Waiting for crew':
        (me.charged?'Reach':'Recover')+'   '+level.cue(me).caption;
      const textTier=graphic?presentationTier(ui.capabilities):tier;
      const instruments=()=>'ECHO VAULT. '+labels[slot]+'. Seed '+seed+', turn '+state.tick+
        '. '+status+'. '+safe+' of 4 safe. '+(auto?'Auto on. ':'')+
        'WASD move, X sonar, V auto, N new, T tier, R reset, Q quit.';
      const describe=()=>'Diver at '+me.x+','+me.y+'. '+
        (!me.safe && scan?'Next move '+level.guide(me)+'. ':'')+'Crew '+state.entities.slice(1)
          .map(a=>a.id+(a.safe?' safe':' at '+a.x+','+a.y)).join(', ')+'.';
      return h(Layer,{w:cols,h:rows},
        h(Surface,{x,y,w:width,h:height,describe:instruments,
          frame:consoleFrame({cols:width,rows:height,tier:textTier,slot,seed,state,auto,scan,status,graphic})}),
        graphic?h(Bitmap,{x,y:y+1,w:width,h:height-4,describe,
          frame:bitmap(level,state,1,scan,screen??=createRenderer2D({...pixels,tier}))}):
          h(Surface,{x:x+1,y:y+1,w:width-2,h:height-4,describe,
            frame:cells(level,state,1,scan,tier,{cols:width-2,rows:height-4,reducedMotion:ui.reducedMotion})}));
    },{
      actions:{up:['w','up'],down:['s','down'],left:['a','left'],right:['d','right']},
      onAction({name,phase}) { if (phase!=='release') { auto=false; turn(name); } },
      onKey({key},ctx) {
        const ch=key.ch?.toLowerCase();
        if (ch==='q' || key.name==='escape') ctx.exit();
        if (ch==='t') selected=tierAt(1);
        if (ch==='x') { scan=!scan; pendingPing=0; if (scan) sound(3); }
        if (ch==='v') { if (game.state.meta.safe===4) reset(); auto=!auto; }
        if (ch==='n') { seed=seed%999+1; reset(); }
        if (ch==='r') reset();
      },
      simulation:{tickRate:5,maxFPS:5,update() {
        if (auto || game.state.entities[0].safe) turn();
        else if (pendingPing) sound(pendingPing-1);
      }},
    });
  } finally {
    game.close();
    audio?.stop();
  }
}

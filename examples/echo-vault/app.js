import {createElement as h,Layer,Surface,Bitmap,Text,presentationTier,runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {expedition,rate} from './vault.js';
import {cells,bitmap,pixels} from './art.js';

export const touchPad={buttons:[{key:'x',label:'Sonar'},{key:'v',label:'Auto'},
  {key:'n',label:'New'},{key:'t',label:'Tier'}],system:[{key:'r',label:'Reset'},{key:'q',label:'Quit'}]};
export const gamepad={south:'x',west:'v',north:'n',start:'r',east:'q'};
const tiers=['ansi16','indexed256','truecolor','graphics'];
const labels=['ANSI 16','ANSI 256','RGB','PIXEL'];

export default async function echoVault(ui) {
  let seed=17,game=expedition(seed),auto=false,scan=false,screen,audio,pendingPing=0;
  const maxTier=()=>tiers.indexOf(presentationTier(ui.capabilities,
    ui.capabilities.graphicsMode==='web'?'web':'text'));
  let selected=ui.capabilities.graphicsMode==='web'?0:maxTier();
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
    return await runView(ui,({cols,rows})=>{
      if (cols<40 || rows<14) return h(Text,{},'Need 40x14. Q quits.');
      const {state,level}=game,me=state.entities[0],{safe}=state.meta;
      const slot=Math.min(selected,maxTier()),tier=tiers[slot],graphic=tier==='graphics';
      const pad=graphic?0:(rows-14)>>1;
      const cue=level.cue(me);
      const line=(y,fg,s)=>h(Text,{w:cols,h:1,y,align:'center',fg,bg:0},s);
      const status=safe===4?'VAULT CLEAR    4/4 SAFE':me.safe?'At exit   Waiting for crew':
        (me.charged?'Go to E':'Find *')+'   '+cue.caption;
      const describe=()=>'Diver at '+me.x+','+me.y+'. '+status+'. '+safe+' of 4 safe. '+
        (!me.safe && scan?'Next move '+level.guide(me)+'. ':'')+'Crew '+state.entities.slice(1)
          .map(a=>a.id+(a.safe?' safe':' at '+a.x+','+a.y)).join(', ')+'.';
      return h(Layer,{w:cols,h:rows},
        line(pad,14,'ECHO VAULT   '+labels[slot]+'   #'+seed+'   T'+state.tick),
        graphic?h(Bitmap,{w:cols,h:rows-4,y:1,describe,
          frame:bitmap(level,state,1,scan,screen??=createRenderer2D({...pixels,tier}))}):
          h(Surface,{w:38,h:10,x:(cols-38)>>1,y:pad+1,describe,frame:cells(level,state,1,scan,tier)}),
        line(rows-pad-3,safe===4?10:11,status),
        line(rows-pad-2,15,safe===4?'All beacons recovered':
          (auto?'AUTO':'WASD')+'   X sonar   V auto   Safe '+safe+'/4'),
        line(rows-pad-1,7,'N new   T tier   R reset   Q quit'));
    },{
      actions:{up:['w','up'],down:['s','down'],left:['a','left'],right:['d','right']},
      onAction({name,phase}) { if (phase!=='release') { auto=false; turn(name); } },
      onKey({key},ctx) {
        const ch=key.ch?.toLowerCase();
        if (ch==='q' || key.name==='escape') ctx.exit();
        if (ch==='t') selected=(selected+1)%(maxTier()+1);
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

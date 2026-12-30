import {createElement as h,Layer,Surface,Bitmap,Text,presentationTier,runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createMemoryGameStore} from '@lowtolerance/taf/game/persistent';
import {restoreCompetition} from '@lowtolerance/taf/game/competition';
import {tidepost} from './harbor.js';
import {cells,bitmap,pixels} from './art.js';

export const touchPad={buttons:[{key:'x',label:'Use'},{key:'c',label:'Next'},
  {key:'v',label:'Auto'},{key:'t',label:'Tier'}],system:[{key:'r',label:'Reset'},{key:'q',label:'Quit'}]};
export const gamepad={south:'x',west:'c',north:'v',start:'r',east:'q'};
const tiers=['ansi16','indexed256','truecolor','graphics'];
const labels=['ANSI 16','ANSI 256','RGB','PIXEL'];
export function prompt({state:s,next,notice}) {
  switch (s.phase) {
    case 'build':return next==='use'?'X Build lamp & post 6c job':'Take @ to + and build a lighthouse';
    case 'night':return 'Lamp built. Nia left 6c in escrow';
    case 'claim':return 'Low tide! X Claim Nia\'s 6c job';
    case 'carry':return next==='use'?'X Light beacon and collect 6c':'Carry fuel to A across the sand';
    case 'mail':return 'Sol earned 6c. Mail sent to Nia';
    case 'done':return 'MAIL  '+notice+'  /  6c paid';
  }
}

// Save only the local demonstration in its scoped settings record. A denied
// write leaves play available in memory and preserves any newer browser save.
function local(settings) {
  let store=createMemoryGameStore(),session,revision,enabled=!!settings;
  try {
    if (enabled) {
      const {revision:rev,data}=settings.read();
      revision=rev;
      if (data!==null && (typeof data!=='object' || Array.isArray(data))) enabled=false;
      if (data?.tidepost) store.commit('tidepost',0,data.tidepost);
    }
    session=tidepost(store);
  } catch {
    enabled=false;
    store=createMemoryGameStore();
    session=tidepost(store);
  }
  function save() {
    if (!enabled) return;
    try {
      const value=store.load('tidepost').value;
      revision=settings.update(1,data=>({...data,tidepost:value}),{expectedRevision:revision});
    } catch {enabled=false;}
  }
  return {
    read:()=>session.read(),
    get unsaved(){return !!settings && !enabled;},
    act(key) { if (session.act(key)) save(); },
    reset() {
      session.close();
      store=createMemoryGameStore();
      session=tidepost(store);
      save();
    },
    close:()=>session.close(),
  };
}

export default async function app(ui) {
  const play=local(ui.services.data);
  const maxTier=()=>tiers.indexOf(presentationTier(ui.capabilities,
    ui.capabilities.graphicsMode==='web'?'web':'text'));
  let selected=ui.capabilities.graphicsMode==='web'?0:maxTier(),auto=false,delay=0,renderer;
  function act(key) {
    play.act(key);
    const phase=play.read().state.phase;
    if (phase==='done') auto=false;
    if (auto && ['night','mail','claim'].includes(phase)) delay=3;
  }
  try {
    return await runView(ui,({cols,rows})=>{
      if (cols<40 || rows<14) return h(Text,{},'Need 40x14. Q quits.');
      const view=play.read(),{scene,state,who,next}=view,done=state.phase==='done';
      const slot=Math.min(selected,maxTier()),tier=tiers[slot],graphic=slot===3;
      const pad=graphic?0:(rows-14)>>1;
      const title='TIDEPOST   '+labels[slot]+'   '+(who??'OFFLINE')+'   '+(scene.dawn?'II':'I');
      const line=(y,fg,s)=>h(Text,{w:cols,h:1,y,align:'center',fg,bg:0},s);
      const status=done?restoreCompetition(state.cove).standings()
        .map(row=>row.rank+'. '+row.board+' '+row.score).join('   '):
        next==='next'?'C Next login  +8h  '+(scene.lit?'Nia':'Sol'):
        (auto?'AUTO  ':'')+'Next '+(next==='use'?'X':next)+'    '+(scene.dawn?'Nia trail :':'Job reward 6c');
      const describe=()=>title+'. '+prompt(view)+'. '+status+'. Position '+scene.actor.x+','+
        scene.actor.y+'. Lighthouse at 7,4. '+(scene.lit?'Lit.':scene.built?'Built.':'Site.');
      return h(Layer,{w:cols,h:rows},
        line(pad,14,title),
        graphic?h(Bitmap,{w:cols,h:rows-5,y:1,describe,
          frame:bitmap(scene,renderer??=createRenderer2D({...pixels,tier}))}):
          h(Surface,{w:38,h:9,x:(cols-38)>>1,y:pad+1,describe,frame:cells(scene,tier)}),
        line(rows-pad-4,11,prompt(view)),
        line(rows-pad-3,10,status),
        line(rows-pad-2,15,play.unsaved?'Save unavailable. Playing in memory':
          done?'HARBOR LIT    R play again':'WASD move   X use   C next login'),
        line(rows-pad-1,7,'V auto   T tier   R reset   Q quit'));
    },{
      actions:{up:['w','up'],down:['s','down'],left:['a','left'],right:['d','right']},
      onAction({name,phase}) { if (phase!=='release') {auto=false;act(name);} },
      onKey({key},ctx) {
        const ch=key.ch?.toLowerCase();
        if (key.name==='escape' || ch==='q') ctx.exit();
        if (ch==='t') selected=(selected+1)%(maxTier()+1);
        if (ch==='r') { auto=false;play.reset(); }
        if (ch==='v') {
          if (!play.read().next) play.reset();
          auto=!auto;
          delay=0;
        }
        if (ch==='x' || ch==='c') { auto=false;act(ch==='x'?'use':'next'); }
      },
      simulation:{tickRate:4,maxFPS:4,update() {
        if (!auto) return;
        if (delay>0) delay--;
        else act(play.read().next);
      }},
    });
  } finally { play.close(); }
}

import {createElement as h,createSurface,Layer,Surface,Bitmap,Text,presentationTier,presentationTiers,runView} from '@lowtolerance/taf';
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
    case 'build':return next==='use'?'X Build lamp & post 6c job':'Build at the gold flag on the pier';
    case 'night':return 'Lamp built. Nia left 6c in escrow';
    case 'claim':return 'Low tide! X Claim Nia\'s 6c job';
    case 'carry':return next==='use'?'X Light beacon and collect 6c':'Carry fuel across sand to the tower';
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
  let selected=ui.capabilities.graphicsMode==='web'?'ansi16':presentationTier(ui.capabilities),auto=false,tick=0,delay=0,renderer;
  function tierAt(step=0) {
    const caps=ui.capabilities, choices=presentationTiers(caps,caps.graphicsMode==='web'?'web':'text');
    const tier=choices.includes(selected)?selected:presentationTier(caps);
    return choices[(choices.indexOf(tier)+step)%choices.length];
  }
  function act(key) {
    play.act(key);
    if (!ui.reducedMotion) tick++;
    const phase=play.read().state.phase;
    if (phase==='done') auto=false;
    if (auto && ['night','mail','claim'].includes(phase)) delay=3;
  }
  try {
    return await runView(ui,({cols,rows,simulation})=>{
      if (auto) simulation.resume(); else simulation.pause();
      if (cols<40 || rows<14) return h(Text,{},'Need 40x14. Q quits.');
      const view=play.read(),{scene,state,who,next}=view,done=state.phase==='done';
      const tier=tierAt(),slot=tiers.indexOf(tier),graphic=slot===3;
      const w=Math.min(152,cols),height=graphic?rows-5:Math.min(58,rows-5),pad=(rows-height-5)>>1;
      const banner=createSurface(cols,1);
      banner.fill(0,0,cols,1,' ',{fg:7,bg:0});
      banner.put(0,0,' TIDEPOST ',{fg:15,bg:4});
      const tide=scene.dawn?'LOW':'HIGH';
      const end=' '+(who??'OFFLINE')+'  '+tide+' ';
      const tag=cols-end.length;
      banner.put(tag,0,end,{fg:0,bg:scene.dawn?6:3});
      banner.put((tag+10-labels[slot].length)>>1,0,labels[slot],{fg:14,bg:0});
      if (cols>=60) {
        banner.put(10,0,'▓▒░  ≈≈≈',{fg:4,bg:0});
        banner.put(tag-9,0,'≈≈≈   ░▒▓',{fg:scene.dawn?6:3,bg:0});
      }
      const title='TIDEPOST   '+labels[slot]+'   '+(who??'OFFLINE')+'   '+tide+' tide';
      const line=(y,fg,s)=>h(Text,{w:cols,h:1,y,align:'center',fg,bg:0},s);
      const status=done?restoreCompetition(state.cove).standings()
        .map(row=>row.rank+'. '+row.board+' '+row.score).join('   '):
        next==='next'?'C Next login  +8h  '+(scene.lit?'Nia':'Sol'):
        (auto?'AUTO  ':'')+'Next '+(next==='use'?'X':next)+'    '+(scene.dawn?'Cyan trail':'Job reward 6c');
      const describe=()=>title+'. '+prompt(view)+'. '+status+'. Position '+scene.actor.x+','+
        scene.actor.y+'. Lighthouse at 7,4. '+(scene.lit?'Lit.':scene.built?'Built.':'Site.');
      return h(Layer,{w:cols,h:rows},
        h(Surface,{w:cols,h:1,y:pad,frame:banner,describe:()=>title}),
        graphic?h(Bitmap,{w:cols,h:rows-5,y:1,describe,
          frame:bitmap(scene,renderer??=createRenderer2D({...pixels,tier}))}):
          h(Surface,{w,h:height,x:(cols-w)>>1,y:pad+1,describe,frame:cells(scene,tier,w,height,tick)}),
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
        if (ch==='t') selected=tierAt(1);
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

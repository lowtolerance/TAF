import {createElement as h,Layer,Surface,Text,Bitmap,createSurface,runView,presentationTier,presentationTiers} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {start,choose,describe,options,recommend,maxHP,maxEnemy} from './run.js';
import {cells,bitmap,size} from './art.js';

export const touchPad={buttons:[{key:'x',label:'X'},{key:'z',label:'Z'},
  {key:'c',label:'C'},{key:'v',label:'Auto'}],system:[{key:'t',label:'Tier'},{key:'r',label:'Reset'}]};
export const gamepad={south:'x',west:'z',north:'c',start:'v',east:'r'};
const tiers=['ansi16','indexed256','truecolor','graphics'];
const labels=['ANSI 16','ANSI 256','RGB','PIXEL'];
const keys=['X','Z','C'];
const captions={offer:'OATH',egg:'EGG',shop:'SHOP',forge:'FORGE',skill:'TRAIN',duel:'DUEL',
  fate:'FATE',end:'DAWN',lost:'FALLEN'};

function panel(s,w,h,slot,auto,focus,notice) {
  const f=createSurface(w,h);
  f.fill(0,0,w,h,' ',{fg:7,bg:0});
  const put=(x,y,str,fg,bg=0)=>f.put(x,y,str,{fg,bg});
  const center=(y,str,fg,bg)=>put((w-str.length)>>1,y,str,fg,bg);
  const wide=w>=65,finished=s.stage==='end'||s.stage==='lost';
  const level='L'+s.growth.level,place=captions[s.stage];
  const name=' ASHWING ',badge=' '+place+' ';
  const bar=(x,y,n,value,max,color)=>{
    const lit=Math.ceil(n*value/max);
    put(x,y,'█'.repeat(lit),color);
    put(x+lit,y,'░'.repeat(n-lit),color);
  };
  put(0,0,name,15,1);
  if (h<6) {
    put(10,0,'T '+labels[slot],14);
    put(21,0,auto?'V stop':'V auto',11);
  } else {
    put(9,0,'▓▒░',1);
    center(0,labels[slot],14);
  }
  put(w-badge.length,0,badge,15,s.stage==='duel'?1:4);
  put(w-badge.length-3,0,level,11);
  if (wide && h>=6) {
    put(14,0,'GOLD '+s.hero.balances.gold,11);
    put(w-badge.length-14,0,s.growth.xp+' XP',7);
  }
  const n=Math.min(19,Math.floor((w-23)/2));
  put(0,1,'HP '+String(s.hp).padStart(2),s.hp<=6?9:10);
  bar(6,1,n,s.hp,maxHP,s.hp<=6?9:10);
  center(1,'MP '+s.power.resources.mana+'/4',14);
  bar(w-6-n,1,n,s.enemy,maxEnemy,9);
  put(w-5,1,'DR '+String(s.enemy).padStart(2),9);
  if (w>=70 && s.stage==='duel') {
    if (s.playerStatus.active.length) put(8+n,1,'TOX',10);
    if (s.dragonStatus.active.length) put(w-12-n,1,'BURN',11);
  }

  const [main,detail]=describe(s);
  center(h-3,main,s.stage==='lost'?9:11);
  center(h-2,notice||detail,notice?9:s.stage==='end'?10:7);
  const choices=finished?[{text:'Play again'}]:options(s);
  const gap=wide?'     ':'  ';
  const total=choices.reduce((n,c)=>n+3+c.text.length,0)+gap.length*(choices.length-1);
  let x=(w-total)>>1;
  for (const [i,choice] of choices.entries()) {
    put(x,h-1,' '+keys[i]+' ',choice.disabled?7:0,choice.disabled?0:focus===i?3:6);
    put(x+3,h-1,choice.text,choice.disabled?8:focus===i?11:15);
    x+=choice.text.length+3+gap.length;
  }
  const controls=(auto?'V stop':'V auto')+'   T tier   R reset   Q quit';
  if (h>=6) center(2,controls,7);
  if (h>=7) {
    const gear=s.hero.inventory.equipped;
    const item=gear.body?'Scale mail':gear.charm?'Fire lens':'No gear';
    const hand=gear.hand?'Sunblade':'Steel';
    center(3,hand+'   '+item+'   '+s.hero.balances.gold+' gold',14);
  }
  if (h>=8) {
    const skill=s.growth.ranks.edge?'Edge':s.growth.ranks.guard?'Guard':'Untrained';
    center(4,'Turn '+s.turn+'    '+s.growth.xp+' XP    '+skill,7);
  }
  if (h>=9) center(5,'░▒▓  '+(s.stage==='duel'?'CINDER BRIDGE':'THE ASHEN VALE')+'  ▓▒░',12);
  if (h>=10) center(6,finished?'X restarts   V plays a guided run':
    s.stage==='duel'?'Slash +1 MP   Flare 3 MP   Guard +2':
    s.knowsEgg?'The last egg needs warmth.':'Tell Mara your choice.',7);
  if (h>=11) center(7,'─'.repeat(w-4),4);
  const sentence=text=>text.trim().replace(/([^.!?])$/,'$1.');
  return {frame:f,summary:'ASHWING. '+labels[slot]+'. '+place+'. Level '+s.growth.level+
    '. HP '+s.hp+' of '+maxHP+'. Mana '+s.power.resources.mana+' of 4. Dragon '+s.enemy+' of '+maxEnemy+
    '. Gold '+s.hero.balances.gold+'. '+sentence(main)+' '+sentence(notice||detail)+' '+
    choices.map((c,i)=>sentence(keys[i]+' '+c.text+(c.disabled?' unavailable':''))).join(' ')+' '+controls};
}

export default function ashwing(ui) {
  let s=start(),auto=false,focus=0,notice='',age=0,time=0,screen;
  let selected=ui.capabilities.graphicsMode==='web'?'ansi16':presentationTier(ui.capabilities);
  function tierAt(step=0) {
    const caps=ui.capabilities, choices=presentationTiers(caps,caps.graphicsMode==='web'?'web':'text');
    const tier=choices.includes(selected)?selected:presentationTier(caps);
    return choices[(choices.indexOf(tier)+step)%choices.length];
  }
  function reset() { s=start();focus=age=time=0;notice='';auto=false; }
  function play(id) {
    const next=choose(s,id);
    if (next===s) {
      notice='Flare recharging. Try X or C.';
      return;
    }
    s=next;notice='';age=focus=0;
    if (!options(s).length) auto=false;
  }
  return runView(ui,({cols,rows,simulation})=>{
    if (auto || (!ui.reducedMotion && age<8)) simulation.resume(); else simulation.pause();
    if (cols<40 || rows<14) return h(Text,{},'Need 40x14. Q quits.');
    const tier=tierAt(),slot=tiers.indexOf(tier);
    const w=Math.min(144,cols),left=(cols-w)>>1;
    const height=Math.min(rows,Math.round(w*.30)+11),pad=(rows-height)>>1;
    const hud=Math.min(11,Math.max(height>=16?6:5,height-Math.round(w*.29)));
    const hArt=height-hud;
    const {frame,summary}=panel(s,w,hud,slot,auto,focus,notice);
    const progress=ui.reducedMotion?1:Math.min(age/7,1);
    const alt=()=>['shop','forge','skill'].includes(s.stage)?'Rook at the furnace.':
      s.stage==='end'?s.ending+' ending.':'Rook faces Ashwing on the bridge.';
    const body=slot===3?
      h(Bitmap,{w,h:hArt,x:left,y:pad+2,describe:alt,
        frame:bitmap(s,time,progress,ui.reducedMotion,screen??=createRenderer2D(size))}):
      h(Surface,{w,h:hArt,x:left,y:pad+2,describe:alt,
        frame:cells(s,tier,w,hArt,time,progress,ui.reducedMotion)});
    // Two header rows, scene, then the remainder of the same text panel.
    const band=(from,count,y,describe)=>{
      const surface=createSurface(w,count);
      for (let j=0;j<count;j++) for (let i=0;i<w;i++) {
        const q=(from+j)*w+i;
        surface.set(i,j,frame.ch[q],frame.fg[q],frame.bg[q]);
      }
      return h(Surface,{w,h:count,x:left,y,frame:surface,describe});
    };
    return h(Layer,{w:cols,h:rows},band(0,2,pad,()=>summary),body,
      band(2,hud-2,pad+2+hArt,()=>''));
  },{
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      if (ch==='q' || key.name==='escape') return ctx.exit();
      if (ch==='t') { selected=tierAt(1);return; }
      if (ch==='r') return reset();
      const list=options(s);
      if (ch==='v') {
        if (!list.length) reset();
        auto=!auto;age=0;
        return;
      }
      const delta=['right','down'].includes(key.name)?1:['left','up'].includes(key.name)?-1:0;
      if (delta && list.length) {
        auto=false;
        do { focus=(focus+delta+list.length)%list.length; } while (list[focus].disabled);
        return;
      }
      const i=key.name==='enter'?focus:keys.indexOf(ch?.toUpperCase());
      if (i===0 && !list.length) return reset();
      if (list[i]) {auto=false;play(list[i].id);}
    },
    simulation:{tickRate:10,maxFPS:10,update() {
      age++;time++;
      if (auto && age>=(s.stage==='duel'?11:15)) play(recommend(s));
    }},
  });
}

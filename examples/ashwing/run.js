// Ashwing is a turn-based game. All inputs (including the pilot) pass
// through the same choices. Rendering never advances a quest or a clock.
import {applyDamage,stepProjectile} from '@lowtolerance/taf/game/combat';
import {createAbilities,useAbility,advanceAbilities,checkAbility} from '@lowtolerance/taf/game/abilities';
import {createStatuses,applyStatus,advanceStatuses,clearStatus,statusValue} from '@lowtolerance/taf/game/status';
import {createInventory,equipItem} from '@lowtolerance/taf/game/inventory';
import {createVendor,createTrader,buyItem} from '@lowtolerance/taf/game/economy';
import {createProgression,gainExperience,learnSkill} from '@lowtolerance/taf/game/progression';
import {createQuests} from '@lowtolerance/taf/game/quests';
import {createDialogue} from '@lowtolerance/taf/game/dialogue';
import {createFactions} from '@lowtolerance/taf/game/factions';
import {createWorkshop} from '@lowtolerance/taf/game/crafting';

const town=createFactions(['Vale','Brood']);
const story=createDialogue({
  offer:{speaker:'Mara',text:'Ashwing stole our winter fire.',choices:[
    {id:'accept',text:'Take oath',to:'shop'},{id:'ask',text:'Why?',to:'egg'}]},
  egg:{speaker:'Mara',text:'Her last egg was freezing.',choices:[
    {id:'accept',text:'Help both',to:'shop'}]},
  shop:{text:'8 gold. Mail blocks 2. Lens adds fire.',choices:[
    {id:'mail',text:'Mail 6g',to:'forge',when:{gold:{min:6}}},
    {id:'lens',text:'Lens 5g',to:'forge',when:{gold:{min:5}}}]},
  forge:{text:'2 iron + 1 coal makes a sunblade.',choices:[
    {id:'craft',text:'Forge blade',to:'skill'}]},
  skill:{text:'Level 2! Train one skill.',choices:[
    {id:'edge',text:'Slash +2',to:'duel'},{id:'guard',text:'Armor +1',to:'duel'}]},
  duel:{text:'Duel on the cinder bridge.'},
  fate:{text:'Ashwing yields. Where goes the fire?',choices:[
    {id:'vale',text:'Vale',to:'vale'},{id:'brood',text:'Nest',to:'brood'},
    {id:'share',text:'Share',to:'share',when:{knowsEgg:true,level:{min:3}}}]},
  vale:{text:'Hearths blaze. The nest falls silent.'},
  brood:{text:'An egg cracks. The valley goes dark.'},
  share:{text:'One spark hatches. One lights a town.'},
});
const quests=createQuests({
  smith:{objectives:{buy:1,craft:1}},
  fire:{requires:['smith'],objectives:{yield:1}},
  oath:{requires:['fire'],objectives:{settle:1}},
});
const items={iron:{stack:8},coal:{stack:8},blade:{slot:'hand'},mail:{slot:'body'},lens:{slot:'charm'}};
const pack=stock=>createInventory({items,containers:{bag:5},stock:{bag:stock}});
const forge=createWorkshop({blade:{ingredients:{iron:2,coal:1},products:{blade:1}}});
const threats=[['Claw',6],['Breath',14],['Venom',5],['Claw',7],['Breath',15]];
export const maxHP=24,maxEnemy=49;

export function start() {
  const hero=createTrader({inventory:pack({iron:2,coal:1}),balances:{gold:8}});
  const vendor=createVendor({inventory:pack({mail:1,lens:1}),balances:{gold:0},
    prices:{mail:{currency:'gold',buy:6,sell:3},lens:{currency:'gold',buy:5,sell:2}}});
  return {stage:'offer',node:story.start('offer'),knowsEgg:false,hero,vendor,
    log:quests.start(),rep:town.relate(town.start(),'Vale','Brood','hostile'),
    growth:createProgression({thresholds:[10,30],skills:{edge:{max:1},guard:{max:1}}}),
    power:createAbilities({mana:4}),playerStatus:createStatuses(),dragonStatus:createStatuses(),
    hp:maxHP,enemy:maxEnemy,turn:0,action:'',event:'',ending:null};
}

const facts=s=>({knowsEgg:s.knowsEgg,gold:s.hero.balances.gold,level:s.growth.level});
const threat=s=>threats[s.turn%threats.length];
const flare=s=>({id:'flare',cost:{mana:3},cooldown:3,
  effects:[{kind:'bolt',power:s.hero.inventory.equipped.charm==='lens'?15:10},{kind:'burn',power:2}]});
const armor=s=>(s.hero.inventory.equipped.body==='mail'?2:0)+(s.growth.ranks.guard??0);
const slash=s=>(s.hero.inventory.equipped.hand==='blade'?7:2)+2*(s.growth.ranks.edge??0);

export function options(s) {
  if (s.stage==='lost' || s.stage==='end') return [];
  if (s.stage!=='duel') return story.view(s.node,facts(s)).choices;
  const {ready,cooldown}=checkAbility(s.power,flare(s));
  return [{id:'slash',text:'Slash'},
    {id:'flare',text:ready?'Flare':cooldown?'Wait '+cooldown:'Need 3',disabled:!ready},
    {id:'brace',text:'Guard'}];
}

export function describe(s) {
  if (s.stage==='lost') return ['FALLEN','The bridge belongs to Ashwing.'];
  if (s.stage==='duel') {
    const [attack,damage]=threat(s);
    const alert=attack==='Breath'?'Guard!':attack==='Venom'?'Guard stops poison':'';
    return [attack+' '+damage+' next'+(alert?'  '+alert:''),s.event];
  }
  const view=story.view(s.node,facts(s));
  if (s.stage==='end') return [view.text,s.ending==='share'?'Vale and Brood allied  +30 each':
    (s.ending==='vale'?'Vale':'Brood')+' allied +30  /  '+(s.ending==='vale'?'Brood':'Vale')+' -30'];
  const details={offer:'Recover the flame on Cinder Bridge.',egg:'A shared flame could save them both.',
    shop:'Choose one item to buy and equip.',forge:'Equipped '+s.action+'   Gold '+s.hero.balances.gold,
    skill:'Sunblade forged    +10 XP',fate:'Level 3   +20 XP   Honor your oath.'};
  return [(view.speaker?view.speaker+'  ':'')+view.text,details[s.stage]];
}

function duel(s,id) {
  const guard=id==='brace',cast=id==='flare' && useAbility(s.power,flare(s));
  let dragon=s.dragonStatus,player=s.playerStatus,damage=0;
  if (cast) {
    const [bolt,burn]=cast.effects;
    // The bolt passes completely through the head in one turn. Sweep
    // against the same bridge coordinates used for the flight animation.
    const impact=stepProjectile({x:22,y:19,w:3,h:2,vx:52,vy:0,ttl:1},
      [{id:'ashwing',x:46,y:12,w:23,h:14}]);
    if (impact.hit==='ashwing') {
      damage=bolt.power;
      dragon=applyStatus(dragon,{id:'burn',duration:2,damage:burn.power,modifiers:{armor:-1}});
    }
  } else if (!guard) damage=slash(s);
  if (guard) {
    player=clearStatus(player,'poison');
    player=applyStatus(player,{id:'shield',duration:1,modifiers:{armor:16}});
  }
  const strike=applyDamage({hp:s.enemy,armor:statusValue(dragon,'armor',2)},damage);
  const fire=advanceStatuses(dragon),enemy=Math.max(0,strike.hp-fire.damage);
  const [move,strength]=threat(s);
  const counter=applyDamage({hp:s.hp,armor:statusValue(player,'armor',armor(s))},enemy?strength:0);
  if (enemy && move==='Venom' && !guard) player=applyStatus(player,{id:'poison',duration:3,damage:1});
  const venom=advanceStatuses(player);
  const hp=Math.max(0,counter.hp-(enemy?venom.damage:0));
  const power=advanceAbilities(cast?cast.state:s.power,{mana:guard?2:1});
  const event=(guard?'Blocked '+counter.blocked:'Hit '+(s.enemy-enemy))+
    (fire.damage?'  Burn':'')+(venom.damage?'  Poison':'')+(hp<s.hp?'  HP -'+(s.hp-hp):'  Safe');
  const out={...s,turn:s.turn+1,action:id,enemy,hp,power,dragonStatus:fire.state,playerStatus:venom.state,event};
  if (!hp) return {...out,stage:'lost'};
  if (enemy) return out;
  return {...out,stage:'fate',node:story.start('fate'),growth:gainExperience(s.growth,20),
    log:quests.accept(quests.trigger(s.log,'yield'),'oath')};
}

// Invalid input leaves the turn, clock, inventory and all rewards untouched.
export function choose(s,id) {
  if (!options(s).some(c=>c.id===id && !c.disabled)) return s;
  if (s.stage==='duel') return duel(s,id);
  const node=story.choose(s.node,id,facts(s));
  const out={...s,stage:node.node,node,action:id};
  if (id==='ask') return {...out,knowsEgg:true};
  if (id==='accept') return {...out,log:quests.accept(s.log,'smith')};
  if (s.stage==='shop') {
    const {hero,vendor}=buyItem(s.hero,s.vendor,{item:id,container:'bag',store:'bag'});
    return {...out,hero:{...hero,inventory:equipItem(hero.inventory,'bag',id)},vendor,
      log:quests.trigger(s.log,'buy')};
  }
  if (id==='craft') {
    const made=forge.start(forge.open(s.hero.inventory),'bag','blade');
    return {...out,hero:{...s.hero,inventory:equipItem(made.inventory,'bag','blade')},
      log:quests.accept(quests.trigger(s.log,'craft'),'fire'),growth:gainExperience(s.growth,10)};
  }
  if (s.stage==='skill') return {...out,growth:learnSkill(s.growth,id),event:'Flare costs 3 mana. Guard restores 2.'};
  let rep=town.adjust(s.rep,'Vale',id==='brood'?-30:30);
  rep=town.adjust(rep,'Brood',id==='vale'?-30:30);
  if (id==='share') rep=town.relate(rep,'Vale','Brood','allied');
  return {...out,stage:'end',ending:id,rep,log:quests.trigger(s.log,'settle')};
}

export function recommend(s) {
  switch (s.stage) {
    case 'offer':return 'ask';
    case 'duel':
      if (threat(s)[0]==='Breath' && s.enemy>slash(s)-2) return 'brace';
      return options(s)[1].disabled?'slash':'flare';
    case 'fate':return s.knowsEgg?'share':'vale';
    default:return options(s)[0]?.id;
  }
}

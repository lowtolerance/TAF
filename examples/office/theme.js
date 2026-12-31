// One palette per mode. Every editor derives its colors from here.
import { interfaceTier } from '@lowtolerance/taf/ui/progressive';
import { nearest256 } from '@lowtolerance/taf/term/caps';
import { hex } from '@lowtolerance/taf/term/screen';

const read = map => Object.fromEntries(Object.entries(map).map(([k,v]) => [k,Array.isArray(v) ? v.map(hex) : hex(v)]));
const modes = {
  night:read({
    bar:'10151c', barInk:'93a3b5', barHigh:'ffffff', desk:'151b23', paper:'1d252f', alt:'222b36', raised:'2a3542', edge:'3d4c5d',
    ink:'d5dde6', head:'ffffff', strong:'ffffff', soft:'b3bfcc', dim:'8595a9', rule:'344150', axis:'607186',
    code:'27323f', codeInk:'f0c674', link:'7cb8ff', select:'2f5fa8', onSelect:'ffffff', find:'6a5416', bad:'ff8080', good:'53c556',
    series:['338ced','e76624','00a888','d28e05','e24d8b','0aac23','9887ef','eb6263'],
    fills:['1d252f','4d4213','1d4430','1f3e63','592b30','43325f','3a4552','5a3b1c'],
    write:'5ba4ff', grid:'3ecb80', deck:'ff935a', base:'ad96ff', onAccent:'0b1117',
  }),
  day:read({
    bar:'1f2a37', barInk:'a3b1c0', barHigh:'ffffff', desk:'dbe1e8', paper:'fbfcfd', alt:'f2f5f8', raised:'ffffff', edge:'a9b6c4',
    ink:'24303d', head:'0f1a26', strong:'0b1420', soft:'46566a', dim:'637387', rule:'ccd5de', axis:'8b9aab',
    code:'eaeff4', codeInk:'8f3a12', link:'1757ac', select:'b9d6fb', onSelect:'0b1420', find:'ffe08a', bad:'b3261e', good:'006c10',
    series:['257de0','f47230','00b894','f2a600','ee7fac','008a17','6a4ce2','ec4647'],
    fills:['fbfcfd','fff0b3','cdeeda','d3e6fc','fbd5d5','e4dbfb','dfe5ec','ffdfc2'],
    write:'1b64be', grid:'0a7a45', deck:'b8480f', base:'5f43d0', onAccent:'ffffff',
  }),
};
export const kinds = ['write','grid','deck','base'];
const themes = {};
for (const [name,colors] of Object.entries(modes)) {
  themes[name] = {...colors,name};
  for (const kind of kinds) themes[name][kind+'Theme'] = {...colors,name,accent:colors[kind]};
}
/** Colors for an editor. The same object is returned each time, so layouts can cache on it. */
// Classic ANSI uses the high bit of foreground colors for brightness, but
// its backgrounds have eight colors. Keep text readable on dark accents.
// Foreground swatches and the dark papers behind selected cards are
// independent. A CP437 terminal cannot use bright ink as a background.
const accents = {write:4,grid:2,deck:1,base:5};
const shared = {
  bar:4,barInk:7,barHigh:15,select:4,onSelect:15,find:3,onAccent:15,card:accents,
  fills:[0,3,2,4,1,5,6,3],series:[12,9,14,11,13,10,15,7],
};
const native = {
  night:{...shared,desk:0,paper:0,alt:4,raised:6,edge:7,ink:7,head:15,strong:15,
    soft:7,dim:7,rule:8,axis:7,code:0,codeInk:11,link:14,bad:9,good:10,
    write:14,grid:10,deck:9,base:13},
  day:{...shared,...accents,desk:7,paper:7,alt:6,raised:7,edge:0,ink:0,head:0,strong:0,
    soft:0,dim:0,rule:8,axis:0,code:7,codeInk:1,link:4,bad:1,good:2,fills:[7,3,2,4,1,5,6,3]},
};
const cache = new Map();
export function themeFor(mode, kind, encoding, caps) {
  const theme = kind ? themes[mode][kind+'Theme'] : themes[mode];
  const tier = encoding==='cp437' ? 0 : caps ? interfaceTier(caps) : 2;
  if (tier===2 || tier===3 && mode==='day') return theme;
  const key = [tier,mode,kind].join('/');
  if (cache.has(key)) return cache.get(key);
  let colors;
  if (!tier) colors = {...native[mode],name:mode};
  else {
    colors = {...theme};
    if (tier===1) for (const [k,v] of Object.entries(modes[mode]))
      colors[k] = Array.isArray(v) ? v.map(nearest256) : nearest256(v);
    const swatches = tier===3 ? ['85c5ff','72eda2','ffb581','c8afff'].map(hex)
      : mode==='day' ? [25,22,130,54] : [75,78,215,147];
    kinds.forEach((name,i)=>{colors[name]=swatches[i];});
  }
  colors.accent=colors[kind];
  colors.accentPaper=colors.card?.[kind] ?? colors.accent;
  cache.set(key,colors);
  return colors;
}

const slide = map => ({...modes.night,...read(map)});
export const slideThemes = {
  midnight:slide({paper:'0f1b33',ink:'dbe6f7',head:'ffffff',strong:'ffffff',soft:'b4c5de',dim:'8297b8',rule:'2c4067',axis:'5c74a0',accent:'5cc8ff',onAccent:'06121f',code:'1a2a4a',codeInk:'ffd479',link:'8fd6ff'}),
  paper:slide({paper:'faf7f0',ink:'2f2a24',head:'14110d',strong:'000000',soft:'574f45',dim:'776d60',rule:'d9d0c0',axis:'a2968a',accent:'b3341f',onAccent:'ffffff',code:'efe9dc',codeInk:'7a3410',link:'8f2a18',select:'f2c9a8',onSelect:'14110d',find:'ffe08a',
    series:['257de0','f47230','00b894','f2a600','ee7fac','008a17','6a4ce2','ec4647']}),
  signal:slide({paper:'14110f',ink:'eee6dd',head:'ffb454',strong:'ffffff',soft:'cfc3b5',dim:'9b8d7d',rule:'41372d',axis:'74665a',accent:'ff7a1a',onAccent:'14110f',code:'26201b',codeInk:'ffd08a',link:'ffb454'}),
  forest:slide({paper:'10241c',ink:'dcebe2',head:'ffffff',strong:'ffffff',soft:'b5cdbf',dim:'86a596',rule:'2b4a3c',axis:'5d8372',accent:'7ee08a',onAccent:'0a1a12',code:'1b362b',codeInk:'f1d488',link:'9be8a5'}),
  mono:slide({paper:'000000',ink:'e2e2e2',head:'ffffff',strong:'ffffff',soft:'bdbdbd',dim:'8c8c8c',rule:'3a3a3a',axis:'6a6a6a',accent:'ffffff',onAccent:'000000',code:'1f1f1f',codeInk:'ffffff',link:'ffffff',select:'5a5a5a',
    series:['e8e8e8','9a9a9a','c4c4c4','757575','f5f5f5','868686','b0b0b0','d6d6d6']}),
};

/** The TAF theme roles used by dialogs. */
export const roles = c => ({
  base:{fg:c.ink,bg:c.raised}, box:{fg:c.edge}, title:{fg:c.head,at:1}, field:{fg:c.head,bg:c.name === 'day' ? c.code : c.paper},
  button:{fg:c.ink}, focus:{fg:c.onAccent,bg:c.accent}, selected:{fg:c.head,bg:c.code}, placeholder:{fg:c.dim}, disabled:{fg:c.dim}, error:{fg:c.bad},
});

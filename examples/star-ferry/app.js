import {Bitmap, Layer, Surface, Text, createElement as h, createSurface,
  presentationTier,presentationTiers, runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createGame,createNavGrid} from '@lowtolerance/taf/game';
import {assets} from './charts.js';
import {textChart,pixelChart} from './art.js';

export const touchPad = {buttons:[{key:'v',label:'Pilot'},{key:'t',label:'Tier'}],system:[{key:'r',label:'Reset'},{key:'q',label:'Quit'}]};
export const gamepad = {left:'left',right:'right',up:'up',down:'down',start:'r',east:'q'};
const directions = {left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]};
const star = (x,y)=>({prefab:'star',components:{position:{x,y}}});
const launch = {x:1,y:4};
const charts = {
  inlet:{entities:[{prefab:'ferry'},star(3,2),star(9,6)]},
  sound:{entities:[star(4,6),star(10,2)]},
};

export function voyage() {
  const game = createGame({
    prefabs:{
      ferry:{components:{persistent:true,position:launch,sprite:'ferry',cargo:0}},
      star:{components:{sprite:'star',pickup:true}},
    },
    scenes:charts,
  });
  game.enter('inlet');
  const {world} = game;
  const [boat] = world.query('cargo');
  const position = id=>world.get(id,'position');
  const tile = (x,y)=>assets.tile(game.scene,x,y);
  const remaining = ()=>world.query('pickup');
  const arrived = ()=>tile(position(boat).x,position(boat).y)==='dock';
  function open(x,y) {
    if (x<0 || x>=15 || y<0 || y>=9) return false;
    const cell = tile(x,y);
    return cell!=='reef' && (cell!=='dock' || !remaining().length);
  }
  world.system('sail',(_world,[dx,dy])=>{
    const {x,y} = position(boat);
    if (open(x+dx,y+dy)) world.set(boat,'position',{x:x+dx,y:y+dy});
  });
  world.system('collect',()=>{
    const {x,y} = position(boat);
    for (const id of remaining()) if (position(id).x===x && position(id).y===y) {
      world.destroy(id);
      world.set(boat,'cargo',world.get(boat,'cargo')+1);
    }
  });
  function move(name) {
    if (arrived()) return;
    game.step(directions[name]);
    if (arrived() && game.scene==='inlet') {
      game.enter('sound');
      world.set(boat,'position',launch);
    }
  }
  function describe() {
    const {x,y} = position(boat);
    const moves = Object.keys(directions).filter(key=>{
      const [dx,dy] = directions[key];
      return open(x+dx,y+dy);
    });
    const targets = remaining().map(id=>position(id).x+','+position(id).y);
    return 'Ferry at '+x+','+y+'. '+(arrived() ? 'Docked.' :
      (targets.length ? 'Stars at '+targets.join(' and ') : 'Dock at 14,4')+'. Open '+moves.join(', ')+'.');
  }
  return {game,boat,position,tile,move,describe,arrived,remaining};
}

// Ask the same navigation grid for a new course after a manual detour.
export function nextMove(trip) {
  if (trip.arrived()) return null;
  const targets=trip.remaining().map(trip.position);
  if (!targets.length) targets.push({x:14,y:4});
  const grid=createNavGrid({width:15,height:9,cost:(x,y)=>trip.tile(x,y)==='reef'?0:1});
  const here=trip.position(trip.boat);
  const route=targets.map(p=>grid.path(here,p)).sort((a,b)=>a.cost-b.cost)[0];
  const next=route.points[1];
  return Object.keys(directions).find(key=>{
    const [dx,dy]=directions[key];
    return here.x+dx===next.x && here.y+dy===next.y;
  });
}

const tiers=['ansi16','indexed256','truecolor','graphics'];
const labels=['ANSI 16','ANSI 256','RGB','PIXEL'];
export default function starFerry(ui) {
  let trip=voyage(),screen,auto=false,tick=0,selected=ui.capabilities.graphicsMode==='web'?'ansi16':presentationTier(ui.capabilities);
  function tierAt(step=0) {
    const caps=ui.capabilities, choices=presentationTiers(caps,caps.graphicsMode==='web'?'web':'text');
    const tier=choices.includes(selected)?selected:presentationTier(caps);
    return choices[(choices.indexOf(tier)+step)%choices.length];
  }
  const sail=name=>{
    trip.move(name);
    if (!ui.reducedMotion) tick++;
    if (trip.arrived()) auto=false;
  };
  return runView(ui,({cols,rows,simulation})=>{
    if (auto) simulation.resume(); else simulation.pause();
    if (cols<30 || rows<12) return h(Text,{},'Need 30x12. Q quits.');
    const {game,boat,describe}=trip,{world,scene}=game;
    const tier=tierAt(),slot=tiers.indexOf(tier);
    const row=(y,fg,text,bg=0)=>h(Text,{w:cols,h:1,y,fg,bg,align:'center'},text);
    const title=['STAR FERRY',labels[slot],scene==='inlet'?'Inlet':'Sound',world.get(boat,'cargo')+'/4'].join(cols<36?' ':'  ');
    const header=createSurface(cols,1),accent=scene==='inlet'?4:5;
    const cargo=(scene==='inlet'?'Inlet':'Sound')+' '+world.get(boat,'cargo')+'/4';
    header.fill(0,0,cols,1,' ',{fg:7,bg:0});
    header.put(0,0,'STAR FERRY',{fg:15,bg:accent});
    header.put((cols-labels[slot].length)>>1,0,labels[slot],{fg:14,bg:0});
    header.put(cols-cargo.length,0,cargo,{fg:11,bg:0});
    if (cols>=54) {
      header.put(10,0,'▓▒░',{fg:accent,bg:0});
      for (let i=0;i<4;i++) header.set(cols-18+2*i,0,i<world.get(boat,'cargo')?'■':'░',11,0);
    }
    const goal=trip.arrived()?'All four stars delivered!':
      trip.remaining().length?'Collect both gold stars':'Sail to the green dock';
    const w=Math.min(150,cols),height=Math.min(64,rows-3);
    return h(Layer,{w:cols,h:rows},
      h(Surface,{w:cols,h:1,frame:header,describe:()=>title}),
      tier==='graphics'
        ? h(Bitmap,{y:1,w:cols,h:rows-3,describe,frame:pixelChart(trip,
          screen??=createRenderer2D({width:120,height:72,tier}),tick)})
        : h(Surface,{x:(cols-w)>>1,y:1+((rows-height-3)>>1),w,h:height,describe,frame:textChart(trip,tier,w,height,tick)}),
      row(rows-2,11,(auto?'AUTO  ':'')+goal),
      row(rows-1,14,cols>=40?'WASD move  V pilot  T tier  R new  Q':'WASD  V pilot  T tier  R  Q'));
  },{
    actions:{left:['left','a'],right:['right','d'],up:['up','w'],down:['down','s']},
    onAction({name,phase}) { if (phase!=='release') {auto=false;sail(name);} },
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      if (ch==='r') {auto=false;trip=voyage();}
      if (ch==='v') {
        if (trip.arrived()) trip=voyage();
        auto=!auto;
      }
      if (ch==='t') selected=tierAt(1);
      if (ch==='q' || key.name==='escape') ctx.exit();
    },
    simulation:{tickRate:5,maxFPS:5,update() {
      if (auto) sail(nextMove(trip));
    }},
  });
}

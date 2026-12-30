import {Bitmap, Layer, Surface, Text, createElement as h, createSurface,
  presentationTier, runView} from '@lowtolerance/taf';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createGame} from '@lowtolerance/taf/game';
import {assets} from './charts.js';

export const touchPad = {buttons:[{key:'r',label:'Restart'},{key:'q',label:'Quit'}]};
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

function textChart(trip,tier) {
  const frame = createSurface(30,9);
  const {world} = trip.game;
  function paint(id,x,y) {
    const {glyph,fg} = assets.cell(id,tier);
    frame.set(2*x,y,glyph,fg,0);
  }
  for (let y=0;y<9;y++) for (let x=0;x<15;x++) {
    paint(trip.tile(x,y) ?? ((x+2*y)%5 ? 'water' : 'ripple'),x,y);
  }
  for (const id of world.query('sprite')) {
    const {x,y} = trip.position(id);
    paint(world.get(id,'sprite'),x,y);
  }
  return frame;
}

function pixelChart(trip,screen) {
  const {world,scene} = trip.game;
  screen.begin({background:scene==='inlet'?0x102956:0x22174c});
  for (let i=0;i<62;i++) screen.rect(i*47%118,i*19%72,3,1,0x205179);
  screen.tiles(assets.tilemap(scene,'graphics'));
  for (const id of world.query('sprite')) {
    const {x,y} = trip.position(id);
    screen.sprite(assets.sprite(world.get(id,'sprite'),'graphics'),8*x,8*y)
      .light(8*x+4,8*y+4,13,.55);
  }
  return screen.finish();
}

export default function starFerry(ui) {
  let trip = voyage(), screen;
  return runView(ui,({cols,rows})=>{
    if (cols<30 || rows<12) return h(Text,{},'Need 30x12. Q quits.');
    const {game,boat,describe} = trip, {world,scene} = game;
    const caps = ui.capabilities;
    // Mixed pixels and live text require an in-page image region.
    const tier = presentationTier(caps,caps.graphicsMode==='web' ? 'web' : 'text');
    const row = (y,fg,text)=>h(Text,{w:cols,h:1,y,fg,bg:0,align:'center'},text);
    const title = 'STAR FERRY   '+(scene==='inlet'?'Inlet':'Sound')+'   '+world.get(boat,'cargo')+'/4';
    const goal = trip.arrived() ? 'All four stars delivered!' :
      trip.remaining().length ? 'Collect * to open the dock >' : 'Stars aboard! Sail to >';
    const pad = tier==='graphics' ? 0 : (rows-12)>>1;
    return h(Layer,{w:cols,h:rows},
      row(Math.max(0,pad-1),11,title),
      tier==='graphics'
        ? h(Bitmap,{y:1,w:cols,h:rows-3,describe,frame:pixelChart(trip,
          screen??=createRenderer2D({width:120,height:72,tier}))})
        : h(Surface,{x:(cols-30)>>1,y:1+pad,w:30,h:9,describe,frame:textChart(trip,tier)}),
      row(rows-2-Math.max(0,pad-1),14,goal),
      row(rows-1-Math.max(0,pad-1),15,cols>=40?'Arrows or WASD steer   R reset   Q quit':'Arrows steer  R reset  Q quit'));
  },{
    actions:{left:['left','a'],right:['right','d'],up:['up','w'],down:['down','s']},
    onAction({name,phase}) { if (phase!=='release') trip.move(name); },
    onKey({key},ctx) {
      const ch = key.ch?.toLowerCase();
      if (ch==='r') trip = voyage();
      if (ch==='q' || key.name==='escape') ctx.exit();
    },
  });
}

// The same controller runs on the keyboard, the touch pad and the route finder.
import {createElement as h, Bitmap, Layer, Text, presentationTier, runView} from '@lowtolerance/taf';
import {createRenderer2D, createSprite, createTilemap, createParticles} from '@lowtolerance/taf/2d';
import {createPlatformer} from '@lowtolerance/taf/platformer';
import {solveLevel} from '@lowtolerance/taf/levels';

export const touchPad={buttons:[{key:'z',label:'Jump'},{key:'x',label:'Dash'}],
  system:[{key:'v',label:'Solve'},{key:'r',label:'Reset'}]};
export const gamepad={south:'z',west:'x',start:'r',north:'v'};
const map=[
  '                    ',
  '                    ',
  '                    ',
  '                    ',
  '                    ',
  '               #####',
  '          ===  #####',
  '     ###       #####',
  '###  ###       #####',
  '###  ###       #####',
];
export const course={
  id:'lantern-run/1',
  create:()=>createPlatformer({tile:(x,y)=>x<0 || x>=20 ? '#' : map[y]?.[x],
    x:10,y:114,abilities:{dash:true}}),
  moves:[
    {name:'run',ticks:8,input:{right:true}},
    {name:'jump',ticks:8,input:{right:true,jump:true}},
    {name:'dash',ticks:8,input:{right:true,dash:true}},
    {name:'coast',ticks:8,input:{}},
  ],
  goal:s=>s.grounded && s.x>=277 && s.y===66,
  failed:s=>s.y>160,
  key:s=>[Math.round(s.x/4),Math.round(s.y/4),Math.round(s.vy),s.jumpHeld,s.dashUsed,s.dashTicks,s.grounded].join('/'),
  score:s=>s.x-s.y*.3+(s.grounded?16:0),
};
export const findPath=()=>solveLevel(course,{width:12,maxTicks:240,maxSteps:12000});

const hero=createSprite({palette:{a:0xff9a44,b:0xffefbe,c:0x482139,d:0xe04c3f},
  rows:['   aaaa   ','  abbbba  ',' abbbbbba ',' abbcbcba ',' abbcbcba ','  abbbba  ','ddddddddd ',
    'd aaaaad  ','  abaaba  ','  abaaba  ','  aaaaaa  ','  cc  cc  ','  bb  bb  ','  bb  bb  ']});
const tile=(bridge)=>createSprite({rows:['aaaaaaaaaaaaaaaa','bbbbbbbbbbbbbbbb','bbbcbbbbbbbcbbbb',
  ...Array.from({length:13},(_,i)=>bridge?'                ':i%6===0?'cccccccccccccccc':i<6?'bcccccccddcccccc':'ccccddcccccccccb')],
  palette:{a:0xf5c55a,b:0xbd5346,c:0x532f52,d:0x2c2245}});
const terrain=createTilemap({cols:20,rows:10,tiles:[tile(false),tile(true)],
  cells:[...map.join('')].map(t=>t==='#'?0:t==='='?1:-1)});
function scene(screen,state,dust) {
  const amber=0xffcf65;
  screen.begin({background:0x24183d});
  for (let y=0;y<96;y+=4) screen.rect(0,y,320,4,0x322047+(y/4)*0x050100);
  for (let i=1;i<46;i++) screen.rect(i*71%320,i*43%57,1,1,0xffe0b0);
  for (let y=-17;y<=17;y++) {
    const r=Math.round(Math.sqrt(289-y*y));
    if (r) screen.rect(216-r,34+y,2*r,1,0xffd884);
  }
  for (let i=0;i<20;i++) {
    const x=i*17,y=54+(i*13)%36;
    screen.rect(x,y,16,160-y,0x38244c).rect(x+2,y-4,12,5,0x38244c);
    for(let j=0;j<3;j++) screen.rect(x+2+4*j,y+5,2,5,0xb45b59);
  }
  screen.tiles(terrain).rect(284,46,2,34,0x1d102c).rect(280,44,10,13,amber)
    .rect(278,42,14,3,0x331736).rect(283,47,4,8,0xfff5cb).light(285,50,42,.9);
  screen.sprite(hero,state.x,state.y,{outline:0x12091d,flipX:state.facing<0})
    .light(state.x+5,state.y+5,25,.5);
  dust.draw(screen);
  return screen.finish({ambient:.84});
}
export default async function lanternRun(ui) {
  let screen;
  const hero=course.create(),dust=createParticles({gravity:.055});
  let tape=[],status='Reach the lantern',stopped=false;
  const taps={};
  function reset() {
    hero.reset();
    tape=[];
    stopped=false;
    status='Reach the lantern';
    for (const k in taps) taps[k]=0;
  }
  function solve() {
    reset();
    const result=findPath();
    if (result.status!=='solved') { status='No route found in budget'; return; }
    for (const {move,ticks} of result.route.steps)
      tape.push(...Array(ticks).fill(course.moves.find(m=>m.name===move).input));
    status='Verified replay • '+tape.length+' ticks';
  }
  return runView(ui,({cols,rows})=>{
    // Only replace the renderer when the host changes the presentation tier.
    const caps=ui.capabilities, tier=presentationTier(caps,caps.graphicsMode);
    if (screen?.tier!==tier) screen=createRenderer2D({width:320,height:160,tier,dither:true});
    const s=hero.state, title=cols<50?status:'LANTERN RUN   '+status;
    return h(Layer,{w:cols,h:rows},
      h(Bitmap,{w:cols,h:rows,frame:scene(screen,s,dust),describe:()=>status+'. '+(
        course.goal(s)?'At the lantern.':('Position '+Math.round(s.x)+', goal 277. '+(s.grounded?'Standing.':'Airborne.')))}),
      h(Text,{h:1,w:cols,align:'center',fg:11,bg:0},title),
      h(Text,{y:rows-1,h:1,w:cols,align:'center',fg:15,bg:0},
        cols<54?'Arrows  Z jump  X dash  V solve  R reset':'Arrows move   Z jump   X dash   V solve   R reset   Q quit'));
  },{
    actions:{left:['left','a'],right:['right','d'],jump:['z','space'],dash:['x']},
    onAction({name,phase}) { if (phase==='tap') taps[name]=name==='jump'?15:8; },
    onKey({key},ctx) {
      const k=key.ch?.toLowerCase()??key.name;
      if (k==='q'||k==='escape') ctx.exit();
      if (k==='r') reset();
      if (k==='v') solve();
    },
    simulation:{tickRate:60,maxFPS:ui.reducedMotion?10:30,maxSteps:6,update(dt,tick,queue,ctx) {
      dust.step();
      if (stopped) return;
      const replay=tape.length>0;
      const command=replay?tape.shift():Object.fromEntries(['left','right','jump','dash'].map(k=>{
        const down=ctx.actions.held(k)||taps[k]>0;
        if (taps[k]) taps[k]--;
        return [k,down];
      }));
      const s=hero.step(command);
      if (!ui.reducedMotion && (s.dashTicks || hero.events.includes('jump')))
        dust.emit({x:s.x+4,y:s.y+9,vx:-s.facing,vy:-1,life:14,color:0xffc945});
      if (course.goal(s)) {stopped=true; status=replay?'Route verified • R reset':'Lantern lit! R reset';}
      else if (course.failed(s)) {stopped=true; status='Missed! R reset or V solve';}
    }},
  });
}

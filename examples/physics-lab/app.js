import {describeInspector,drawInspector} from './inspector.js';
import {replayView} from './replay.js';
import {Bitmap,createElement as h,createSurface,presentationTiers,runView} from '@lowtolerance/taf';
import {createLab} from './lab.js';
import {createStage} from './stage.js';
import {createPanel} from './panel.js';

// The standalone web export retains the Type button for less common keys.
export const touchKeys=[
  {key:'left',label:'Left'},{key:'right',label:'Right'},{key:'s',label:'Action'},
  {key:'a',label:'Rally'},{key:'d',label:'2D / 3D'},{key:'u',label:'Undertow'},
  {key:'x',label:'Skyline'},{key:'y',label:'Foundry'},
];

const tiers=['ansi16','indexed256','truecolor','graphics'];
const names=['ANSI 16','256 COLOR','TRUECOLOR','PIXELS'];
const common=[
  'U Undertow  A Rally  M Breach Y Foundry',
  'Z Silkworks  X Skyline  D 2/3D  R reset',
  'P pause/run   N single step   T tier',
  'I inspect   [ ] select   J push',
  'V replay/live   H close help   Q quit',
];
const controls=[
  'Left / Right   Move the drop chute',
  'W / S          Change depth in 3D',
  'B / C          Drop ball / crate',
  'Space          Blast below chute',
  'K              Kick the rope weight',
  'G              Cycle gravity',
  ...common,
];
const courseKeys=[
  'Blast the wall. Reach the green exit.',
  'Left / Right   Walk and face',
  'Up / Down      Raise or lower aim',
  'W / S          Move in depth in 3D',
  'Space          Jump',
  'F / Enter      Fire a charge',
  ...common,
];
const rallyKeys=[
  'Drive over the dunes to the 82 m flag.',
  'Right / Left   Throttle / reverse',
  'Up / Down      Steer in 3D',
  'S              Brake',
  'MM is mean spring compression.',
  'A returns to the sandbox.',
  ...common,
];
const yardKeys=[
  'Send loads through the green gate.',
  'Left / Right   Move the crane',
  'Space or S     Release / reload dummy',
  'B / C          Drop ball / crate',
  'Up / Down      Choose material',
  'G              Reverse rotors',
  ...common,
];
const silkKeys=[
  '1 Flag    2 Jelly    3 Metal',
  'Up / Down      Change sample',
  'Space or S     Gust or launch',
  'Left / Right   Move the cutting guide',
  'C              Cut at the guide',
  'Z returns to the sandbox.',
  ...common,
];
const skyKeys=[
  'Fly through the yellow rings.',
  'Space / S  Climb  L/R  Slow / fast',
  '3D Up/Down  Far / near lane',
  'G  Skip to next 6 km district',
  '16 pilots. Extra callers spectate.',
  'X returns to the sandbox.',
  ...common,
];
const tideKeys=[
  'Float cargo to the green dock.',
  'Space or S  Fire    Up/Down  Aim',
  'L/R  Chute  B Buoy  C Soft crate',
  'G Current   W Gust  E Late correction',
  'K Save      L Load  R Restart',
  '60 seconds. U returns to the sandbox.',
  ...common,
];
const replayKeys=[
  'Only your view changes during replay.',
  'Left / Right   Scrub 5 frames',
  'P              Play / hold / restart',
  'N              Advance one sample',
  'I              Inspect recorded bodies',
  '[ / ]          Select a body',
  'T              Cycle display tier',
  'V              Return to live room',
  'H / Q          Close help / quit',
];
function silkStatus(bay,wide) {
  const {kind,guide,groups,gust,flash}=bay.fabric;
  const cut=flash?' CUT':gust?' GUST':'';
  return ' '+kind.toUpperCase()+'  PIECES '+groups+'  GUIDE X'+guide+cut+
    (wide?'    NODES '+bay.pieces.size+'    LINKS CUT '+bay.hits:'');
}
function skyStatus(bay,player,wide) {
  const p=bay.pilots.get(player), stats=bay.regions.stats;
  const info=p?(p.done?' FINISH':p.flash?' HIT':' FLY')+' '+Math.floor(p.body.position[0])+'M  RINGS '+p.score:
    ' WATCH  TEAM '+bay.hits;
  const lane=p && bay.dimensions===3?(p.lane===12?' MID':p.lane>12?' FAR':' NEAR'):'';
  return info+'  ZONES '+stats.active+lane+(wide?'   LOADED '+stats.loaded+'  EVICTED '+stats.evicted:'');
}
function tideStatus(bay,wide) {
  const t=bay.tide, left=Math.ceil(t.remaining/60);
  const marks=t.links.filter(n=>!n).length;
  const status=!left?'END - R RESTART':t.pending?'PREDICT':t.blocked?'BLOCKED':
    t.gust?'GUST':t.flow>0?'EAST':'WEST';
  const score=' DOCK '+bay.hits+'  DAM '+marks+'/6  '+left+'S  '+status;
  return score+(wide?'   AIM '+t.aim.toFixed(1)+' M   ROLLBACKS '+t.rollbacks:'');
}
function yardStatus(bay,wide) {
  const m=bay.machine;
  const state=m.held?'HELD':'OPEN';
  return ' GATE '+bay.hits+'  '+state+'  '+m.material.toUpperCase()+'  '+m.range.toFixed(1)+' M'+
    (wide?'    BREAKS '+m.cuts+'    ROTORS '+(m.reverse?'OUT':'IN'):'');
}
function rallyStatus(car) {
  if(!car) return 'Waiting for grid';
  const speed=Math.round(car.speed*3.6), distance=Math.round(car.body.position[0]);
  const springs=Math.round(car.compression*1000);
  const state=car.done?'FINISH':car.wheels.some(w=>w.grounded)?'ROAD':'AIR';
  return state+'  '+speed+' KM/H  '+springs+' MM  '+distance+'/82 M';
}
function courseStatus(bay,player) {
  const runner=bay.runners.get(player);
  if(!runner) return 'Waiting for spawn';
  const {hero,aim,done}=runner;
  const floor=hero.support===bay.platform?'RIDING':hero.grounded?'READY':'AIR';
  return (done?'CLEAR':floor)+'  AIM '+aim+'  HITS '+bay.hits+'  DUG '+bay.dug;
}
function summary(room,player) {
  const {bay,paused}=room;
  if(bay.silkworks) {
    const {kind,groups,guide,gust}=bay.fabric;
    const heights=Array.from(bay.pieces.keys(),node=>node.position[1]);
    const span=Math.min(...heights).toFixed(1)+' to '+Math.max(...heights).toFixed(1);
    return 'Silkworks '+bay.dimensions+'D '+(paused?'paused':'live')+'. '+kind+
      (gust?' in a gust':'')+'. '+groups+(groups===1?' piece':' pieces')+' spanning '+span+
      ' metres above the floor. Guide X '+guide+'. '+bay.hits+' links cut. '+player.notice;
  }
  if(bay.skyline) return 'Skyline '+bay.dimensions+'D '+(paused?'paused':'live')+'.'+skyStatus(bay,player,true)+
    '. Fly through the yellow rings. Space climbs. '+player.notice;
  if(bay.undertow) return 'Undertow '+bay.dimensions+'D '+(paused?'paused':'live')+'.'+tideStatus(bay,true)+
    '. Current '+bay.tide.flow+' metres per second. Move cargo to the green dock. '+player.notice;
  if(bay.yard) return 'Foundry '+bay.dimensions+'D '+(paused?'paused':'live')+'.'+yardStatus(bay,true)+
    '. Crane X '+bay.machine.x.toFixed(1)+'. Space releases or reloads the dummy. '+player.notice;
  if(bay.ride) return 'Rally '+bay.dimensions+'D '+(paused?'paused':'live')+'. '+rallyStatus(bay.cars.get(player))+
    '. Left and right drive. S brakes. A returns to the sandbox.';
  if(bay.course) {
    const runner=bay.runners.get(player);
    const where=runner?' Position '+runner.hero.body.position.map(n=>n.toFixed(1)).join(', ')+
      '. Facing '+(runner.face===1?'right':'left')+'.':'';
    return 'Breach '+bay.dimensions+'D '+(paused?'paused':'live')+'. '+courseStatus(bay,player)+'.'+where;
  }
  return bay.dimensions+'D '+(paused?'paused':'live')+' with '+bay.pieces.size+' parts. Gravity '+bay.gravity+
    '. Impacts '+bay.hits+'. Chute X '+player.x+(bay.dimensions===3?', Z '+player.z:'')+'. '+player.notice;
}

export function createDisplay() {
  let render,cache,panel;
  return (room,player,tier,cols,rows)=>{
    if(player.replay && !room.replayLabel) ({room,player}=replayView(player));
    const {bay}=room;
    const pixels=tier==='graphics';
    const w=pixels?480:Math.min(240,cols), hgt=pixels?240:Math.min(100,rows)-4;
    const key=[tier,w,hgt].join('/');
    if(cache!==key){
      render=createStage(tier,w,hgt);
      panel=pixels?createPanel(w,hgt):null;
      cache=key;
    }
    const image=render(bay,player);
    if(pixels) return panel(image,room,player);
    const frame=createSurface(w,hgt+4);
    image.paint(frame,0,1);
    const title=names[tiers.indexOf(tier)];
    const state=room.paused?'HOLD':room.replayLabel?'PLAY':'LIVE';
    const dims=bay.dimensions+'D';
    const depth=bay.dimensions===3?' Z'+player.z:'';
    const wide=w>=72;
    const label=wide?'  /  '+dims+'   '+state+'    '+room.players+' ONLINE':' '+dims+' '+state;
    frame.fill(0,0,w,1,' ',{bg:4});
    const name=room.replayLabel||(bay.silkworks?'  SILKWORKS':bay.skyline?'   SKYLINE':bay.undertow?'   UNDERTOW':bay.yard?'   FOUNDRY':bay.ride?'    RALLY':bay.course?'   BREACH':' PHYSICS LAB');
    frame.put(0,0,name.padEnd(14),{fg:0,bg:6});
    frame.put(room.replayLabel?14:13,0,label,{fg:15,bg:4});
    frame.put(w-title.length-2,0,' '+title+' ',{fg:11,bg:4});
    const stats=wide?' GRAVITY '+bay.gravity+'   PARTS '+bay.pieces.size+'   HITS '+bay.hits+'   CHUTE X'+player.x+depth
      :' G'+bay.gravity+'  N'+bay.pieces.size+'  HIT '+bay.hits+'  X'+player.x+depth;
    frame.fill(0,hgt+1,w,1,' ',{bg:4});
    const info=bay.silkworks?silkStatus(bay,wide):bay.skyline?skyStatus(bay,player,wide):bay.undertow?tideStatus(bay,wide):bay.yard?yardStatus(bay,wide):bay.ride?' '+rallyStatus(bay.cars.get(player))+(wide?'     SUSPENSION / DISTANCE':''):bay.course?' '+courseStatus(bay,player)+(wide?'     REACH THE GREEN EXIT':''):stats;
    frame.put(0,hgt+1,player.notice?' '+player.notice:info,{fg:player.notice?11:15,bg:4});
    frame.fill(0,hgt+2,w,2,' ',{bg:0});
    const hints=room.replayLabel?
      [' Arrows scrub  P play/pause  N next',' V live   I inspect   T tier   H help']:bay.silkworks?
      [' Space '+(bay.fabric.kind==='flag'?'gust':'toss')+'  L/R guide  C cut'+(wide?'    1 Flag   2 Jelly   3 Metal':'  1-3 pick'),
       wide?' Up/Down sample  R reset  D 2/3D  Z lab  I inspect  V replay  T tier  H':' R reset  D 2/3D  Z lab  V replay H help']:bay.skyline?
      [wide?' Space climb   L/R slow/fast   Up/Down lane in 3D   G next district':' Space climb   L/R speed   G district',
       wide?' Fly through yellow rings   X sandbox  D 2/3D  V replay  T tier  H help':' X lab  D 2/3D  V replay  T tier  H help']:bay.undertow?
      [wide?' Space fire  Up/Down aim  L/R chute  B buoy  C crate  G current  W gust':' Space fire  L/R chute  B buoy  C crate',
       wide?' E predict  K save  L load  D 2/3D  V replay  I inspect  T tier  H help':' G flow  D 2/3D  K save  L load  H help']:bay.yard?
      [wide?' Left/Right crane   Space dummy   B ball   C crate   Up/Down material':' L/R crane  SPC dummy  B ball  C crate',
       wide?' G reverse  Y lab  D 2/3D  I inspect  V replay  R reset  T tier  H help':' G spin  Y lab  D 2/3D  R reset  H help']:bay.ride?
      [wide?' Left/Right drive   Up/Down steer in 3D   S brake   R restart':' Arrows drive/steer   S brake   R reset',
       wide?' A sandbox   D 2D/3D   I inspect   V replay   P pause   T tier   H help':' A lab  D 2/3D  I inspect  V replay  H ?']:bay.course?
      [wide?' Left/Right walk   Up/Down aim   W/S depth   Space jump   F fire':' Arrows move/aim  Space jump  F fire',
       wide?' M sandbox  A rally  D 2/3D  I inspect  V replay  T tier  H help  Q quit':' M lab  D 2/3D  R reset  T tier  H help']:
      [wide?' Arrows aim   B ball   C crate   Space blast   K kick   G gravity':' Arrows aim  B ball  C crate  SPC blast',
       wide?' Z Silkworks  X Skyline  U Undertow  Y Foundry  A Rally  V replay  H help':' Z Silkworks  X Skyline  U Undertow  H'];
    frame.put(0,hgt+2,hints[0],{fg:11,bg:0});
    frame.put(0,hgt+3,hints[1],{fg:14,bg:0});
    drawInspector(frame,room,player);
    return frame;
  };
}

// A host passes a negotiated bitmap mode explicitly. No raw protocol or
// transport access is needed here. The default app owns a private room.
export async function playLab(ui,room,{graphics='text'}={}) {
  const player=room.join(), display=createDisplay();
  let choice='ansi16', help=false;
  function tierAt(caps,step=0) {
    // The host opts in once. Only a current grant can keep pixels active.
    const modes=presentationTiers(caps,graphics==='text'?'text':caps.graphicsMode);
    const current=Math.max(0,modes.indexOf(choice));
    return modes[(current+step)%modes.length];
  }
  function view({cols,rows}) {
    if(cols<40||rows<14) return h('text',{},'Resize to 40x14. Q quits.');
    const caps=ui.capabilities,tier=tierAt(caps);
    const view=player.replay?replayView(player):{room,player};
    const {bay,replayLabel}=view.room;
    const detail=[replayLabel,summary(view.room,view.player),describeInspector(bay,view.player)].filter(Boolean).join(' ');
    if(help) return h('text',{fg:14},[(replayLabel?' REPLAY':bay.silkworks?' SILKWORKS':bay.skyline?' SKYLINE':bay.undertow?' UNDERTOW':bay.yard?' FOUNDRY':bay.ride?' RALLY':bay.course?' BREACH':' PHYSICS LAB')+'   /   CONTROLS',
      '',...(replayLabel?replayKeys:bay.silkworks?silkKeys:bay.skyline?skyKeys:bay.undertow?tideKeys:bay.yard?yardKeys:bay.ride?rallyKeys:bay.course?courseKeys:controls)].join('\n'));
    if(caps.plain) return h('text',{},'Physics Lab\n'+detail+'\n'+
      (replayLabel?'Arrows scrub. V returns live.':bay.silkworks?
        'Left or right moves the guide. C cuts. Space blows or tosses. 1 flag, 2 jelly, 3 metal. R resets. Z returns.':
        bay.skyline?'Arrows change speed and lane. G skips district. X returns.':bay.undertow?'Space fires. B buoy. C crate. K save. L load.':bay.yard?'Arrows move and choose material. B ball. C crate.':bay.ride?'S brake.':bay.course?'Arrows walk and aim. Space jump. F fire.':
        'B ball, C crate, Space blast. M Breach. A Rally. Y Foundry. U Undertow. X Skyline. Z Silkworks.')+' I inspect. V replay. H help. Q quit.');
    const frame=display(view.room,view.player,tier,cols,rows);
    const props={id:'bay',frame,describe:()=>detail+' Press H for controls.'};
    if(tier==='graphics') return h(Bitmap,{...props,w:cols,h:rows});
    return h('surface',{...props,w:frame.cols,h:frame.rows});
  }
  try {
    return await runView(ui,view,{
      simulation:{tickRate:60,maxFPS:ui.reducedMotion?5:24,maxSteps:8,update:()=>player.update()},
      onKey({key},ctx) {
        const k=key.ch?.toLowerCase() || key.name;
        if(k==='q'||k==='escape') return ctx.exit();
        if(k==='h') help=!help;
        else if(help) return;
        else if(k==='t') choice=tierAt(ui.capabilities,1);
        else player.input(k==='space'?' ':k);
      },
    });
  } finally { player.leave(); }
}

export default async function physicsLab(ui) {
  const room=await createLab();
  try { return await playLab(ui,room); }
  finally { room.free(); }
}

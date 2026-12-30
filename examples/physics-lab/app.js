import {Bitmap,createElement as h,createSurface,presentationTier,runView} from '@lowtolerance/taf';
import {createLab} from './lab.js';
import {createStage} from './stage.js';
import {createPanel} from './panel.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
const names=['ANSI 16','256 COLOR','TRUECOLOR','PIXELS'];
const breaks={rgb:{client:{color:'truecolor'}},indexed:{client:{color:256}},plain:{client:{plain:true}}};
const controls=[
  'Left / Right   Move the drop chute',
  'W / S          Change depth in 3D',
  'B / C          Drop ball / crate',
  'Space          Blast below chute',
  'K              Kick the rope weight',
  'G              Cycle gravity',
  'D              Switch 2D / 3D bays',
  'P / N          Pause / step once',
  'R              Reset current bay',
  'T              Cycle display tier',
  'H / Q          Close help / quit',
];
function summary(room,player) {
  const {bay,paused}=room;
  return bay.dimensions+'D '+(paused?'paused':'live')+' with '+bay.pieces.size+' parts. Gravity '+bay.gravity+
    '. Impacts '+bay.hits+'. Chute X '+player.x+(bay.dimensions===3?', Z '+player.z:'')+'. '+player.notice;
}

export function createDisplay() {
  let render,cache,panel;
  return (room,player,tier,cols,rows)=>{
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
    const state=room.paused?'HOLD':'LIVE';
    const dims=bay.dimensions+'D';
    const depth=bay.dimensions===3?' Z'+player.z:'';
    const wide=w>=72;
    const label=wide?'  /  '+dims+'   '+state+'    '+room.players+' ONLINE':' '+dims+' '+state;
    frame.fill(0,0,w,1,' ',{bg:4});
    frame.put(0,0,' PHYSICS LAB ',{fg:0,bg:6});
    frame.put(13,0,label,{fg:15,bg:4});
    frame.put(w-title.length-2,0,' '+title+' ',{fg:11,bg:4});
    const stats=wide?' GRAVITY '+bay.gravity+'   PARTS '+bay.pieces.size+'   HITS '+bay.hits+'   CHUTE X'+player.x+depth
      :' G'+bay.gravity+'  N'+bay.pieces.size+'  HIT '+bay.hits+'  X'+player.x+depth;
    frame.fill(0,hgt+1,w,1,' ',{bg:4});
    frame.put(0,hgt+1,player.notice?' '+player.notice:stats,{fg:player.notice?11:15,bg:4});
    frame.fill(0,hgt+2,w,2,' ',{bg:0});
    frame.put(0,hgt+2,wide?' Arrows aim   B ball   C crate   Space blast   K kick   G gravity':' Arrows aim  B ball  C crate  SPC blast',{fg:11,bg:0});
    frame.put(0,hgt+3,wide?' D 2D/3D   P pause   N step   R reset   T tier   H help   Q quit':' D 2/3D  P hold  T tier  H help  Q quit',{fg:14,bg:0});
    return frame;
  };
}

// A host passes a negotiated bitmap mode explicitly. No raw protocol or
// transport access is needed here. The default app owns a private room.
export async function playLab(ui,room,{graphics='text'}={}) {
  const player=room.join(), display=createDisplay();
  let choice=0, allowed=[0], help=false;
  function view({cols,rows,active},encoding) {
    if(cols<40||rows<14) return h('text',{},'Resize to 40x14. Q quits.');
    const plain=active.includes('plain');
    const caps={encoding,plain,color:active.includes('rgb')?'truecolor':active.includes('indexed')?256:16};
    const max=tiers.indexOf(presentationTier(caps));
    allowed=Array.from({length:max+1},(_,i)=>i);
    if(presentationTier(caps,graphics)==='graphics') allowed.push(3);
    const index=allowed.includes(choice)?choice:0;
    const detail=summary(room,player);
    if(help) return h('text',{fg:14},[' PHYSICS LAB   /   CONTROLS','',...controls].join('\n'));
    if(plain) return h('text',{},'Physics Lab\n'+detail+'\nB ball, C crate, Space blast. H help. Q quit.');
    const frame=display(room,player,tiers[index],cols,rows);
    const props={id:'bay',frame,describe:()=>detail+' Press H for controls.'};
    if(index===3) return h(Bitmap,{...props,w:cols,h:rows});
    return h('surface',{...props,w:frame.cols,h:frame.rows});
  }
  try {
    return await runView(ui,ctx=>h('container',{breakpoints:breaks},size=>view(size,ctx.encoding)),{
      simulation:{tickRate:60,maxFPS:ui.reducedMotion?5:24,maxSteps:8,update:()=>player.update()},
      onKey({key},ctx) {
        const k=key.ch?.toLowerCase() || key.name;
        if(k==='q'||k==='escape') return ctx.exit();
        if(k==='h') help=!help;
        else if(help) return;
        else if(k==='t') choice=allowed[(allowed.indexOf(choice)+1)%allowed.length];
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

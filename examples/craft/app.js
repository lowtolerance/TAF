import { Bitmap, createElement as h, createSurface, presentationTier, runView } from '@lowtolerance/taf';
import { BLOCK, createWorld, createPlayer, createVoxelViewport, step, target, mine, place } from '@lowtolerance/taf/voxel';
import { blockNames, paintHUD } from './hud.js';

const actions={
  forward:['w'], back:['s'], left:['a'], right:['d'],
  turnLeft:['left'], turnRight:['right'], up:['up'], down:['down'],
  jump:['space'], mine:['f'], place:['e'],
};
const motion=['forward','back','left','right','turnLeft','turnRight','up','down'];

function available(caps,graphics) {
  const text=presentationTier(caps);
  const tiers=['ansi16'];
  if(text!=='ansi16') tiers.push('indexed256');
  if(text==='truecolor') tiers.push(text);
  if(graphics && presentationTier(caps,caps.graphicsMode)==='graphics') tiers.push('graphics');
  return tiers;
}

function describe({player:p,selected,hit,message,help}) {
  const position=[p.x,p.y,p.z].map(n=>n.toFixed(1)).join(', ');
  const deg=n=>Math.round(n*180/Math.PI);
  const aim=hit ? blockNames[hit.id]+' at '+hit.distance.toFixed(1) : 'Nothing in reach';
  const controls=help ? 'WASD move, arrows look, space jump, 1-7 choose, F mine, E place, T tier, H return, Q quit.'
    : 'H help, Q quit.';
  return ['TAF-Craft',position,'Heading '+(deg(p.yaw)+360)%360,'Pitch '+deg(p.pitch),
    aim,'Building with '+blockNames[selected],message,controls].filter(Boolean).join('. ');
}

// Only a host that installed a bitmap surface should opt in. The live grant
// and link budget can still reduce the tier on any subsequent frame.
export default function craft(ui,{seed=1701,graphics=false}={}) {
  const world=createWorld(seed), player=createPlayer(world);
  const taps=new Map();
  let selected=BLOCK.MOSS, help=false, preference, jump=false, message='', remaining=0;
  let checkFloor=false, revision=0, geometry, viewport, surface, lastKey, lastView;
  const active=(ctx,name)=>ctx.actions.held(name) || !!taps.get(name);
  function clearInput(ctx) {
    ctx.actions.clear();
    taps.clear();
    jump=false;
  }
  function tick(ms,ctx) {
    const axis=(a,b)=>Number(active(ctx,a))-Number(active(ctx,b));
    if(jump || checkFloor || !player.grounded || motion.some(name=>active(ctx,name))) {
      step(world,player,{
        forward:axis('forward','back'), strafe:axis('right','left'),
        turn:axis('turnRight','turnLeft'), look:axis('up','down'), jump,
      },ms/1000);
      jump=checkFloor=false;
      for(const [name,n] of taps) n<=1 ? taps.delete(name) : taps.set(name,n-1);
      revision++;
    }
    if(remaining>0 && --remaining===0) message='';
  }
  function render(ctx) {
    const {cols,rows}=ctx, caps=ui.capabilities;
    // Park the fixed-step clock between gestures. Resume only from input,
    // never inside update(), so a stalled writer can drain the last frame.
    if(help || !(remaining || checkFloor || jump || !player.grounded || motion.some(name=>active(ctx,name))))
      ctx.simulation.pause();
    const choices=available(caps,graphics);
    const tier=choices.includes(preference) ? preference : choices.at(-1);
    const key=[tier,cols,rows,revision,selected,message,help,caps.plain].join('/');
    if(key===lastKey) return lastView;
    lastKey=key;
    const state={player,selected,hit:target(world,player),message,help};
    const label=describe(state);
    if(caps.plain || cols<32 || rows<10) {
      return lastView=h('text',{},caps.plain ? label : 'Resize to 32x10. Q quits.');
    }
    const size=[tier,cols,rows].join('/');
    if(size!==geometry) {
      geometry=size;
      viewport=createVoxelViewport({tier,cols,rows,width:320,height:180});
      surface=tier==='graphics' ? null : createSurface(cols,rows);
    }
    const scene=viewport.render(world,player);
    const props={id:'sunspire',describe:()=>label};
    if(surface) {
      for(let i=0;i<scene.ch.length;i++)
        surface.set(i%cols,Math.floor(i/cols),scene.ch[i],scene.fg[i],scene.bg[i]);
      paintHUD(surface,tier,state);
      return lastView=h('surface',{...props,w:cols,h:rows,frame:surface});
    }
    paintHUD(scene,tier,state);
    return lastView=h(Bitmap,{...props,frame:scene});
  }
  return runView(ui,render,{
    coalesceFrames:true, actions,
    simulation:{tickRate:30,maxFPS:ui.reducedMotion ? 5 : 15,maxSteps:6,
      update(ms,tickNumber,queue,ctx) { tick(ms,ctx); }},
    onAction({name,phase},ctx) {
      if(help || phase==='release') return;
      if(name==='mine' || name==='place') {
        const digging=name==='mine';
        const hit=digging ? mine(world,player) : place(world,player,selected);
        message=hit ? (digging ? 'Mined '+blockNames[hit.id] : 'Placed '+blockNames[selected])
          : target(world,player) ? (digging ? 'Bedrock' : 'No room') : 'Out of reach';
        remaining=30;
        revision++;
        // Removing the floor starts a fall on the next physics tick.
        if(hit && digging) checkFloor=true;
      } else if(name==='jump') jump=true;
      else if(phase==='tap') {
        // Terminal autorepeat is a stream of taps. Bound the tail to 200 ms.
        taps.set(name,Math.min(6,(taps.get(name)??0)+(name.startsWith('turn') || name==='up' || name==='down' ? 1 : 3)));
      }
      ctx.simulation.resume();
    },
    onResize(ctx) { clearInput(ctx); },
    onKey({key},ctx) {
      const ch=key.ch?.toLowerCase();
      if(ch==='q' || key.name==='escape') return ctx.exit();
      if(ch==='h') {
        clearInput(ctx);
        help=!help;
        if(!help) ctx.simulation.resume();
      } else if(!help && ch==='t') {
        const choices=available(ui.capabilities,graphics);
        preference=choices[(choices.indexOf(preference)+1)%choices.length];
      } else if(!help && /^[1-7]$/.test(ch)) selected=Number(ch)+1;
    },
  });
}

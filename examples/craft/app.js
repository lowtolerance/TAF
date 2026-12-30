import { Bitmap, createElement as h, createSurface, presentationTier, runView } from '@lowtolerance/taf';
import { BLOCK, createVoxelViewport, target } from '@lowtolerance/taf/voxel';
import { createRoom, RECIPES } from './room.js';
import { blockNames, paintCreatures, paintHUD, paintPeers } from './hud.js';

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

function describe({player:p,selected,hit,message,help,bag,inventory,biome,online,sky,survival,focus}) {
  const position=[p.x,p.y,p.z].map(n=>n.toFixed(1)).join(', ');
  const deg=n=>Math.round(n*180/Math.PI);
  const aim=hit ? blockNames[hit.id]+' at '+hit.distance.toFixed(1) : 'Nothing in reach';
  const {health,food,rations}=survival;
  if(!health) return 'TAF-Craft. '+(message || 'You fell')+'. Health 0. Enter to respawn. Q quits.';
  const controls=bag ? [
    'Inventory', ...blockNames.slice(2).map((name,i)=>name+' '+inventory[i+2]),
    ...RECIPES.map(({output,amount,cost},i)=>'Press '+(i+1)+' for '+amount+' '+blockNames[output]+
      ' using '+Object.entries(cost).map(([id,n])=>n+' '+blockNames[id]).join(' and ')),
    'Press 5 for 1 ration using 2 leaf. I closes inventory.',
  ].join('. ') : help ? 'WASD move, arrows look, space jump, 1-7 choose, F mine, E place, X strike, R eat, I inventory, T tier, H return, Q quit.'
    : 'X strike, R eat, I inventory, H help, Q quit.';
  return ['TAF-Craft',position,'Heading '+(deg(p.yaw)+360)%360,'Pitch '+deg(p.pitch),
    biome,online+' online',sky.phase,'Health '+health,'Food '+food,'Rations '+rations,
    focus && focus.kind+' '+focus.hp+' HP in range',aim,'Building with '+blockNames[selected]+' x'+inventory[selected],message,controls].filter(Boolean).join('. ');
}

// Only a host that installed a bitmap surface should opt in. The live grant
// and link budget can still reduce the tier on any subsequent frame.
export default async function craft(ui,{seed=1701,graphics=false,room=createRoom({seed}),id='local',name=id}={}) {
  const {world}=room;
  let clock, bag=false, idleFrames=0;
  const taps=new Map();
  let selected=BLOCK.MOSS, help=false, preference, jump=false, message='', remaining=0;
  let checkFloor=false, revision=0, geometry, viewport, surface, lastKey, lastView;
  const member=room.join(id,(event,detail)=>{
    if(event==='pulse' && (help || bag || (ui.reducedMotion && ++idleFrames%5))) return;
    if(event==='hurt' || event==='failure') {
      message=detail??'Save stopped';
      remaining=50;
      help=bag=false;
    }
    revision++;
    if(event==='edit') checkFloor=true;
    if(!help && !bag) clock?.resume();
  },name);
  const {player}=member;
  const active=(ctx,name)=>ctx.actions.held(name) || !!taps.get(name);
  function clearInput(ctx) {
    ctx.actions.clear();
    taps.clear();
    jump=false;
  }
  function tick(ms,ctx) {
    if(!member.survival.health) return;
    const axis=(a,b)=>Number(active(ctx,a))-Number(active(ctx,b));
    if(jump || checkFloor || !player.grounded || motion.some(name=>active(ctx,name))) {
      member.move({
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
    clock=ctx.simulation;
    if(room.failure) throw room.failure;
    const {survival}=member;
    // Park between gestures. Input and room events wake this caller only.
    if(!survival.health || help || bag || !(remaining || checkFloor || jump || !player.grounded || motion.some(name=>active(ctx,name))))
      ctx.simulation.pause();
    const choices=available(caps,graphics);
    const tier=choices.includes(preference) ? preference : choices.at(-1);
    const key=[tier,cols,rows,revision,selected,message,help,bag,caps.plain].join('/');
    if(key===lastKey) return lastView;
    lastKey=key;
    const state={player,selected,hit:target(world,player),message,help,bag,
      survival,sky:room.sky,focus:room.wildlife.focus(player),
      inventory:member.inventory,biome:world.biome(player.x,player.z),online:room.online};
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
    const scene=viewport.render(world,player,state.sky);
    const markers=[];
    for(const {name,player:{x,y,z}} of member.peers()) {
      const point=viewport.project(world,player,{x,y:y+1.2,z});
      if(point) markers.push({...point,name});
    }
    for(const animal of room.wildlife.animals) {
      const {x,y,z,kind,hp}=animal;
      const point=viewport.project(world,player,{x,y:y+.8,z});
      if(point) markers.push({...point,kind,hp});
    }
    markers.sort((a,b)=>b.depth-a.depth);
    function overlay(frame) {
      for(const marker of markers) {
        if(marker.kind) paintCreatures(frame,tier,[marker]);
        else paintPeers(frame,tier,[marker]);
      }
      paintHUD(frame,tier,state);
    }
    const props={id:'sunspire',describe:()=>label};
    if(surface) {
      for(let i=0;i<scene.ch.length;i++)
        surface.set(i%cols,Math.floor(i/cols),scene.ch[i],scene.fg[i],scene.bg[i]);
      overlay(surface);
      return lastView=h('surface',{...props,w:cols,h:rows,frame:surface});
    }
    overlay(scene);
    return lastView=h(Bitmap,{...props,frame:scene});
  }
  const options={
    coalesceFrames:true, actions,
    simulation:{tickRate:30,maxFPS:ui.reducedMotion ? 5 : 15,maxSteps:6,
      update(ms,tickNumber,queue,ctx) { tick(ms,ctx); }},
    onAction({name,phase},ctx) {
      if(!member.survival.health || help || bag || phase==='release') return;
      if(name==='mine' || name==='place') {
        const digging=name==='mine';
        const result=member.edit(name,selected);
        message=result.error ?? (digging ? 'Mined ' : 'Placed ')+blockNames[result.block];
        remaining=30;
        revision++;
        // Removing the floor starts a fall on the next physics tick.
        if(!result.error && digging) checkFloor=true;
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
      if(!member.survival.health) {
        if(key.name==='enter' && member.respawn()) {
          clearInput(ctx);
          message='Back at Sunspire';
          remaining=45;
          checkFloor=true;
          revision++;
          ctx.simulation.resume();
        }
        return;
      }
      if(!help && !bag && (ch==='r' || ch==='x')) {
        const result=ch==='r' ? member.eat() : member.strike();
        message=result.error ?? result.message ?? (result.killed
          ? result.kind+' down  +'+result.loot+(result.loot===1 ? ' ration' : ' rations') : 'Hit '+result.kind);
        remaining=30;
        revision++;
        ctx.simulation.resume();
      } else if(ch==='i' && !help) {
        clearInput(ctx);
        bag=!bag;
        message='';
        remaining=0;
        if(!bag) ctx.simulation.resume();
      } else if(bag) {
        if(/^[1-5]$/.test(ch)) {
          const result=member.craft(Number(ch)-1);
          message=result.error ?? 'Made '+result.amount+' '+(blockNames[result.output]??result.output);
          revision++;
        }
      } else if(ch==='h') {
        clearInput(ctx);
        help=!help;
        if(!help) ctx.simulation.resume();
      } else if(!help && ch==='t') {
        const choices=available(ui.capabilities,graphics);
        preference=choices[(choices.indexOf(preference)+1)%choices.length];
      } else if(!help && /^[1-7]$/.test(ch)) selected=Number(ch)+1;
    },
  };
  try { return await runView(ui,render,options); }
  finally { member.leave(); }
}

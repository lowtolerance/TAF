// All input devices edit the same project. Project undo and game rewind have
// deliberately different histories. A reload starts a new simulation branch.
import {createEditor,createSimulation,writeProject} from '@lowtolerance/taf/game/studio';

export const tools=['Scene','Tiles','Sprite','Body','Routes','Brain','FX','Mix','Peers','Stats','Assets'];
export const shortcuts='1234567890a';
export const tiers=['ansi16','indexed256','truecolor','graphics'];
export const labels=['ANSI 16','ANSI 256','RGB','PIXEL'];
// A numeric cap still selects a prefix for offline previews. A live client
// can offer pixels with indexed text and no RGB slot.
export const offered=cap=>Array.isArray(cap)?cap:tiers.slice(0,cap+1);
export function activeTier(slot,choices) {
  if (choices.includes(tiers[slot])) return tiers[slot];
  return choices.includes('truecolor')?'truecolor':choices.includes('indexed256')?'indexed256':'ansi16';
}
export const brushes=['#','*','.','O'];
export const names=['Island','Shard','Erase','Gate'];
export const clips=['ship','kite','wisp'];
export const buses=['master','engine','pickup','impact'];
export const inks='0123456789abcdef.';
export const actions=['near','seek','patrol','idle'];
export const directions={left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]};
const clamp=(x,l,h)=>Math.max(l,Math.min(x,h));
const cycle=(n,d,max)=>(n+d+max)%max;
const time=()=>globalThis.performance?.now()??Date.now();

function profile() {
  // Wall-clock measurements live outside the deterministic game state.
  const timing={sim:[],draw:[],fps:0,dropped:0};
  let previous;
  function sample(key,amount) {
    const a=timing[key];
    a.push(amount);
    if (a.length>60) a.shift();
  }
  return Object.assign(timing,{
    measure(key,fn) {
      const start=time(),result=fn();
      sample(key,Math.max(0,time()-start));
      return result;
    },
    present(playing,dropped=0) {
      const now=time();
      if (playing && previous!==undefined && now>previous) {
        const fps=1000/(now-previous);
        timing.fps=timing.fps?timing.fps*.8+fps*.2:fps;
      }
      previous=playing?now:undefined;
      timing.dropped=dropped;
    },
    cost(key) {
      const a=timing[key];
      return a.length?(a.reduce((sum,n)=>sum+n,0)/a.length).toFixed(2):'--';
    },
  });
}

export function createDesk({project,audition=()=>false,save}={}) {
  const editor=createEditor(project),sim=createSimulation(editor.project),stats=profile();
  let checkpoint=writeProject(editor.project),burst=null;
  // This is a recorded control sequence, never a teleport or a baked movie.
  const route='rrrrrruurrrrdddrrru';
  const d={editor,sim,stats,play:false,guide:false,tool:0,slot:0,compare:false,help:false,
    cursor:{x:editor.project.entities[0].x,y:editor.project.entities[0].y},pixel:{x:4,y:3},ink:11,brush:1,actor:0,sprite:clips.indexOf(editor.project.entities[0].sprite),frame:0,
    node:0,bus:0,asset:0,notice:'',mesh:true,showBody:false,muted:[70,25,80,60],
    get project(){return editor.project;},
    get state(){return sim.frame;},
    get entity(){return editor.project.entities[d.actor];},
    get body(){return sim.frame.bodies.find(b=>b.id===d.entity.id);},
    get clip(){return editor.project.sprites[clips[d.sprite]];},
    get title(){return tools[d.tool];},
    key,select,point,stroke,advance,load,export:()=>writeProject(editor.project),
  };
  function select(tool) {
    if (tool<0 || tool>=tools.length) return;
    d.tool=tool;d.help=false;d.notice='';
    if (tool===2 || tool===10) d.compare=false;
    if (tool===2) d.frame=Math.min(d.frame,d.clip.frames.length-1);
    if (tool===0) d.cursor={x:d.entity.x,y:d.entity.y};
  }
  function apply(run,label) {
    try {
      const sprite=d.entity.sprite;
      if (!run()) {d.notice='Already set';return false;}
      sim.reload(editor.project);d.guide=false;
      if (d.entity.sprite!==sprite && d.tool!==2 && d.tool!==10) {d.sprite=clips.indexOf(d.entity.sprite);d.frame=0;}
      d.frame=Math.min(d.frame,d.clip.frames.length-1);
      d.node=Math.min(d.node,d.project.behavior.nodes.length-1);
      d.notice=label+'   r'+editor.revision;
      return true;
    } catch (e) {
      d.notice=e instanceof SyntaxError?'Invalid JSON':e.message.replace('Invalid Studio project ','Check ');
      return false;
    }
  }
  const edit=(fn,label='Updated')=>apply(()=>editor.edit(fn),label);
  function load(data,expected=editor.revision) { return apply(()=>editor.load(data,expected),'Reloaded'); }
  function advance(input={}) {
    if (sim.frame.won) {d.play=false;return;}
    const frame=stats.measure('sim',()=>sim.step(input));
    for (const sound of frame.sounds) {
      if (sound.bus!=='engine' || frame.tick%4===1) audition(sound.bus,sound.gain,sound.pan);
    }
    if (frame.won) {d.play=d.guide=false;d.notice='Gate reached! R to restart';}
  }
  function drive(x,y) {
    d.guide=false;
    if (!d.play) return advance({x,y});
    // A byte terminal has no key-up. A tap gives it a short, bounded thrust.
    burst={x,y,remaining:3};
  }
  d.update=held=>{
    if (!d.play) return;
    if (d.guide) {
      const i=Math.floor((d.state.tick-10)/3);
      if (i>=route.length) {
        d.play=d.guide=false;d.notice='Route ended. Try another path';return;
      }
      const key=route[i];
      return advance({x:key==='r'?1:0,y:key==='u'?-1:key==='d'?1:0});
    }
    let x=0,y=0;
    if (d.tool===0 && held) {
      x=Number(held('right'))-Number(held('left'));
      y=Number(held('down'))-Number(held('up'));
    }
    if (x || y) burst=null;
    if (burst) {x=burst.x;y=burst.y;if (!--burst.remaining) burst=null;}
    advance({x,y});
  };
  function point(x,y,drag=false) {
    d.notice='';
    if (d.tool===2) {
      if (x<0 || y<0 || x>=10 || y>=8) return;
      d.pixel={x,y};
      return apply(()=>editor.pixel(clips[d.sprite],d.frame,x,y,inks[d.ink]),'Pixel');
    }
    if (x<0 || y<0 || x>=16 || y>=9) return;
    d.cursor={x,y};
    if (d.tool===1) return apply(()=>editor.paint(x,y,brushes[d.brush]),names[d.brush]);
    if (d.tool===0 && d.play) {
      const b=sim.frame.bodies[0];
      return drive(Math.sign(x-b.x),Math.sign(y-b.y));
    }
    const at=editor.project.entities.findIndex(e=>e.x===x && e.y===y);
    if (at>=0 && !drag) return actor(at);
    if (d.tool===0 && drag) move();
  }
  function move() {
    edit(p=>Object.assign(p.entities[d.actor],d.cursor),'Placed '+d.entity.id);
  }
  // A drag draws one straight line and contributes exactly one undo entry.
  // Validate the entire candidate, including the gate and all spawn points.
  function stroke(start,end) {
    const sprite=d.tool===2;
    if ([start,end].some(({x,y})=>x<0 || y<0 || x>=(sprite?10:16) || y>=(sprite?8:9))) return;
    if (d.tool===0 && !d.play) {
      const i=d.project.entities.findIndex(e=>e.x===start.x && e.y===start.y);
      if (i>=0) actor(i);
      return point(end.x,end.y,true);
    }
    if (!sprite && d.tool!==1) return;
    if (!sprite && brushes[d.brush]==='O') return point(end.x,end.y);
    const dx=end.x-start.x,dy=end.y-start.y,n=Math.max(1,Math.abs(dx),Math.abs(dy));
    if (sprite) d.pixel=end; else d.cursor=end;
    return edit(p=>{
      const grid=sprite?p.sprites[clips[d.sprite]].frames[d.frame]:p.tiles;
      const ink=sprite?inks[d.ink]:brushes[d.brush];
      for (let i=0;i<=n;i++) {
        const x=Math.round(start.x+i*dx/n),y=Math.round(start.y+i*dy/n);
        grid[y]=grid[y].slice(0,x)+ink+grid[y].slice(x+1);
      }
    },sprite?'Pixels':'Tiles');
  }
  function actor(i) {
    d.actor=i;d.sprite=clips.indexOf(d.entity.sprite);d.frame=0;
    d.cursor={x:d.entity.x,y:d.entity.y};
  }
  function openAsset() {
    if (d.asset<3) {d.sprite=d.asset;d.frame=0;select(2);}
    else {d.bus=d.asset-2;select(7);}
  }
  function adjust(k,amount) {
    const delta=amount>0?1:-1,next=(n,max)=>cycle(n,delta,max);
    const number=(p,field,step,min,max)=>{p[field]=clamp(+(p[field]+step*delta).toFixed(3),min,max);};
    switch (d.title) {
      case 'Scene': return edit(p=>number(p.entities[d.actor],'speed',.5,1,6),'Speed');
      case 'Tiles': d.brush=next(d.brush,4);return;
      case 'Sprite':
        if (k==='z') {d.ink=next(d.ink,inks.length);return;}
        if (k==='c' || k==='[' || k===']') {d.frame=next(d.frame,d.clip.frames.length);return;}
        return edit(p=>number(p.sprites[clips[d.sprite]],'period',1,1,12),'Frame time');
      case 'Body':return edit(p=>number(p.entities[d.actor],'radius',.05,.15,.45),'Radius');
      case 'Routes':return edit(p=>number(p.behavior,'range',1,1,16),'Sight range');
      case 'Brain':
        if (k==='+' || k==='-') {
          const i=d.node,j=next(i,d.project.behavior.nodes.length);
          if (edit(p=>{const a=p.behavior.nodes;[a[i],a[j]]=[a[j],a[i]];},'Reordered')) d.node=j;
        } else edit(p=>{
          const a=p.behavior.nodes;
          a[d.node]=actions[next(actions.indexOf(a[d.node]),actions.length)];
        },'Action');
        return;
      case 'FX':
        if (k==='z') return edit(p=>{p.particles.color=inks[next(inks.indexOf(p.particles.color),16)];},'Ink');
        if (k==='c' || k==='up' || k==='down') return edit(p=>number(p.particles,'life',1,1,24),'Life');
        return edit(p=>number(p.particles,'count',1,0,8),'Rate');
      case 'Mix':return edit(p=>number(p.mix,buses[d.bus],5,0,100),'Gain');
      case 'Peers':
        if (k==='c' || k==='up' || k==='down') return edit(p=>number(p.network,'loss',5,0,100),'Packet loss');
        return edit(p=>number(p.network,'lag',1,0,12),'Latency');
      case 'Assets':d.asset=next(d.asset,6);return;
    }
  }
  function key(k,cap=3) {
    d.notice='';
    if (k==='?') {d.help=!d.help;d.guide=d.play=false;return;}
    if (d.help) {d.help=false;return;}
    if (k==='q') return d.quit?.();
    if (k==='enter') k='x';
    if (k==='=') k='+';
    if (k===' ' || k==='space') k='p';
    const shortcut=shortcuts.indexOf(k);
    if (shortcut>=0) return select(shortcut);
    if (['n','b','f','r'].includes(k)) d.guide=false;
    switch (k) {
      case 'g':
        sim.reset();burst=null;
        if ([2,10].includes(d.tool)) select(0);
        d.guide=d.play=true;return;
      case 'tab':case 'backtab':return select(cycle(d.tool,k==='tab'?1:-1,tools.length));
      case 'p':
        if (sim.frame.won) sim.reset();
        if ([2,10].includes(d.tool)) select(0);
        d.play=!d.play;burst=null;return;
      case 'n':d.play=false;burst=null;return advance();
      case 'b':case 'f':
        d.play=false;burst=null;
        if (!(k==='b'?sim.rewind():sim.replay())) d.notice=k==='b'?'Start of history':'No future frame';
        return;
      case 'r':d.play=false;burst=null;sim.reset();d.notice='Scene reset';return;
      case 's':
        try {
          const data=d.export();
          if (save) save(data);
          checkpoint=data;d.notice=save?'File exported':'Session snapshot saved';
        } catch { d.notice='Save failed. Check output path'; }
        return;
      case 'l':return load(checkpoint);
      case 'u':case 'y':return apply(()=>k==='u'?editor.undo():editor.redo(),k==='u'?'Undo':'Redo');
      case 'v':
        if (offered(cap).length<4) {d.notice='Four views need RGB and pixels';return;}
        if ([2,10].includes(d.tool)) select(0);
        d.compare=!d.compare;return;
      case 't': {
        const choices=offered(cap),current=activeTier(d.slot,choices);
        d.compare=false;
        d.slot=tiers.indexOf(choices[(choices.indexOf(current)+1)%choices.length]);
        if (choices.length===1) d.notice='ANSI 16 client';return;
      }
    }
    const dir=directions[k],delta=['left','up','-','['].includes(k)?-1:1;
    if (dir) {
      if (d.tool===0 && d.play || d.title==='Stats') return drive(...dir);
      if (d.tool===0 || d.tool===1 || d.tool===2) {
        const sprite=d.tool===2,pt=sprite?d.pixel:d.cursor;
        pt.x=clamp(pt.x+dir[0],0,sprite?9:15);pt.y=clamp(pt.y+dir[1],0,sprite?7:8);return;
      }
      if (dir[1] && d.title==='Mix') {d.bus=cycle(d.bus,delta,4);return;}
      if (dir[1] && d.title==='Brain') {d.node=cycle(d.node,delta,d.project.behavior.nodes.length);return;}
      if (dir[1] && d.title==='Body') return actor(cycle(d.actor,delta,3));
    }
    if (dir || k==='+' || k==='-' || (d.tool===2 && (k==='[' || k===']'))) return adjust(k,delta);
    if (k==='d' || k==='delete' || k==='backspace') {
      const add=k==='d';
      if (d.tool===2) {
        if (edit(p=>{
          const a=p.sprites[clips[d.sprite]].frames;
          if (add) a.splice(d.frame+1,0,[...a[d.frame]]); else a.splice(d.frame,1);
        },add?'Copied frame':'Deleted frame') && add) d.frame++;
      } else if (d.title==='Brain') {
        if (edit(p=>{
          const a=p.behavior.nodes;
          if (add) a.splice(d.node+1,0,'idle'); else a.splice(d.node,1);
        },add?'Added node':'Removed node') && add) d.node++;
      }
      return;
    }
    if (!['x','z','c'].includes(k)) return;
    const x=k==='x',z=k==='z';
    switch (d.title) {
      case 'Scene':
        if (x) return move();
        if (z) return actor((d.actor+1)%3);
        edit(p=>{const e=p.entities[d.actor];e.sprite=clips[(clips.indexOf(e.sprite)+1)%3];},'Costume');
        d.sprite=clips.indexOf(d.entity.sprite);d.frame=0;return;
      case 'Tiles':
        if (x) return point(d.cursor.x,d.cursor.y);
        if (z) return adjust(k,1);
        return apply(()=>editor.paint(d.cursor.x,d.cursor.y,'.'),'Erased');
      case 'Sprite':
        if (x) return point(d.pixel.x,d.pixel.y);
        return adjust(k,1);
      case 'Body':
        if (z) return actor((d.actor+1)%3);
        if (!x) {d.play=false;return advance({x:1});}
        return edit(p=>{const e=p.entities[d.actor];e.shape=e.shape==='box'?'circle':'box';},'Collider');
      case 'Routes':
        if (x) d.mesh=!d.mesh;
        else if (z) d.showBody=!d.showBody;
        else return select(5);
        return;
      case 'Brain':
        if (x) return adjust(k,1);
        if (z) {d.node=(d.node+1)%d.project.behavior.nodes.length;return;}
        return edit(p=>{p.behavior.root=p.behavior.root==='selector'?'sequence':'selector';},'Root');
      case 'FX':
        if (x) {d.play=false;return advance({x:1});}
        return adjust(k,1);
      case 'Mix': {
        if (z) {d.bus=(d.bus+1)%4;return;}
        const bus=buses[d.bus];
        if (!x) return edit(p=>{const v=p.mix[bus];if (v) d.muted[d.bus]=v;p.mix[bus]=v?0:d.muted[d.bus];},'Mix');
        const cue=d.bus?bus:'pickup',mix=d.project.mix,gain=mix.master*mix[cue]/10000;
        d.notice=audition(cue,gain)?'Playing '+cue:gain?'Sound unavailable':'Muted';
        return;
      }
      case 'Peers':
        if (x) return edit(p=>{p.network.enabled=!p.network.enabled;},'Link');
        return adjust(k,1);
      case 'Stats':return key(x?'n':z?'b':'f',cap);
      case 'Assets':if (x) return openAsset();return adjust(k,z?1:-1);
    }
  }
  return d;
}

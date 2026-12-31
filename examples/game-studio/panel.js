import {createSurface} from '@lowtolerance/taf';
import {createBlockArt} from '@lowtolerance/taf/game/blocks';
import {cells,bitmap,palette,size} from './art.js';
import {tools,shortcuts,tiers,labels,offered,activeTier,clips,inks,names,buses} from './desk.js';

const modes=[
  ['Place','Actor','Skin','Speed'],['Paint','Brush','Erase','Brush'],['Paint','Ink','Frame','Time'],
  ['Shape','Actor','Push','Size'],['Mesh','Bounds','Brain','Sight'],['Action','Node','Root','Order'],
  ['Test','Color','Life','Rate'],['Test','Bus','Mute','Gain'],['Link','Lag','Loss','Lag'],
  ['Step','Back','Replay',''],['Open','Next','Prev',''],
];
const pos=b=>b?b.x.toFixed(2)+', '+b.y.toFixed(2):'offline';
const coord=c=>c.x+', '+c.y;
const cap=s=>s[0].toUpperCase()+s.slice(1);
const dot=(a,i)=>a===i?'» ':'  ';
function info(d) {
  const p=d.project,f=d.state,e=d.entity,b=d.body,n=f.network,ai=p.behavior,stat=d.stats;
  const body=['Actor   '+e.id,'Home    '+coord(e),'Now     '+pos(b),'Speed   '+e.speed,
    'Skin    '+e.sprite,'Shape   '+e.shape,'Radius  '+e.radius];
  const count=p.tiles.join('').split('*').length-1;
  const goal=f.won?'Gate reached':f.score+'/'+count+' shards';
  const meter=(v,n=10)=>'█'.repeat(Math.round(v*n/100))+'░'.repeat(n-Math.round(v*n/100));
  const collision=f.contacts[0]??'Clear';
  switch(d.title) {
    case 'Scene':return [d.play?'Fly with arrows    '+goal:e.id+'  '+coord(d.cursor)+'   '+goal,
      [...body,'','Shards  '+f.score+' / '+count,'Gate    '+(f.score===count?'Open':'Locked'),
        'Warden  '+f.intent,'','Arrows aim   X place','G fly demo']];
    case 'Tiles':return [names[d.brush]+'   '+coord(d.cursor)+'   '+goal,
      [...names.map((name,i)=>dot(i,d.brush)+name),'','Cell     '+coord(d.cursor),
        'Islands  '+(p.tiles.join('').split('#').length-1),'Shards   '+count,'','Click to paint','X applies brush','Z cycles brushes']];
    case 'Sprite':return [clips[d.sprite]+'  F'+(d.frame+1)+'/'+d.clip.frames.length+'  '+d.clip.period+' ticks   ink '+inks[d.ink],
      ['Clip    '+clips[d.sprite],'Frames  '+d.clip.frames.length,'Period  '+d.clip.period+' ticks','Pixel   '+coord(d.pixel),
        '','D duplicate','Del remove','[ ] frame','+ - duration','A assets']];
    case 'Body':return [e.id+'   '+e.shape+' '+e.radius+'   '+collision,
      [...body,'','Vx      '+(b?.vx??0).toFixed(2),'Vy      '+(b?.vy??0).toFixed(2),'Hits    '+f.contacts.length,...f.contacts,'','C push pilot']];
    case 'Routes':return [(d.mesh?'Mesh':'Path')+' '+f.triangles.length+' tris   Sight '+ai.range+'   '+f.intent,
      ['Walkable  '+f.mesh.length,'Triangles '+f.triangles.length,'Path      '+f.path.length,
        'Sight     '+ai.range,'Action    '+f.intent,'','X mesh  '+(d.mesh?'on':'off'),
        'Z bounds '+(d.showBody?'on':'off'),'C open brain','+ - sight range']];
    case 'Brain':return [ai.root+'   '+(d.node+1)+' '+ai.nodes[d.node]+'    '+f.intent,
      ['┌ '+ai.root.toUpperCase(),...ai.nodes.map((name,i)=>' '+(i===ai.nodes.length-1?'└':'├')+'─'+dot(i,d.node)+name+(f.activeNode===i?'  LIVE':'')),
        '','Action  '+f.intent,'D add    Del cut','+ - move node','C change root','5 path view']];
    case 'FX':return ['Rate '+p.particles.count+'   Life '+p.particles.life+'   Ink '+p.particles.color+'   Live '+f.particles.length,
      ['Rate   '+p.particles.count,'Life   '+p.particles.life+' ticks','Ink    '+p.particles.color,'Live   '+f.particles.length,'',
        'Z color    C life','Up/down lifetime','+ - emitter rate','X thrust pilot']];
    case 'Mix':return [buses[d.bus]+'   '+p.mix[buses[d.bus]]+'%   '+(f.sounds.at(-1)?.bus??'Quiet'),
      [...buses.flatMap((name,i)=>[dot(i,d.bus)+cap(name)+'  '+p.mix[name]+'%','  '+meter(p.mix[name],13)]),'',
        'X audition   C mute','+ - gain','Last    '+(f.sounds.at(-1)?.bus??'Quiet')]];
    case 'Peers':return [(p.network.enabled?'P2':'Off')+'   Lag '+p.network.lag+'t   Loss '+p.network.loss+'%   Q '+n.queued,
      ['Link    '+(p.network.enabled?'online':'offline'),'Delay   '+p.network.lag+' ticks','Loss    '+p.network.loss+'%','',
        'Sent    '+n.sent,'Dropped '+n.dropped,'Queued  '+n.queued,'Arrived '+n.delivered,'','Up/down loss','+ - lag','X toggle wing']];
    case 'Stats':return ['Sim '+stat.cost('sim')+'ms  Art '+stat.cost('draw')+'ms  '+Math.round(stat.fps)+'fps',
      ['Tick     '+f.tick,'Rate     12 Hz','Draw FPS '+(d.play?stat.fps.toFixed(1):'paused'),'Dropped  '+stat.dropped,
        'Sim ms   '+stat.cost('sim'),'Art ms   '+stat.cost('draw'),'Bodies   '+f.bodies.length,'FX       '+f.particles.length,
        'Hits     '+f.contacts.length,'Audio    '+f.sounds.length,'','Mean of last 60','Arrows thrust']];
    case 'Assets':return ['Asset '+(d.asset+1)+'/6    '+[...clips,...buses.slice(1)][d.asset],
      ['SPRITES',...clips.map((c,i)=>dot(d.asset,i)+c+'   '+p.sprites[c].frames.length+' fr'),'','SOUNDS',
        ...buses.slice(1).map((c,i)=>dot(d.asset,i+3)+c+'   '+p.mix[c]+'%'),'','X open editor']];
  }
}

const help=[
  '1 Scene   Arrows aim, X places actor',
  '2 Tiles   X paint, Z brush, C erase',
  '3 Sprite  D copy, Del cut, [ ] frame',
  '4 Body    X shape, + - size, C push',
  '5 Routes  X mesh, + - sight range',
  '6 Brain   D add, Del cut, + - order',
  '7 FX      X thrust, + - emitter rate',
  '8 Mix     X test, Z bus, + - gain',
  '9 Peers   X link, Z lag, C loss',
  '0 Stats   Frame costs and contacts',
  'A Assets   Tab next tool   Q quit',
  'P play   G guide   N step   R reset',
  'B rewind   F replay   T tier   V all',
  'U undo    Y redo    S save    L load',
];

// Buffer the chrome and cell art in one Surface. Only a negotiated bitmap
// viewport gets a second layer. Hits are registered with what was drawn.
export function layout(d,cols,rows,{max=3,reduced=false,renderer,cellPixels}={}) {
  const w=Math.min(cols,176),h=Math.min(rows,Math.max(30,Math.round(w*.32)+6));
  const pane=createSurface(w,h),hits=[],maps=[];
  pane.fill(0,0,w,h,' ',{fg:7,bg:0});
  const put=(x,y,str,fg=7,bg=0,len=w-x)=>{
    if (x>=0 && x<w && y>=0 && y<h) pane.put(x,y,String(str).slice(0,Math.min(len,w-x)),{fg,bg});
  };
  const area=(x,y,n,height,doit)=>hits.push({x,y,n,height,doit});
  const bind=(x,y,str,key,fg=14,bg=0)=>{
    put(x,y,str,fg,bg);
    area(x,y,str.length,1,()=>d.key(key,max));
  };
  const blit=(x,y,a)=>{
    for (let j=0;j<a.rows;j++) for(let i=0;i<a.cols;i++) {
      const k=j*a.cols+i;
      pane.set(x+i,y+j,a.ch[k],a.fg[k],a.bg[k]);
    }
  };
  const choices=offered(max),tier=activeTier(d.slot,choices);
  const wide=w>=74,slot=tiers.indexOf(tier),small=w<58;
  const f=d.state,p=d.project,compare=d.compare && choices.length===4;
  const [message,lines]=info(d);
  const dock=wide && !compare && !d.help?Math.min(28,Math.floor(w*.28)):0;
  const aw=w-dock;
  const strip=!wide && !d.help && !compare?Math.max(0,h-6-Math.max(11,Math.round(w*.28))):0;
  const ah=h-6-strip;
  const status=d.guide?'GUIDE':d.play?'LIVE':'HOLD';
  pane.fill(0,0,w,1,' ',{fg:15,bg:4});
  put(0,0,small?' G11 ':' GAME STUDIO ',0,6);
  const badge=compare?'4 VIEWS':labels[slot];
  const tick=' '+status+' '+String(f.tick).padStart(3,'0')+' ';
  const at=w-tick.length-badge.length-2;
  put(small?6:14,0,p.name.toUpperCase(),15,4,at-(small?6:14));
  if (w>=72) put(at-13,0,'REV '+d.editor.revision,14,4,12);
  bind(at,0,' '+badge+' ','t',15,5);
  bind(w-tick.length,0,tick,'p',d.play?0:15,d.play?2:1);
  const tabs=tools.map((name,i)=>' '+shortcuts[i].toUpperCase()+' '+name+' ');
  let first=0;
  while (tabs.slice(first,d.tool+1).join('').length>w-2) first++;
  let x=0;
  for (let i=first;i<tabs.length && x+tabs[i].length<=w-2;i++) {
    bind(x,1,tabs[i],shortcuts[i],i===d.tool?0:7,i===d.tool?3:0);x+=tabs[i].length;
  }
  bind(w-2,1,'» ','tab',14,4);
  const mini=(id,x,y,width,height,frame=0)=>{
    const a=createBlockArt(width,height,palette,slot===3?activeTier(2,choices):tier);
    const grid=p.sprites[id].frames[frame];
    const n=Math.max(1,Math.min(Math.floor(width/10),Math.floor(height*2/8)));
    const ox=(width-10*n)>>1,oy=(height*2-8*n)>>1;
    for(let j=0;j<8;j++) for(let i=0;i<10;i++) if (grid[j][i]!=='.')
      a.rect(ox+i*n,oy+j*n,n,n,grid[j][i]);
    blit(x,y,a.finish());
  };
  function sprite() {
    const n=Math.max(1,Math.min(Math.floor((aw-16)/20),Math.floor(ah/8)));
    const width=n*20,top=2+((ah-n*8)>>1),left=(aw-width-15)>>1;
    const grid=d.clip.frames[d.frame];
    for(let y=0;y<8;y++) for(let x=0;x<10;x++) {
      const px=left+x*n*2,py=top+y*n,c=grid[y][x],ink=parseInt(c,16);
      for(let j=0;j<n;j++) put(px,py+j,(c==='.'?'░':'█').repeat(n*2),c==='.'?((x+y)%2?8:4):ink);
      if (x===d.pixel.x && y===d.pixel.y) {
        put(px,py,'╔',ink===15?0:15,ink===15?7:6);
        put(px+n*2-1,py+n-1,'╝',ink===15?0:15,ink===15?7:6);
      }
    }
    const pixel=(i,j)=>({x:Math.floor(i/(2*n)),y:Math.floor(j/n)});
    area(left,top,width,n*8,(i,j,start)=>{
      const at=pixel(i,j);
      if (start) d.stroke(pixel(start.i,start.j),at);
      else d.point(at.x,at.y);
    });
    const x=left+width+2;
    mini(clips[d.sprite],x,top,10,4,d.frame);
    for(let i=0;i<17;i++) {
      const col=x+2*(i%6),row=top+4+Math.floor(i/6);
      put(col,row,(i===d.ink?'»':' ')+(i===16?'░':'█'),i===16?7:i,i===0?7:0);
      area(col,row,2,1,()=>{d.ink=i;});
    }
    bind(x,top+7,'D Copy','d');bind(x+7,top+7,'Del','delete');
    if (n>=2) {
      put(x,top+9,'FRAMES',14);
      for (let i=0;i<d.clip.frames.length;i++) {
        const fx=x+(i%3)*4,fy=top+10+Math.floor(i/3);
        put(fx,fy,' '+(i+1)+' ',i===d.frame?0:15,i===d.frame?3:4);
        area(fx,fy,3,1,()=>{d.frame=i;});
      }
      bind(x,top+13,'[ Prev','[');bind(x+7,top+13,'] Next',']');
    }
  }
  function assets() {
    const third=Math.floor(aw/3),height=Math.max(4,ah-4);
    for(let i=0;i<3;i++) {
      const ox=i*third,id=clips[i],clip=p.sprites[id];
      mini(id,ox,2,third,height,reduced?0:Math.floor(f.tick/clip.period)%clip.frames.length);
      for(let j=0;j<2;j++) {
        const a=i+j*3,y=2+height+j*2,name=j?buses[i+1]:id;
        const text=(j?name+' '+p.mix[name]+'%':name+' '+clip.frames.length+'f');
        put(ox,y,text.padStart((third+text.length)>>1).padEnd(third-1),a===d.asset?0:15,a===d.asset?3:4,third-1);
        area(ox,j?y:2,third-1,j?1:height+1,()=>{d.asset=a;d.key('x');});
      }
    }
  }
  function scene(x,y,width,height,index) {
    const overlay={reduced,cursor:d.tool===1 ||
      (!d.play && d.tool===0 && (d.cursor.x!==d.body?.x || d.cursor.y!==d.body?.y))?d.cursor:undefined,
      selected:!d.play && [0,3].includes(d.tool)?d.entity.id:undefined,
      path:d.tool===4,nav:d.tool===4 && d.mesh || d.tool===5,collision:d.tool===3 || d.tool===4 && d.showBody};
    if (index===3) maps.push({x,y,w:width,h:height,frame:bitmap(p,f,overlay,renderer)});
    else blit(x,y,cells(p,f,tiers[index],width,height,overlay));
    // Pixel hosts fit the image at its native aspect ratio. Ignore taps in
    // the letterbox and map cells relative to the visible picture.
    const ratio=index===3?(cellPixels?cellPixels.height/cellPixels.width:2):1;
    const fw=index===3?Math.min(width,height*ratio*size.width/size.height):width;
    const fh=index===3?Math.min(height,width*size.height/(ratio*size.width)):height;
    const tile=(i,j)=>({x:Math.floor((i+.5-(width-fw)/2)*16/fw),y:Math.floor((j+.5-(height-fh)/2)*9/fh)});
    area(x,y,width,height,(i,j,start)=>{
      const at=tile(i,j);
      if (start) d.stroke(tile(start.i,start.j),at);
      else d.point(at.x,at.y);
    });
  }
  d.stats.measure('draw',()=>{
    if (d.help) {
      for(let i=0;i<Math.min(h-2,help.length);i++) put(1,2+i,help[i],i%2?7:14);
    } else if (d.title==='Sprite') sprite();
    else if (d.title==='Assets') assets();
    else if (compare) {
      const hw=aw>>1,hh=ah>>1;
      for(let i=0;i<4;i++) {
        const ox=i%2?hw:0,oy=i<2?2:2+hh,width=ox?aw-hw:hw;
        put(ox,oy,(' '+labels[i]+'   '+f.tick).padEnd(width),i===0?0:15,[6,4,5,1][i]);
        area(ox,oy,width,1,()=>{d.slot=i;d.compare=false;});
        scene(ox,oy+1,width,(i<2?hh:ah-hh)-1,i);
      }
    } else scene(0,2,aw,ah,slot);
  });
  if (dock) {
    const x=aw+1;
    put(aw,2,(' '+d.title.toUpperCase()+'  /  '+(d.tool===0?'ENTITY':'INSPECT')).padEnd(dock),15,4,dock);
    for (let i=0;i<Math.min(ah-1,lines.length);i++) {
      const row=3+i,active=lines[i].includes('»');
      put(aw,row,'│',4);
      put(x,row,lines[i],active?11:i===0?14:7,0,dock-1);
      if (d.tool===1 && i<4) area(x,row,dock-1,1,()=>{d.brush=i;});
      if (d.tool===7 && i<8) area(x,row,dock-1,1,()=>{d.bus=i>>1;});
      if (d.tool===5 && i>0 && i<=p.behavior.nodes.length) area(x,row,dock-1,1,()=>{d.node=i-1;});
    }
    if (d.tool===0 && ah>=18) mini(d.entity.sprite,x+2,h-8,dock-5,4,d.body?.frame??0);
  }
  if (!d.help) {
    // In portrait put inspector readings below the art to keep tiles square.
    if (strip>0) {
      const half=w>>1;
      for(let j=0;j<strip;j++) for(let i=0;i<2;i++) {
        const text=lines[i*strip+j];
        if (text) put(i*half+1,2+ah+j,text,text.includes('»')?11:7,0,half-1);
      }
    }
    const y=h-4;
    put(0,y,(' '+message).padEnd(w),15,4);
    if (d.notice && message.length+d.notice.length+4<w) put(w-d.notice.length-1,y,d.notice,11,4);
    else if (d.notice) put(0,y,(' '+d.notice).padEnd(w),11,4);
    const [one,two,three,change]=modes[d.tool];
    const keys=(y,items)=>{
      let x=0;
      for(const [k,name] of items) {
        const str=' '+k.toUpperCase()+(name?' '+name:'');
        if (x+str.length>w) break;
        bind(x,y,str,k,15);put(x+1,y,k.toUpperCase(),14);
        x+=str.length+(small?0:1);
      }
    };
    const pair=change?[['-',''],['+',change]]:[];
    const extra=d.tool===2 || d.tool===5?[['d','Add'],['delete','Cut']]:[];
    keys(y+1,[['x',one],['z',two],['c',three],...pair,...extra,...(wide?[['u','Undo'],['y','Redo']]:[])]);
    keys(y+2,[['p',d.play?'Pause':'Play'],['n','Step'],['b','Back'],['f','Replay'],['r','Reset'],...(wide?[['g','Guide'],['?','Help']]:[])]);
    keys(y+3,[['t','Tier'],['v','All'],...(wide?[]:[['g','Guide'],['u','Undo'],['?','Help']]),['s','Save'],['l','Load'],['q','Quit']]);
    if (wide) {
      const content=d.guide?'ROUTE':'HISTORY';
      const bar=Math.min(19,w-53),past=Math.min(bar,Math.round((d.guide?f.tick/66:d.sim.historyLength/180)*bar));
      put(w-bar-11,y+3,content,8);
      put(w-bar-2,y+3,'▓'.repeat(past)+'░'.repeat(bar-past),d.play?10:12);
    }
  }
  const summary='Game Studio. '+p.name+'. '+(compare?'ANSI 16, ANSI 256, RGB, PIXEL':labels[slot])+
    '. '+d.title+'. Tick '+f.tick+'. '+status+'. Revision '+d.editor.revision+'. '+message+'. '+
    (d.help?help.join('. '):lines.filter(Boolean).join('. ')+'. '+modes[d.tool].slice(0,3).map((t,i)=>'XZC'[i]+' '+t).join('. '))+
    '. '+d.notice+' Tab next tool. P play. G guide. Question mark for help.';
  function hit(col,row,drag) {
    if (d.help) {d.help=false;return;}
    const found=hits.find(a=>col>=a.x && col<a.x+a.n && row>=a.y && row<a.y+a.height);
    if (!found) return;
    if (!drag) return found.doit(col-found.x,row-found.y);
    if (found.height<=1 || d.tool===10) return;
    const i=drag.x-found.x,j=drag.y-found.y;
    if (i>=0 && i<found.n && j>=0 && j<found.height)
      found.doit(col-found.x,row-found.y,{i,j});
  }
  return {pane,w,h,maps,summary,hit};
}

import { CAP, RECIPES } from './room.js';

// One layout for terminal surfaces and exclusive fullscreen bitmaps. A bitmap
// owns its HUD too, so a text layer never makes the host drop the pixel grant.
export const blockNames = Object.freeze([
  'Air','Bedrock','Stone','Earth','Moss','Wood','Leaf','Sand','Crystal',
]);

// Five bits per row, top to bottom. Only needed on the graphics path.
const glyphs = {
  A:[14,17,17,31,17,17,17], B:[30,17,17,30,17,17,30], C:[15,16,16,16,16,16,15],
  D:[30,17,17,17,17,17,30], E:[31,16,16,30,16,16,31], F:[31,16,16,30,16,16,16],
  G:[15,16,16,23,17,17,15], H:[17,17,17,31,17,17,17], I:[14,4,4,4,4,4,14],
  J:[7,2,2,2,2,18,12], K:[17,18,20,24,20,18,17], L:[16,16,16,16,16,16,31],
  M:[17,27,21,21,17,17,17], N:[17,25,25,21,19,19,17], O:[14,17,17,17,17,17,14],
  P:[30,17,17,30,16,16,16], Q:[14,17,17,17,21,18,13], R:[30,17,17,30,20,18,17],
  S:[15,16,16,14,1,1,30], T:[31,4,4,4,4,4,4], U:[17,17,17,17,17,17,14],
  V:[17,17,17,17,17,10,4], W:[17,17,17,21,21,21,10], X:[17,17,10,4,10,17,17],
  Y:[17,17,10,4,4,4,4], Z:[31,1,2,4,8,16,31],
  0:[14,17,19,21,25,17,14], 1:[4,12,4,4,4,4,14], 2:[14,17,1,2,4,8,31],
  3:[30,1,1,14,1,1,30], 4:[2,6,10,18,31,2,2], 5:[31,16,16,30,1,1,30],
  6:[14,16,16,30,17,17,14], 7:[31,1,2,4,8,8,8], 8:[14,17,17,14,17,17,14],
  9:[14,17,17,15,1,1,14], '-':[0,0,0,14], '.':[0,0,0,0,0,6,6],
  '/':[1,1,2,4,8,16,16], '!':[4,4,4,4,4,0,4], '?':[14,17,1,2,4,0,4],
  '+':[0,4,4,31,4,4,0], '_':[0,0,0,0,0,0,31],
  '█':[0,31,31,31,31,31,0], '░':[0,21,10,21,10,21,0],
};
const directions = ['N','NE','E','SE','S','SW','W','NW'];
const tiers = {ansi16:'16',indexed256:'256',truecolor:'RGB',graphics:'PIXEL'};
const keys = [
  ['WASD','Walk and strafe'],['Arrows','Look around'],['Space','Jump'],
  ['F / E','Mine / place'],['1-7','Choose block'],['I','Inventory / craft'],
  ['X / R','Strike / eat ration'],['T / Q','Change tier / quit'],
];

function painter(frame,tier) {
  const bitmap=tier==='graphics';
  const {width,height,pixels,pitch=width}=frame;
  const cols=bitmap ? Math.floor(width/6) : frame.cols;
  const rows=bitmap ? Math.floor(height/10) : frame.rows;
  function ink(ansi,index,rgb) {
    if (tier==='ansi16') return ansi;
    if (tier==='indexed256') return index;
    if (!bitmap) return 0x1000000|rgb;
    return (rgb>>8&0xf800) | (rgb>>5&0x7e0) | (rgb>>3&31);
  }
  const dark=ink(0,233,0x0d1924), paper=ink(15,231,0xfff9e5);
  const sun=ink(11,222,0xffce6d), ice=ink(14,122,0x69f6d2);
  const slate=ink(7,110,0x9cbbca), navy=ink(4,24,0x17436a), jade=ink(6,79,0x48d4b8);
  const ember=ink(9,203,0xff7156), rust=ink(1,88,0x92203f);
  function write(x,y,str,fg=paper,bg=dark) {
    if (y<0 || y>=rows) return;
    const line=str.toUpperCase().replace(/[^A-Z0-9+ .!?_@/█░-]/g,' ');
    for (let i=0; i<line.length && x+i<cols; i++) {
      if (x+i<0) continue;
      if (!bitmap) {
        frame.set(x+i,y,line[i],fg,bg);
        continue;
      }
      const glyph=glyphs[line[i]];
      const left=(x+i)*6+Math.floor((width%6)/2);
      const top=y*10+(y===rows-1 ? height%10 : 0);
      for (let v=0; v<10; v++) {
        const bits=glyph?.[v-1]??0;
        const k=(top+v)*pitch+left;
        for (let u=0; u<6; u++) pixels[k+u]=bits&(16>>u) ? fg : bg;
      }
    }
  }
  return {cols,rows,write,dark,paper,sun,ice,slate,navy,jade,ember,rust};
}

// Only the host knows which players are visible. Marker coordinates refer
// to the chest in the same units as the viewport (cells or pixels).
const suit=[
  ' 00000 ',' 02220 ',' 01110 ',' 02220 ','0000000',
  '0233320','0201020',' 02020 ',' 02020 ',' 00000 ',
];
export function paintPeers(frame,tier,markers) {
  if (!markers.length) return;
  const {cols,rows,write,dark,paper,sun,ice,navy}=painter(frame,tier);
  const {width,height,pixels,pitch=width}=frame;
  const colors=[dark,paper,ice,sun];
  const bitmap=tier==='graphics';
  for (const marker of markers) {
    const x=Math.round(marker.x), y=Math.round(marker.y);
    if (!(x>=0 && x<(bitmap ? width : cols) && y>=0 && y<(bitmap ? height : rows))) continue;
    const name=marker.name.slice(0,12).toUpperCase().replace(/[^A-Z0-9_.-]/g,' ').trim();
    const col=bitmap ? Math.floor(x/6) : x;
    const row=bitmap ? Math.floor((y-5)/10) : y;
    if (row>=2 && name) {
      const left=Math.max(0,Math.min(cols-name.length-2,col-Math.floor(name.length/2)-1));
      write(left,row-1,' '+name+' ',ice,navy);
    }
    if (!bitmap) {
      write(x,y,'@',sun,navy);
      continue;
    }
    for (let j=0;j<suit.length;j++) {
      const v=y-5+j;
      if (v<0 || v>=height) continue;
      for (let i=0;i<suit[j].length;i++) {
        const u=x-3+i;
        if (u>=0 && u<width && suit[j][i]!==' ')
          pixels[v*pitch+u]=colors[suit[j][i]];
      }
    }
  }
}

// Light edges keep both silhouettes readable in the caves. In ANSI the
// wing and thorn shapes identify each species independently of the inks.
const mote=[
  '  1     1  ',
  '   1   1   ',
  '111 111 111',
  '12213031221',
  ' 122111221 ',
  '  1213121  ',
  '  1213121  ',
  ' 122111221 ',
  ' 11  3  11 ',
  '     1     ',
  '           ',
];
const briar=[
  '1    1    1',
  '11  121  11',
  '12111211121',
  ' 122222221 ',
  '11000000011',
  '12033033021',
  ' 120000021 ',
  ' 112222211 ',
  '12 11011 21',
  '1  10 01  1',
  '  11   11  ',
];

export function paintCreatures(frame,tier,markers) {
  if (!markers.length) return;
  const {cols,rows,dark,paper,sun,ice,ember,rust}=painter(frame,tier);
  const bitmap=tier==='graphics';
  const {width,height,pixels,pitch=width}=frame;
  const focalLength=bitmap ? Math.min(width,height*1.85)/2.16 : Math.min(cols,rows*3.7)/2.16;
  for (const {x,y,depth,kind} of markers) {
    if (!(depth>0 && x>=0 && x<(bitmap ? width : cols) && y>=0 && y<(bitmap ? height : rows))) continue;
    const hostile=kind==='Briar';
    const span=focalLength*(hostile ? 1.2 : 0.85)/depth;
    if (!bitmap) {
      const glyph=hostile ? 'W' : '*';
      const outline=hostile ? ember : ice;
      const shape=span<2.5 ? glyph : hostile ? '\\W/' : '<*>';
      const put=(i,j,ch,fg)=>{
        if (i>=0 && i<cols && j>=0 && j<rows) frame.set(i,j,ch,fg,dark);
      };
      for (let i=0;i<shape.length;i++) {
        const col=x+i-(shape.length>>1);
        put(col,y,shape[i],shape[i]===glyph ? sun : outline);
        if (span>=6) put(col,y-1,(hostile ? '^^^' : '\\ /')[i],outline);
      }
      continue;
    }
    const art=hostile ? briar : mote;
    const colors=hostile ? [dark,ember,rust,sun] : [dark,paper,ice,sun];
    // Sample through the center of each destination pixel. An odd side
    // keeps the marker anchored to the same ray as its target.
    const radius=Math.max(2,Math.min(32,Math.floor(span/2)));
    const scale=art.length/(2*radius+1);
    for (let j=Math.max(-radius,-y);j<=radius && y+j<height;j++) {
      const row=art[Math.floor((j+radius+0.5)*scale)];
      for (let i=Math.max(-radius,-x);i<=radius && x+i<width;i++) {
        const pen=row[Math.floor((i+radius+0.5)*scale)];
        if (pen!==' ') pixels[(y+j)*pitch+x+i]=colors[pen];
      }
    }
  }
}

function paintBag({cols,rows,write,dark,paper,sun,ice,slate,navy,jade},
                  {inventory,selected,recipes=RECIPES,message,survival}) {
  // A compact panel uses the eighth inventory slot for feedback.
  const half=Math.min(23,Math.floor(cols/2)), width=half*2;
  const total=recipes.length+Number(!!survival);
  const tight=rows<7+total, height=Math.min(rows,6+total+(tight ? 0 : 1));
  const x=Math.floor((cols-width)/2), y=Math.floor((rows-height)/2);
  const count=id=>inventory[id]??0;
  const title=' CRAFT 1-'+total;
  const heading=tight && survival ? ' INVENTORY  '+title : ' INVENTORY';
  write(x,y,heading.padEnd(width-9)+' I CLOSE ',sun,navy);
  for (let id=2;id<=8;id++) {
    const col=x+(id<6 ? 0 : half), row=y+1+(id-2)%4;
    const text=' '+(id-1)+' '+blockNames[id].padEnd(half-7)+String(count(id)).padStart(3)+' ';
    if (id===selected) write(col,row,text,dark,jade);
    else write(col,row,text,count(id) ? paper : slate);
  }
  const start=y+(tight ? 5 : 6);
  const costCol=half-3;
  const noFooter=height===total+5;
  const summary=noFooter && message ? ' '+message : survival ? '   RATIONS '+survival.rations : tight ? title : '';
  write(x+half,y+4,summary.slice(0,half).padEnd(half),sun,navy);
  if (!tight) {
    write(x,y+5,title.padEnd(costCol)+'COST'.padEnd(width-costCol),sun,navy);
  }
  let blocked=false;
  recipes.forEach(({output,amount,cost},i)=>{
    const parts=Object.entries(cost);
    const ready=count(output)+amount<=CAP && parts.every(([id,n])=>count(id)>=n);
    if (!ready) blocked=true;
    const join=width>=36 ? ' + ' : '+';
    const ingredients=parts.map(([id,n])=>n+' '+blockNames[id]).join(join);
    const row=start+i;
    write(x,row,' '+(i+1)+(ready ? ' ' : '!'),ready ? ice : sun);
    write(x+3,row,(' '+amount+' '+blockNames[output]).padEnd(costCol-3),ready ? paper : slate);
    write(x+costCol,row,ingredients.padEnd(width-costCol),ready ? ice : slate);
  });
  if (survival) {
    const ready=count(6)>=2 && survival.rations<99;
    if (!ready) blocked=true;
    const row=start+recipes.length;
    write(x,row,ready ? ' 5 ' : ' 5!',ready ? ice : sun);
    write(x+3,row,' 1 RATION'.padEnd(costCol-3),ready ? paper : slate);
    write(x+costCol,row,'2 LEAF'.padEnd(width-costCol),ready ? ice : slate);
  }
  if (noFooter) return;
  const note=message || (blocked ? '! NEED MATERIALS OR SPACE' : 'ALL RECIPES READY');
  write(x,y+height-1,(' '+note).slice(0,width).padEnd(width),message ? sun : paper,navy);
}

function vitals(canvas,{health,food,rations},phase) {
  const {cols,write,dark,paper,ice,sun,slate,navy,rust}=canvas;
  let x=0;
  const part=(text,fg,bg=dark)=>{
    write(x,1,text,fg,bg);
    x+=text.length;
  };
  function stat(name,n,color) {
    const amount=String(n).padStart(2)+(cols>=38 ? '/10' : '');
    part(' '+name+' '+amount,n<=2 ? paper : color,n<=2 ? rust : dark);
    if (cols>=70) {
      part(' ',dark);
      part('█'.repeat(n),color);
      part('░'.repeat(10-n),slate);
    }
  }
  part(' '+phase.padEnd(5)+' ',phase==='Night' ? ice : sun,navy);
  stat('HP',health,ice);
  stat('FOOD',food,sun);
  part(' R EAT '+String(rations).padStart(2)+' ',rations ? paper : slate);
  if (x+10<=cols) {
    part(' X STRIKE ',paper,navy);
    return true;
  }
  return false;
}

export function paintHUD(frame,tier,state) {
  const {player,selected,hit,message,help,bag,biome='Sunspire',online=1,inventory={},survival,sky,focus}=state;
  const {width,height,pixels,pitch=width}=frame;
  const canvas=painter(frame,tier);
  const {cols,rows,write,dark,paper,sun,ice,slate,navy,jade,ember,rust}=canvas;
  const center=n=>Math.floor((cols-n)/2);
  if (survival?.health===0) {
    const x=center(28), y=Math.floor((rows-3)/2);
    write(x,y,' SUNSPIRE          HP 0/10  ',paper,rust);
    write(x,y+1,(' '+(message || 'You fell in '+biome)).slice(0,27).padEnd(28),sun);
    write(x,y+2,' ENTER RESPAWN       Q QUIT ',paper,navy);
    return;
  }
  if (help) {
    const x=center(28), y=Math.floor((rows-keys.length-2)/2);
    write(x,y,' SUNSPIRE          CONTROLS ',sun,navy);
    keys.forEach(([key,action],i)=>{
      write(x,y+i+1,' '+key.padEnd(8),ice);
      write(x+9,y+i+1,action.padEnd(19));
    });
    write(x,y+keys.length+1,' H                   RETURN ',dark,jade);
    return;
  }
  if (bag) return paintBag(canvas,state);
  const strikeHint=survival && vitals(canvas,survival,sky?.phase??'Day');

  const direction=directions[Math.round(player.yaw*4/Math.PI)&7];
  const aim=focus ? focus.kind+' '+focus.hp+' HP'+(strikeHint ? '' : '  X STRIKE') :
    hit ? blockNames[hit.id]+' '+hit.distance.toFixed(1) : 'Out of reach';
  const badge=' '+tiers[tier]+' ';
  const xyz=[player.x,player.y,player.z].map(Math.floor).join(' ');
  const ribbon=cols>=40 ? ' TAF-CRAFT ' : '';
  const users=' '+online+(cols>=60 ? ' ONLINE ' : ' ON ');
  const right=cols-badge.length-users.length;
  const left=ribbon.length+1;
  const region=biome.slice(0,right-left-direction.length-3);
  const available=right-left-direction.length-region.length-3;
  const position=direction+(available>=aim.length+xyz.length+4 ? '  '+xyz : '');
  write(0,0,' '.repeat(cols));
  write(0,0,ribbon,sun,navy);
  write(left,0,region,sun);
  write(left+region.length+2,0,position,ice);
  write(right,0,users,ice);
  write(cols-badge.length,0,badge,paper,navy);
  if (available>=aim.length+2) write(right-aim.length-1,0,aim,focus ? sun : hit ? paper : slate);

  const bottom=rows-1;
  const slot=' '+(selected-1)+' '+blockNames[selected]+' X'+(inventory[selected]??0)+' ';
  write(0,bottom,' '.repeat(cols));
  write(0,bottom,slot,dark,jade);
  const hints=['1-7 SELECT  F MINE  E PLACE  I BAG  T TIER  H HELP  Q QUIT',
    '1-7 SELECT  F MINE  E PLACE  I BAG  H HELP',
    'F MINE  E PLACE  I BAG  H HELP','F DIG E PUT I BAG H HELP','F/E EDIT I BAG H HELP'];
  const hint=hints.find(s=>slot.length+s.length+2<=cols)??'I BAG  H HELP';
  write(cols-hint.length-1,bottom,hint,slate);

  const notice=message || ((hit || focus) && available<aim.length+2 ? aim : '');
  if (notice) {
    const note=' '+notice.slice(0,cols-2)+' ';
    write(center(note.length),bottom-1,note,sun);
  }
  const sight=focus?.kind==='Briar' ? ember : focus || hit ? sun : paper;
  if (tier!=='graphics') {
    // A thin text sprite can be a single cell. Keep its identifying
    // character under the crosshair when a strike would hit.
    const x=Math.floor(cols/2), y=Math.floor(rows/2);
    const mark=frame.ch[y*cols+x];
    if(!focus || (mark!=='W' && mark!=='*')) write(x,y,'+',sight);
    return;
  }
  const middle=Math.floor(height/2)*pitch+Math.floor(width/2);
  // Hollow sight keeps the exact point of contact visible on a close face.
  for (const delta of [-4,-3,-2,2,3,4]) {
    pixels[middle+delta+pitch]=pixels[middle+delta*pitch+1]=dark;
    pixels[middle+delta]=pixels[middle+delta*pitch]=sight;
  }
}

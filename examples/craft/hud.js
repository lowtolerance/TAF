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
};
const directions = ['N','NE','E','SE','S','SW','W','NW'];
const tiers = {ansi16:'16',indexed256:'256',truecolor:'RGB',graphics:'PIXEL'};
const keys = [
  ['WASD','Walk and strafe'],['Arrows','Look around'],['Space','Jump'],
  ['F / E','Mine / place'],['1-7','Choose block'],['I','Inventory / craft'],
  ['T','Change tier'],['Q','Quit'],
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
  function write(x,y,str,fg=paper,bg=dark) {
    if (y<0 || y>=rows) return;
    const line=str.toUpperCase().replace(/[^A-Z0-9+ .!?_@/-]/g,' ');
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
  return {cols,rows,write,dark,paper,sun,ice,slate,navy,jade};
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

function paintBag({cols,rows,write,dark,paper,sun,ice,slate,navy,jade},
                  {inventory,selected,recipes=RECIPES,message}) {
  // At 32x10 the recipe heading uses the eighth (unused) inventory slot.
  const half=Math.min(23,Math.floor(cols/2)), width=half*2;
  const tight=rows===10, height=6+recipes.length+(tight ? 0 : 1);
  const x=Math.floor((cols-width)/2), y=Math.floor((rows-height)/2);
  const count=id=>inventory[id]??0;
  write(x,y,' INVENTORY'.padEnd(width-9)+' I CLOSE ',sun,navy);
  for (let id=2;id<=8;id++) {
    const col=x+(id<6 ? 0 : half), row=y+1+(id-2)%4;
    const text=' '+(id-1)+' '+blockNames[id].padEnd(half-7)+String(count(id)).padStart(3)+' ';
    if (id===selected) write(col,row,text,dark,jade);
    else write(col,row,text,count(id) ? paper : slate);
  }
  const start=y+(tight ? 5 : 6);
  const costCol=half-3;
  const title=' CRAFT 1-'+recipes.length;
  if (tight) write(x+half,y+4,title.padEnd(half),sun,navy);
  else {
    write(x+half,y+4,' '.repeat(half));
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
  const note=message || (blocked ? '! NEED MATERIALS OR SPACE' : 'ALL RECIPES READY');
  write(x,y+height-1,(' '+note).slice(0,width).padEnd(width),message ? sun : paper,navy);
}

export function paintHUD(frame,tier,state) {
  const {player,selected,hit,message,help,bag,biome='Sunspire',online=1,inventory={}}=state;
  const {width,height,pixels,pitch=width}=frame;
  const canvas=painter(frame,tier);
  const {cols,rows,write,dark,paper,sun,ice,slate,navy,jade}=canvas;
  const center=n=>Math.floor((cols-n)/2);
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

  const direction=directions[Math.round(player.yaw*4/Math.PI)&7];
  const aim=hit ? blockNames[hit.id]+' '+hit.distance.toFixed(1) : 'Out of reach';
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
  if (available>=aim.length+2) write(right-aim.length-1,0,aim,hit ? paper : slate);

  const bottom=rows-1;
  const slot=' '+(selected-1)+' '+blockNames[selected]+' X'+(inventory[selected]??0)+' ';
  write(0,bottom,' '.repeat(cols));
  write(0,bottom,slot,dark,jade);
  const hints=['1-7 SELECT  F MINE  E PLACE  I BAG  T TIER  H HELP  Q QUIT',
    '1-7 SELECT  F MINE  E PLACE  I BAG  H HELP',
    'F MINE  E PLACE  I BAG  H HELP','F DIG E PUT I BAG H HELP','F/E EDIT I BAG H HELP'];
  const hint=hints.find(s=>slot.length+s.length+2<=cols)??'I BAG  H HELP';
  write(cols-hint.length-1,bottom,hint,slate);

  const notice=message || (hit && available<aim.length+2 ? aim : '');
  if (notice) {
    const note=' '+notice.slice(0,cols-2)+' ';
    write(center(note.length),bottom-1,note,sun);
  }
  if (tier!=='graphics') {
    write(Math.floor(cols/2),Math.floor(rows/2),'+',hit ? sun : paper);
    return;
  }
  const middle=Math.floor(height/2)*pitch+Math.floor(width/2);
  // Hollow sight keeps the exact point of contact visible on a close face.
  for (const delta of [-4,-3,-2,2,3,4]) {
    pixels[middle+delta+pitch]=pixels[middle+delta*pitch+1]=dark;
    pixels[middle+delta]=pixels[middle+delta*pitch]=hit ? sun : paper;
  }
}

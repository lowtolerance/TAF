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
};
const directions = ['N','NE','E','SE','S','SW','W','NW'];
const tiers = {ansi16:'16',indexed256:'256',truecolor:'RGB',graphics:'PIXEL'};
const keys = [
  ['WASD','Walk and strafe'],['Arrows','Look around'],['Space','Jump'],
  ['F / E','Mine / place'],['1-7','Choose block'],['T','Change tier'],['Q','Quit'],
];

export function paintHUD(frame,tier,{player,selected,hit,message,help}) {
  const bitmap=tier==='graphics';
  const {width,height,pixels,pitch=width}=frame;
  const cols=bitmap ? Math.floor(width/6) : frame.cols;
  const rows=bitmap ? Math.floor(height/10) : frame.rows;
  const center=n=>Math.floor((cols-n)/2);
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
    const line=str.toUpperCase().replace(/[^A-Z0-9+ .!?/-]/g,' ');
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

  const direction=directions[Math.round(player.yaw*4/Math.PI)&7];
  const aim=hit ? blockNames[hit.id]+' '+hit.distance.toFixed(1) : 'Out of reach';
  const badge=' '+tiers[tier]+' ';
  const xyz=[player.x,player.y,player.z].map(Math.floor).join(' ');
  const position=cols>=64 && xyz.length<=21 ? direction+'  '+xyz : direction;
  const ribbon=cols>=64 ? ' TAF-CRAFT / SUNSPIRE ' : ' TAF-CRAFT ';
  write(0,0,' '.repeat(cols));
  write(0,0,ribbon,sun,navy);
  write(ribbon.length+1,0,position,ice);
  write(cols-badge.length,0,badge,paper,navy);
  const room=cols-badge.length-ribbon.length-position.length-3;
  const focus=aim.length<=room ? aim : hit ? blockNames[hit.id] : 'Far';
  write(cols-badge.length-focus.length-1,0,focus,hit ? paper : slate);

  const bottom=rows-1;
  const slot=' '+(selected-1)+' '+blockNames[selected]+' ';
  write(0,bottom,' '.repeat(cols));
  write(0,bottom,slot,dark,jade);
  const hints=['1-7 SELECT   F MINE   E PLACE   T TIER   H HELP   Q QUIT',
    '1-7 SELECT  F MINE  E PLACE  H HELP','F MINE  E PLACE  H HELP','F DIG E PLACE H HELP'];
  const hint=hints.find(s=>slot.length+s.length+1<=cols)??'H HELP';
  write(cols-hint.length-1,bottom,hint,slate);

  if (message) {
    const note=' '+message.slice(0,cols-2)+' ';
    write(center(note.length),bottom-1,note,sun);
  }
  if (!bitmap) {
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

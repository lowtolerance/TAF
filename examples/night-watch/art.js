import {loadGameAssets,packGameAssets} from '@lowtolerance/taf/game';
import {createSurface} from '@lowtolerance/taf';
import {floor,width,height,wall,directions} from './simulation.js';

const palette={
  W:0xfffae6,B:0x101126,V:0x313650,P:0x7960c4,T:0x12b89b,C:0x5dffdc,
  R:0xfe435c,D:0xa32357,O:0xff9955,Y:0xffdf65,H:0x417395,
};
function art(glyph,fg,rgb,rows) {
  return {glyph,fg,variants:{truecolor:{fg:rgb}},...(rows && {rows,palette})};
}
const tiles={
  deck:art('░',0,0x090c1b), shade:art('▒',4,0x20264b), steel:art('▓',4,0x363da0),
  wall:art('▀',12,0x758bff), neon:art('▄',5,0xc25bff), lamp:art('─',13,0xff99ff),
  white:art('■',15,palette.W), vision:art('▓',1,0xdd2b49), hot:art('▀',9,0xff5861),
  route:art('+',13,0xf4a9ff), suit:art('▌',6,palette.T), brass:art('▀',3,0xd37b22),
  hatch:art('▐',2,0x119865),
  key:art('K',11,palette.Y,[
    '          ','   YYYY   ','  YW  YY  ','  YY  YY  ','   YYYY   ',
    '    YO    ','    YYY   ','    YO    ','    YYY   ','          ',
  ]),
  exit:art('E',10,0x69ffa1,[
    ' TTTTTTTT ',' T      C ',' T   C  C ',' T   CC C ',' T CCCCC  ',
    ' T CCCCC  ',' T   CC C ',' T   C  C ',' T      C ',' TTTTTTTT ',
  ]),
  runner:art('■',14,palette.C,[
    '   CCCC   ','  CWTTTC  ',' CTTHHHHT ',' CBBBBBBC ',' CTBCCBCB ',
    '  TBBBBT  ',' TCCTTTTC ',' CBBCCBBC ','   H  H   ','  CC  CC  ',
  ]),
};
let drone=[
  '    YY    ','   OOOO   ','  O RR O  ',' RRRRRRRR ',' DRWBBWRD ',
  ' DRBCCBRD ',' DRRRRRRD ','  DDDDDD  ',' R  DD  R ','          ',
];
for (const [name,glyph] of Object.entries({up:'^',right:'»',down:'v',left:'«'})) {
  tiles[name]=art(glyph,9,0xff5365,drone);
  const before=drone;
  drone=before.map((_,i)=>before.map((_,j)=>before[9-j][i]).join(''));
}
const artPack=loadGameAssets(packGameAssets({version:1,sprites:tiles}));

export function facingName(vector) {
  return Object.keys(directions).find(k=>directions[k].x===vector.x && directions[k].y===vector.y);
}

// Both views use the real perception and route queries. Never reveal a target
// to a guard just because the caller switched on the inspector.
function paint(watch,inspect,tile,sprite) {
  const {game:{world},guards,player,pos}=watch;
  const route=new Set(inspect ? watch.path(guards[inspect-1]).map(p=>p.y*width+p.x) : []);
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    if (wall(x,y)) { tile('wall',x,y); continue; }
    const lit=watch.visible({x,y});
    tile(lit ? 'vision' : 'deck',x,y);
    if (route.has(y*width+x)) sprite('route',x,y);
    if (floor[y][x]==='K' && !world.get(player,'key')) sprite('key',x,y,lit);
    if (floor[y][x]==='E') sprite('exit',x,y,lit);
  }
  for (const id of guards) {
    const {x,y}=pos(id);
    sprite(facingName(world.get(id,'facing')),x,y);
  }
  const {x,y}=pos(player);
  sprite('runner',x,y);
}

// A tile is two cells on a pocket board and four by two at 80x25.
// Tall phones get a second row for the faces and light strips.
// Classic backgrounds use the low eight colors (bright is foreground only).
export function cells(watch,inspect,tier='ansi16',{cols=38,rows=10,reducedMotion=false}={}) {
  const frame=createSurface(Math.min(cols,width*4),Math.min(rows,height*2));
  // Divide the available cells between tile edges. Spend extra rows on
  // the playable area first, then expand the top and bottom light strips.
  const edge=Math.min(4,Math.floor((frame.cols-(width-2)*2)/2));
  const inner=Math.min((height-2)*2,frame.rows-2);
  const xs=Array.from({length:width+1},(_,i)=>i===0 ? 0 : i===width ? frame.cols :
    edge+Math.round((i-1)*(frame.cols-2*edge)/(width-2)));
  const ys=Array.from({length:height+1},(_,j)=>j===0 ? 0 : j===height ? frame.rows :
    Math.ceil((frame.rows-inner)/2)+Math.round((j-1)*inner/(height-2)));
  function bounds(i,j) {
    const x=xs[i],y=ys[j],w=xs[i+1]-x,h=ys[j+1]-y;
    return {x,y,w,h,wide:w===4,tall:h===2};
  }
  const ink=Object.fromEntries(Object.keys(tiles).map(id=>[id,artPack.cell(id,tier).fg]));
  const {game:{world},player}=watch;
  const tick=reducedMotion ? 0 : world.tick;
  const alarm=watch.result()==='caught', clear=watch.result()==='escaped';
  const held=world.get(player,'key');
  function put(x,y,glyph,fg,bg=ink.deck) {
    frame.put(x,y,glyph,{fg,bg});
  }

  // The perimeter is a power rail. Its scan lights advance on a turn only.
  function rail(i,j,{x,y,w,h,wide,tall}) {
    const top=j===0, left=i===0, right=i===width-1;
    const glow=alarm ? ink.vision : clear ? ink.hatch : ink.neon;
    const led=alarm ? ink.hot : clear ? ink.exit : ink.lamp;
    const panel=alarm ? ink.vision : clear ? ink.hatch : ink.steel;
    if (top || j===height-1) {
      const line=y+(top ? h-1 : 0);
      const face=top ? '▄' : '▀';
      put(x,line,face.repeat(w),panel);
      if (left || right) {
        put(x,line,face.repeat(w),led,panel);
      } else if ((i+1)%4===0) {
        put(x+(wide ? 1 : 0),line,face.repeat(2),glow);
      }
      if (tall) {
        const rim=top ? y : y+1;
        const scan=(i+(top ? -1 : 1)*(tick%width)+width)%width;
        put(x,rim,'░'.repeat(w),ink.steel);
        if (left || right) put(x,rim,(top ? '▄' : '▀').repeat(w),glow);
        else if (scan===0 || scan===9) put(x,rim,face.repeat(2),led,panel);
        else if (i%4===2) put(x,rim,'≡≡',ink.wall);
      }
    } else {
      const line=x+(left ? w-2 : 0);
      for (let v=0;v<h;v++) {
        put(line,y+v,left ? '▐█' : '█▌',panel);
        if (wide) put(x+(left ? 0 : 2),y+v,left ? ' ░' : '░ ',ink.steel);
        if (w===3) put(left ? x : x+2,y+v,'░',ink.steel);
      }
      if (j===2 || j===7) put(line+(left ? 1 : 0),y,'▀',glow,panel);
      if (j===4 || j===5) put(line+(left ? 1 : 0),y,left ? '▌' : '▐',led,panel);
    }
  }

  // Linked, illuminated caps over a recessed face. Terminate the side
  // bevel at adjoining bulkheads so the solid silhouette follows the maze.
  function bulkhead(i,j,{x,y,w,h,wide,tall}) {
    const left=wall(i-1,j), right=wall(i+1,j), above=wall(i,j-1);
    const lamp=(i*3+j)%5===0;
    put(x,y,'▀'.repeat(w),above ? ink.steel : ink.wall,ink.steel);
    if (!tall) {
      if (!left && !right) put(x+1,y,'▓',ink.steel);
      if (lamp) put(x,y,'▀',ink.neon,ink.steel);
      return;
    }
    put(x,y+1,'▓'.repeat(w),ink.steel);
    if (wide) {
      if (!left) for (let v=0;v<h;v++) put(x,y+v,'▐',ink.steel);
      if (!right) for (let v=0;v<h;v++) put(x+w-1,y+v,'▌',ink.steel);
    }
    if (lamp) put(x+(w>2 ? 1 : 0),y+1,'▀'.repeat(wide ? 2 : 1),ink.neon);
    else if (wide && (i+j)%3===0) put(x+1,y+1,'≡≡',ink.steel);
  }

  function tile(id,i,j) {
    const box=bounds(i,j);
    const {x,y,w,h,wide,tall}=box;
    if (id==='wall') {
      if (!i || !j || i===width-1 || j===height-1) rail(i,j,box);
      else bulkhead(i,j,box);
    } else if (id==='vision') {
      for (let k=0;k<w;k++) {
        // Interlocking hazard stripes, legible without color.
        put(x+k,y,k%2 ? '▒' : '▓',ink.vision);
        if (tall) put(x+k,y+1,k%2 ? '░' : '▒',ink.vision);
      }
    } else {
      for (let v=0;v<h;v++) put(x,y+v,' '.repeat(w),ink.shade);
      if (w>2 && tall && wall(i,j-1) && j!==1) put(x+1,y,'░'.repeat(w-2),ink.shade);
      if ((i+j*3)%7===0) put(x,y+h-1,wide ? ' ≡≡' : '≡',ink.shade);
      else if (w>2 && tall && (i+j)%2) put(x+1,y+1,'·',ink.shade);
    }
  }
  function sprite(id,i,j,lit) {
    const {x,y,w,wide,tall}=bounds(i,j);
    const mid=x+(wide ? 1 : 0);
    if (id==='route') {
      put(x+(w>2 ? 1 : 0),y,'+',ink.route);
    } else if (id==='key') {
      // Leave sight visible when a guard looks across an objective.
      put(mid,y,'K',ink.deck,ink.brass);
      put(mid+1,y,'▄',ink.key,lit ? ink.vision : ink.deck);
      if (wide) put(x,y,'▐',ink.key);
      if (tall) put(mid+1,y+1,'▀',ink.key);
      if (w>2) put(x+w-1,y,'▄',ink.brass);
    } else if (id==='exit') {
      put(mid,y,'E',ink.deck,ink.hatch);
      put(mid+1,y,held ? '»' : '║',ink.exit,lit ? ink.vision : ink.hatch);
      if (tall) put(mid,y+1,'▀▀',ink.exit,ink.hatch);
      if (wide) put(x,y,'▐',ink.exit);
      if (w>2) put(x+w-1,y,'▌',ink.exit);
      if (tall && wide) put(x,y+1,'▐',ink.hatch);
      if (tall && w>2) put(x+w-1,y+1,'▌',ink.hatch);
      if (tall && held) put(mid,y+1,'»»',ink.white,ink.hatch);
    } else if (id==='runner') {
      // A whistle lights the shoulder signal for one turn. Retain the
      // cyan suit even on the capture frame, with a red perimeter alarm.
      const whistle=world.get(player,'noise');
      put(mid,y,'■■',ink.deck,ink.suit);
      if (wide) put(x,y,'▄',ink.runner);
      if (w>2) put(x+w-1,y,'▄',ink.runner);
      if (tall && wide) put(x,y+1,'▀',whistle ? ink.white : ink.suit);
      if (tall && w>2) put(x+w-1,y+1,'▀',ink.suit);
      if (tall) put(mid,y+1,'▀▀',ink.runner,ink.suit);
      else put(mid+1,y,'▀',ink.runner,ink.suit);
      if (!(wide && tall) && whistle) put(mid,y,'■',ink.white,ink.suit);
    } else {
      // Guard drones keep the orientation vane visible on tiny boards.
      const arrow=artPack.cell(id,tier).glyph;
      const west=id==='left', down=id==='down';
      put(mid,y,'■■',ink.deck,ink.vision);
      if (tall) put(mid,y+1,'▀▀',ink.brass);
      put(mid+(west ? 0 : 1),down && tall ? y+1 : y,arrow,ink.white,ink.vision);
      if (wide) put(x,y,'▄',west || id==='up' ? ink.key : ink.hot);
      if (w>2) put(x+w-1,y,'▄',id==='right' || id==='up' ? ink.key : ink.hot);
      if (tall && wide) put(x,y+1,'▀',down ? ink.key : ink.vision);
      if (tall && w>2) put(x+w-1,y+1,'▀',down ? ink.key : ink.vision);
    }
  }
  paint(watch,inspect,tile,sprite);
  return frame;
}

export const pixels={width:width*12,height:height*12};
export function bitmap(watch,inspect,r) {
  r.begin({background:0x080b19});
  function tile(id,i,j) {
    const x=i*12,y=j*12;
    if (id==='wall') {
      r.rect(x,y,12,11,0x20203e).rect(x,y,12,8,0x383a62)
        .rect(x,y,12,1,0x69729b).rect(x,y,1,8,0x262846)
        .rect(x+1,y+1,10,1,0x474b76).rect(x+3,y+9,6,1,0x101428);
      if ((i+3*j)%7===0) r.rect(x+3,y+3,6,3,0x101428).rect(x+4,y+4,4,1,0x75b3ff);
      else r.rect(x+2,y+6,1,1,0x22223e).rect(x+9,y+6,1,1,0x22223e);
    } else if (id==='vision') {
      r.rect(x,y,12,12,0x5d1737).rect(x,y,11,11,0x861f3d);
      for (let a=1;a<11;a+=3) r.rect(x+a,y+10-a,2,2,0xbe3e50);
    } else {
      r.rect(x,y,11,11,(i+j)%2 ? 0x141831 : 0x12152c).rect(x+1,y+1,1,1,0x343950);
      if ((i+j*3)%8===0) for (let k=0;k<3;k++) r.rect(x+3,y+3+2*k,5,1,0x090c1c);
    }
  }
  function sprite(id,i,j) {
    const x=i*12, y=j*12;
    if (id==='route') {
      r.rect(x+3,y+5,6,2,0xe2a4ff).rect(x+5,y+3,2,6,0xe2a4ff);
      return;
    }
    r.sprite(artPack.sprite(id,'graphics'),x+1,y+1,{outline:0x070817})
      .light(x+6,y+6,19,id==='runner' ? .55 : .3);
  }
  paint(watch,inspect,tile,sprite);
  return r.finish();
}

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
  wall:art('#',7,0x7086ad), deck:art('.',8,0x384766),
  vision:art(':',12,0xff5461), route:art('+',13,0xdd97ff),
  key:art('K',14,palette.Y,[
    '          ','   YYYY   ','  YW  YY  ','  YY  YY  ','   YYYY   ',
    '    YO    ','    YYY   ','    YO    ','    YYY   ','          ',
  ]),
  exit:art('E',10,0x69ffa1,[
    ' TTTTTTTT ',' T      C ',' T   C  C ',' T   CC C ',' T CCCCC  ',
    ' T CCCCC  ',' T   CC C ',' T   C  C ',' T      C ',' TTTTTTTT ',
  ]),
  runner:art('@',11,palette.C,[
    '   CCCC   ','  CWTTTC  ',' CTTHHHHT ',' CBBBBBBC ',' CTBCCBCB ',
    '  TBBBBT  ',' TCCTTTTC ',' CBBCCBBC ','   H  H   ','  CC  CC  ',
  ]),
};
let drone=[
  '    YY    ','   OOOO   ','  O RR O  ',' RRRRRRRR ',' DRWBBWRD ',
  ' DRBCCBRD ',' DRRRRRRD ','  DDDDDD  ',' R  DD  R ','          ',
];
for (const [name,glyph] of Object.entries({up:'^',right:'>',down:'v',left:'<'})) {
  tiles[name]=art(glyph,12,0xff5365,drone);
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
    if (floor[y][x]==='K' && !world.get(player,'key')) sprite('key',x,y);
    if (floor[y][x]==='E') sprite('exit',x,y);
  }
  for (const id of guards) {
    const {x,y}=pos(id);
    sprite(facingName(world.get(id,'facing')),x,y);
  }
  const {x,y}=pos(player);
  sprite('runner',x,y);
}

export function cells(watch,inspect,tier='ansi16') {
  const frame=createSurface(width*2,height);
  function stamp(id,x,y) {
    const {glyph,fg}=artPack.cell(id,tier);
    frame.set(2*x,y,glyph,fg,0);
  }
  paint(watch,inspect,(id,x,y)=>{
    stamp(id,x,y);
    if (id==='wall') stamp(id,x+.5,y);
  },stamp);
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

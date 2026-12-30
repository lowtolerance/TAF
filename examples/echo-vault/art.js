import {createSurface} from '@lowtolerance/taf';
import {loadGameAssets,packGameAssets} from '@lowtolerance/taf/game';

const art=(glyph,fg,color)=>({glyph,fg,variants:{truecolor:{fg:color}}});
const tiles=loadGameAssets(packGameAssets({version:1,sprites:{
  rock:art('#',7,0x4486a4),water:art('.',8,0x255578),glow:art('+',10,0x71f4bf),
  beacon:art('*',11,0xffd268),gate:art('E',10,0x8dfa88),diver:art('@',15,0xfff6de),
  1:art('1',11,0xffea89),2:art('2',14,0x3adeff),3:art('3',13,0xff77a9),4:art('4',9,0xff7762),
}}));

function scene(level,state,id,scan,draw) {
  const {map,beacons}=level,me=state.entities[id-1];
  for (let y=0;y<map.height;y++) for (let x=0;x<map.width;x++)
    draw(map.rows[y][x]==='#'?'rock':'water',x,y);
  if (scan) for (const {x,y} of level.path(me).slice(1,-1)) draw('glow',x,y);
  const {x,y}=map.exit;
  draw('gate',x,y);
  for (const a of state.entities) if (!a.safe && a.id!==id) draw(String(a.id),a.x,a.y);
  if (!me.charged) draw('beacon',beacons[id-1].x,beacons[id-1].y);
  draw('diver',me.x,me.y);
}

export function cells(level,state,id,scan,tier='ansi16') {
  const surface=createSurface(38,10);
  scene(level,state,id,scan,(key,x,y)=>{
    const {glyph,fg}=tiles.cell(key,tier);
    surface.set(x*2,y,glyph,fg,0);
    surface.set(x*2+1,y,key==='rock'?'#':' ',fg,0);
  });
  return surface;
}

export const pixels={width:304,height:160};
const suits={diver:0xffefa9,1:0xffea89,2:0x44ddec,3:0xff73a7,4:0xf7884b};
export function bitmap(level,state,id,scan,r) {
  r.begin({background:0x071627});
  scene(level,state,id,scan,(key,i,j)=>{
    const x=i*16,y=j*16,n=(i*71+j*37)%11;
    if (key==='rock') {
      r.rect(x,y,16,15,0x102943).rect(x,y,16,11,0x185067)
        .rect(x,y,16,2,0x398497).rect(x,y,1,13,0x266783)
        .rect(x+2,y+4,12,6,0x153c54).rect(x+3+n%5,y+6,3,2,0x0d3048);
      if (n<3) r.rect(x+10,y+12,2,4+n,0x108880);
    } else if (key==='water') {
      r.rect(x,y,16,16,(i+j)%2?0x081c31:0x091f35)
        .rect(x+n,y+3,3,1,0x14506d).rect(x+3,y+5+n,2,1,0x143c57);
    } else if (key==='glow') {
      r.rect(x+6,y+6,4,4,0x5ff8cf).light(x+8,y+8,10,.28);
    } else if (key==='gate') {
      r.rect(x+1,y+1,14,15,0x20937f).rect(x+3,y+3,10,13,0x001629);
      for (let k=0;k<4;k++) r.rect(x+4+k*2,y+9-Math.min(k,3-k)*3,2,4,0x89ff9f);
      r.light(x+8,y+8,23,.7);
    } else if (key==='beacon') {
      for (let k=-5;k<=5;k++) {
        const w=6-Math.abs(k);
        r.rect(x+8-w,y+8+k,w*2,1,k<0?0xffe688:0xff984a);
      }
      r.rect(x+7,y,2,16,0xffedab).rect(x+1,y+7,14,2,0xfff2ce).light(x+8,y+8,25,.8);
    } else {
      const suit=suits[key];
      r.rect(x+3,y+2,10,11,suit).rect(x+2,y+4,12,6,0x0b1642)
        .rect(x+4,y+5,8,3,0x52adc8).rect(x+5,y+5,4,1,0xefffff)
        .rect(x+1,y+10,3,3,suit).rect(x+12,y+10,3,3,suit)
        .rect(x+3,y+14,4,2,suit).rect(x+9,y+14,4,2,suit);
      if (key==='diver') r.rect(x+7,y,2,2,0xffffff).light(x+7,y+5,29,.55);
    }
  });
  return r.finish();
}

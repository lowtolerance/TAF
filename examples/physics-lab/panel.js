import {inspectorRows} from './inspector.js';

// Only the exclusive bitmap needs raster lettering. The three terminal tiers
// keep the instrument strip and controls as ordinary, readable text.
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-./[]#+';
const masks=[
  '699f99','e9e99e','788887','e9999e','f8e88f','f8e888','789997','99f999','e4444e',
  '311196','9acaa9','88888f','9ff999','9ddbb9','699996','e99e88','6999b7','e99ea9',
  '78611e','f22222','999996','999966','999ff9','996699','996222','f1248f',
  '69bd96','4c444e','69168f','e1611e','99f111','f8e11e','68e996','f12244','696996',
  '699716','000f00','000044','112488','e8888e','711117','5f5f50','004e40',
];
const letters=new Map([...alphabet].map((ch,i)=>[ch,[...masks[i]].map(v=>parseInt(v,16))]));
const pack=(r,g,b)=>(r>>3)<<11|(g>>2)<<5|(b>>3);
const blue=pack(13,22,45), cyan=pack(78,243,225), gold=pack(255,190,65), white=pack(225,240,255);
export function createPanel(width,height) {
  const pixels=new Uint16Array(width*(height+48));
  const frame={width,height:height+48,pixels};
  function text(x,y,label,ink) {
    for(const ch of label.toUpperCase()){
      if(x+8>width) break;
      const rows=letters.get(ch);
      if(rows) for(let row=0;row<6;row++) for(let col=0;col<4;col++) {
        if(!(rows[row] & (8>>col))) continue;
        const i=(y+2*row)*width+x+2*col;
        pixels[i]=pixels[i+1]=pixels[i+width]=pixels[i+width+1]=ink;
      }
      x+=10;
    }
  }
  return function panel({rgba},room,player) {
    const {bay}=room;
    pixels.fill(blue,0,width*24);
    pixels.fill(blue,width*(height+24));
    for(let i=0,k=0;i<width*height;i++,k+=4) pixels[i+width*24]=pack(rgba[k],rgba[k+1],rgba[k+2]);
    const replay=room.replayLabel;
    const title=player.inspect?'INSPECT':bay.silkworks?'SILKWORKS':bay.skyline?'SKYLINE':bay.undertow?'UNDERTOW':bay.yard?'FOUNDRY':bay.ride?'RALLY':bay.course?'BREACH':'PHYSICS LAB';
    text(8,6,replay||title,cyan);
    text(replay?148:140,6,bay.dimensions+'D  '+(room.paused?'HOLD':room.replayLabel?'PLAY':'LIVE'),gold);
    text(width-68,6,'PIXELS',cyan);
    const hint='ARROWS SCRUB  P PLAY/PAUSE  N NEXT  V LIVE';
    if(player.inspect) {
      const {events,title,values,controls}=inspectorRows(bay,player,47);
      text(240,6,events.slice(0,16),white);
      pixels.fill(pack(9,14,30),width*24,width*44);
      text(8,28,title.slice(0,12),gold);
      text(138,28,values,cyan);
      text(8,height+30,player.notice||controls,gold);
      return frame;
    }
    if(bay.silkworks) {
      const {kind,groups,guide}=bay.fabric;
      text(236,6,kind+' X'+guide+' PCS '+groups,white);
      const action=kind==='flag'?'GUST':'TOSS';
      text(8,height+30,player.notice||(replay?hint:'SPACE '+action+'  L/R GUIDE  C CUT  1-3 PICK  H HELP'),gold);
      return frame;
    }
    if(bay.skyline) {
      const p=bay.pilots.get(player);
      const info=p?(p.done?'FINISH':Math.floor(p.body.position[0])+'M')+' R'+p.score:'WATCH';
      text(236,6,info+' Z'+bay.regions.stats.active,white);
      text(8,height+30,player.notice||(replay?hint:'SPACE CLIMB  L/R SPEED  G DISTRICT  H HELP'),gold);
      return frame;
    }
    if(bay.undertow) {
      const m=bay.tide;
      const clock=Math.ceil(m.remaining/60);
      text(230,6,'DOCK '+bay.hits+' '+clock+'S '+(m.pending?'PRED':m.gust?'GUST':m.flow>0?'EAST':'WEST'),white);
      const keys=clock?'SPACE FIRE  B BUOY  C CRATE  G FLOW  H HELP':'ROUND OVER   R RESTART   V REPLAY';
      text(8,height+30,player.notice||(replay?hint:keys),gold);
      return frame;
    }
    if(bay.yard) {
      const m=bay.machine;
      text(230,6,'G'+bay.hits+' '+m.material+' '+m.range.toFixed(1)+'M',white);
      const action=m.held?'DROP':'LOAD';
      text(8,height+30,player.notice||(replay?hint:'L/R CRANE  SPACE '+action+'  B/C LOAD  G SPIN  H HELP'),gold);
      return frame;
    }
    if(bay.ride) {
      const car=bay.cars.get(player);
      const speed=car?Math.round(car.speed*3.6)+' KM/H '+Math.round(car.compression*1000)+' MM':'WAITING';
      text(240,6,car?.done?'FINISH':speed,white);
      text(8,height+30,player.notice||(replay?hint:'ARROWS DRIVE  S BRAKE  I INSPECT  V REPLAY'),gold);
      return frame;
    }
    const actor=bay.runners?.get(player);
    const label=actor?.done?'GATE CLEAR':actor?'AIM '+actor.aim+'  DUG '+bay.dug:'WAITING';
    text(248,6,bay.course?label:'G '+bay.gravity+'  HITS '+bay.hits,white);
    const keys=bay.course?'ARROWS MOVE/AIM   SPACE JUMP   F FIRE   H HELP':'Z SILKWORKS  X SKYLINE  U UNDERTOW  H HELP';
    text(8,height+30,player.notice||(replay?hint:keys),gold);
    return frame;
  };
}

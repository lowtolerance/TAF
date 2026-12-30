import {effectPacket,effectPlayer,effectCells} from './effects.js';

const element=id=>document.getElementById(id);
const modal=element('fxDialog');
const ctx=element('fxCanvas').getContext('2d');
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const size=()=>({cols:80,rows:25});

function paint(cells) {
  ctx.fillStyle='#11162a';
  ctx.fillRect(0,0,800,500);
  ctx.font='18px monospace';
  ctx.textAlign='center';
  for(let y=0;y<25;y+=2) for(let x=0;x<80;x+=4) {
    ctx.fillStyle='#374160';
    ctx.fillText('·',x*10+5,y*20+16);
  }
  ctx.fillStyle='#fff';
  ctx.fillText('@',405,256);
  for(const {x,y,ch} of cells) {
    ctx.fillStyle=ch==='*'?'#ffe492':ch==='+'?'#69ebcb':'#a69aff';
    ctx.fillText(ch,x*10+5,y*20+16);
  }
}
const player=effectPlayer({size,paint,reduced});
function play() {
  const packet=effectPacket({kind:element('fxKind').value,x:40,y:12,radius:6,ms:1000},80,25);
  const wire=JSON.stringify(packet);
  element('fxWire').textContent=wire;
  const active=player.receive(wire);
  if (!active) paint(effectCells(packet,420));
  element('fxInfo').textContent=active ? '1 event · '+wire.length+' bytes · local playback' : 'Reduced motion · still preview';
}
element('fxOpen').onclick=()=>{ modal.showModal(); play(); };
element('fxPlay').onclick=element('fxKind').onchange=play;
element('fxClose').onclick=()=>modal.close();
modal.onclose=player.clear;

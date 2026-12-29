import test from 'node:test';
import assert from 'node:assert/strict';
import {Screen} from '../src/term/screen.js';
import {paintPalette} from '../src/term/palette-fit.js';
import {indexedRGB} from '../src/term/palette.js';
import {PALETTE16} from '../src/term/caps.js';
const chars=[...' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█'];
function fit(values,classic=false) {
  const s=new Screen(1,1),channels=[16,8,0].map(n=>values.map(v=>v>>n&255));
  const draw=()=>paintPalette(s,{x:0,y:0,w:1,h:1},...channels,chars,4,classic,M,F,B);
  const M=[-1],F=[0],B=[0];
  assert.equal(draw(),1);assert.equal(draw(),0);
  return s.get(0,0);
}
test('indexed split preserves each two-color quadrant and flat areas',()=>{
  for(let m=0;m<16;m++){
    const a=Array.from({length:4},(_,i)=>m>>i&1?0xff5f87:0x005faf);
    const {ch,fg,bg}=fit(a);
    assert.ok(fg>=16&&fg<=255&&bg>=16&&bg<=255);
    for(let i=0;i<4;i++)assert.equal(indexedRGB(chars.indexOf(ch)>>i&1?fg:bg,PALETTE16)&0xffffff,a[i]);
  }
});
test('VGA keeps legal foregrounds and backgrounds and both edge directions',()=>{
  for(let m=0;m<16;m++){
    const {ch,fg,bg}=fit(Array.from({length:4},(_,i)=>m>>i&1?0xffffff:0),true);
    assert.ok(fg>=0&&fg<16&&bg>=0&&bg<8);
    if([3,5,10,12].includes(m))assert.equal(chars.indexOf(ch),m);
  }
});

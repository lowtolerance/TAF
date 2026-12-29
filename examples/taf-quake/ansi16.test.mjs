import test from 'node:test';
import assert from 'node:assert/strict';
import {ansiScene,pair} from './ansi16.js';

function grid(cols=80,rows=25){
  return {cols,rows,cells:[],clear(){this.cells=[];},hideCursor(){},
    set(x,y,ch,fg,bg){
      assert.ok(x>=0 && x<cols && y>=0 && y<rows);
      assert.ok(fg>=0 && fg<16 && bg>=0 && bg<8);
      this.cells.push([x,y,ch,fg,bg]);
    },
    put(x,y,value){this.hud=[x,y,value];}};
}
test('all classic pairs use legal backgrounds and retain a bright half',()=>{
  const s=grid();
  for(let a=0;a<16;a++)for(let b=0;b<16;b++){
    pair(s,0,0,a,b,true);
    const [,,ch,fg,bg]=s.cells.pop();
    const hi=ch==='▄'?bg:fg,lo=ch==='▀'?bg:fg;
    assert.equal(hi,a);
    if(a<8 || a===b || b<8)assert.equal(lo,b);
  }
});
test('colors remain stable on repeated frames and after a small resize',()=>{
  const s=grid(),paint=ansiScene();
  const frame={width:80,height:48,pixels:Uint16Array.from({length:3840},(_,i)=>
    [0,0xf800,0x07e0,0x041f,0xf81f,0x4208,0xfe00,0xffff][i%8])};
  paint(s,frame,'HP 100',true);
  const first=s.cells;
  assert.ok(new Set(first.flatMap(c=>c.slice(3))).size>=7);
  paint(s,frame,'HP 100',true);
  assert.deepEqual(s.cells,first);
  assert.deepEqual(s.hud,[0,24,'HP 100']);
  paint(s,frame,'HP 100',true,8,16,true);
  assert.deepEqual(s.cells[40],first[40]);
  assert.deepEqual(s.cells[0].slice(2),s.cells[1].slice(2));
  const small=grid(20,7);
  paint(small,frame,'HP 100',true);
  assert.equal(small.hud[1],6);
  assert.ok(small.cells.every(c=>c[1]<6));
});
test('odd source height and black frames do not leak stale colors',()=>{
  const s=grid(),paint=ansiScene(),pixels=new Uint16Array(9);
  const f={width:3,height:3,pixels};
  paint(s,{...f,pixels:pixels.slice().fill(65535)},'',true);
  paint(s,f,'',true);
  assert.equal(s.cells.length,6);
  assert.ok(s.cells.every(c=>c[3]===0 && c[4]===0));
});

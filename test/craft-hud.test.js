import test from 'node:test';
import assert from 'node:assert/strict';
import { createSurface } from '@lowtolerance/taf';
import { paintHUD, paintPeers } from '../examples/craft/hud.js';

const state={
  player:{x:-2,y:12,z:193,yaw:Math.PI/4},hit:{id:8,distance:3.4},
  selected:8,inventory:{2:1,3:1,4:0,5:998,6:2,7:0,8:999},
  biome:'Sunspire',online:3,
};
const line=(frame,row)=>frame.ch.slice(row*frame.cols,(row+1)*frame.cols).join('');

for (const tier of ['ansi16','indexed256','truecolor']) {
  test(tier+' shows stock, peers and crafting at 32x10 and up',()=>{
    for (const [cols,rows] of [[32,10],[40,14],[80,25]]) {
      const frame=createSurface(cols,rows);
      paintPeers(frame,tier,[{x:cols-1,y:4,name:'Mo_ss\x1b'}]);
      paintHUD(frame,tier,state);
      assert.match(line(frame,0),/SUNSPIRE +NE .*3 ON/);
      assert.match(line(frame,3),/MO_SS/);
      assert.match(line(frame,4),/@$/);
      assert.match(line(frame,rows-1),/7 CRYSTAL X999 .*I .*H HELP/);
      paintHUD(frame,tier,{...state,help:true});
      assert.match(frame.ch.join(''),/INVENTORY \/ CRAFT/);
      paintHUD(frame,tier,{...state,bag:true});
      const text=frame.ch.join('');
      assert.match(text,/INVENTORY +I CLOSE/);
      assert.match(text,/7 CRYSTAL +999/);
      assert.match(text,/CRAFT 1-4/);
      assert.match(text,/1 +4 SAND +1 STONE *\+ *1 CRYSTAL/);
      assert.match(text,/3! +2 STONE/);
      assert.match(text,/4! +2 WOOD/);
      for (let i=0;i<frame.ch.length;i++) {
        if (!frame.coverage[i]) continue;
        const fg=frame.fg[i], bg=frame.bg[i];
        if (tier==='ansi16') assert.ok(fg>=0 && fg<=15 && bg>=0 && bg<=7);
        if (tier==='indexed256') assert.ok(fg>=16 && fg<256 && bg>=16 && bg<256);
        if (tier==='truecolor') assert.ok((fg&bg&0x1000000)!==0);
      }
    }
  });
}

test('graphics peers, inventory and feedback stay inside the bitmap stride',()=>{
  const width=320,height=180,pitch=325;
  const pixels=new Uint16Array(pitch*height);
  const frame={width,height,pitch,pixels};
  paintPeers(frame,'graphics',[{x:0,y:85,name:'Fern'},{x:319,y:95,name:'Ash'}]);
  assert.ok(pixels[85*pitch] && pixels[95*pitch+319]);
  paintHUD(frame,'graphics',state);
  assert.ok(pixels[90*pitch+162]);
  paintHUD(frame,'graphics',{...state,bag:true});
  const before=pixels.slice();
  paintHUD(frame,'graphics',{...state,bag:true,message:'Crafted sand'});
  assert.notDeepEqual(before,pixels);
  for (let y=0;y<height;y++)
    assert.ok(pixels.subarray(y*pitch+width,(y+1)*pitch).every(pixel=>pixel===0));
});

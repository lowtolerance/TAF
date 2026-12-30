import test from 'node:test';
import assert from 'node:assert/strict';
import { createSurface } from '@lowtolerance/taf';
import { paintHUD, paintPeers, paintCreatures } from '../examples/craft/hud.js';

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

const survival={health:2,food:10,rations:5};
const night={...state,survival,sky:{phase:'Night',light:0},focus:{kind:'Briar',hp:3}};
const animals=[
  {x:4,y:4,depth:2,kind:'Mote',hp:1},
  {x:11,y:4,depth:2,kind:'Briar',hp:3},
];

for (const tier of ['ansi16','indexed256','truecolor']) {
  test(tier+' differentiates species, preserves survival cues and fits the fifth recipe',()=>{
    for (const [cols,rows] of [[32,10],[33,11],[40,14],[80,25]]) {
      const frame=createSurface(cols,rows);
      paintCreatures(frame,tier,animals);
      paintHUD(frame,tier,night);
      assert.match(line(frame,4),/<\*> .*\\W\//);
      assert.match(line(frame,1),/NIGHT +HP +2.* FOOD 10.* R EAT +5/);
      assert.match(frame.ch.join(''),/BRIAR 3 HP/);
      assert.match(frame.ch.join(''),/X STRIKE/);
      assert.match(line(frame,rows-1),/H HELP/);
      if (tier==='ansi16') {
        assert.equal(frame.bg[cols+8],1);
        assert.ok(frame.bg.every((n,i)=>!frame.coverage[i] || (n>=0 && n<=7)));
        assert.ok(frame.fg.every((n,i)=>!frame.coverage[i] || (n>=0 && n<=15)));
      }
      paintHUD(frame,tier,{...night,help:true});
      assert.match(frame.ch.join(''),/STRIKE \/ EAT RATION/);
      paintHUD(frame,tier,{...night,bag:true});
      assert.match(frame.ch.join(''),/CRAFT 1-5/);
      assert.match(frame.ch.join(''),/RATIONS 5/);
      assert.match(frame.ch.join(''),/5 +1 RATION +2 LEAF/);
      paintHUD(frame,tier,{...night,bag:true,survival:{...survival,rations:99},message:'Stack full'});
      assert.match(frame.ch.join(''),/5! +1 RATION +2 LEAF/);
      assert.match(frame.ch.join(''),/STACK FULL/);
      paintHUD(frame,tier,{...night,bag:true,survival:{...survival,health:0}});
      assert.match(frame.ch.join(''),/ENTER RESPAWN +Q QUIT/);
    }
  });
}

test('pixel wildlife scales by depth and clips to the viewport including on padded rows',()=>{
  const width=320,height=180,pitch=325;
  const pixels=new Uint16Array(pitch*height);
  const frame={width,height,pitch,pixels};
  function draw(kind,depth) {
    pixels.fill(0);
    paintCreatures(frame,'graphics',[{kind,depth,x:160,y:90}]);
    return pixels.filter(Boolean);
  }
  const mote=draw('Mote',4), briar=draw('Briar',4);
  assert.ok(mote.length>draw('Mote',20).length);
  assert.ok(briar.length>draw('Briar',20).length);
  assert.notDeepEqual(mote,briar);
  pixels.fill(0);
  paintCreatures(frame,'graphics',[
    {kind:'Briar',depth:1,x:319,y:0},{kind:'Mote',depth:1,x:0,y:179},
  ]);
  assert.ok(pixels[319] && pixels[179*pitch]);
  paintHUD(frame,'graphics',night);
  const first=pixels.slice();
  paintHUD(frame,'graphics',{...night,sky:{phase:'Day'}});
  assert.notDeepEqual(first.subarray(10*pitch,20*pitch),pixels.subarray(10*pitch,20*pitch));
  paintHUD(frame,'graphics',{...night,bag:true});
  const before=pixels.slice();
  paintHUD(frame,'graphics',{...night,bag:true,survival:{...survival,health:0}});
  assert.notDeepEqual(before,pixels);
  for (let y=0;y<height;y++)
    assert.ok(pixels.subarray(y*pitch+width,(y+1)*pitch).every(n=>n===0));
});

test('a centered creature keeps its silhouette and red attack cue on ANSI 16',()=>{
  for(const kind of ['Briar','Mote']) {
    const frame=createSurface(40,14);
    const focus={x:20,y:7,depth:3,kind,hp:1};
    paintCreatures(frame,'ansi16',[focus]);
    paintHUD(frame,'ansi16',{...night,focus});
    assert.equal(frame.ch[7*40+20],kind==='Briar' ? 'W' : '*');
    assert.equal(frame.fg[7*40+19],kind==='Briar' ? 9 : 14);
  }
});

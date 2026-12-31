import test from 'node:test';
import assert from 'node:assert/strict';
import {assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import {decodeCP437} from '../src/term/cp437.js';
import {Canvas,Painter} from '../src/term/painter.js';
import {paint} from '../src/term/mci.js';

// Check the native cell frame, not just its downgraded appearance. Complete
// tasks and changes in game state belong in the individual application tests.
const samples = [
  'animation','ashwing','bitmap','catalog','charts','dispatch','echo-vault','game','game-studio',
  'harbor','harbor-office','horizon','lantern-run','light-table','night-watch','office','physics-lab',
  'reader','roofline','scene3d','social','spectator','star-ferry','stepdeck','studio','surface','tidepost','workbench',
];
const modes={plain:'ansi',ansi16:'ansi',indexed256:'modern',truecolor:'modern',graphics:'web',mixed:'web'};
for (const name of samples) test('R2 palette and presentation matrix / '+name,async t=>{
  const app=(await import('../examples/'+name+'/app.js')).default;
  let images=0;
  for (const [cols,rows] of [[80,25],[40,14],[20,8]]) {
    for (const [tier,profile] of Object.entries(modes)) {
      const plain=tier==='plain', indexed=tier==='indexed256'||tier==='mixed';
      const label=[name,cols,rows,tier].join(' ');
      let wire;
      const capture=await runCapture(app,{cols,rows,profile,plain,seed:42,reducedMotion:true},(point,i)=>{
        const {frame,wireBase64}=point;
        const bytes=Buffer.from(wireBase64,'base64');
        const {ch,fg,bg}=frame;
        assert.equal(ch.length,cols*rows,label);
        if (plain) {
          assert.ok(!bytes.includes(27),label+' control sequence in reader');
          assert.ok(decodeCP437(bytes).trim(),label+' blank reader');
          return;
        }
        if (tier==='ansi16') {
          assert.ok(fg.every(v=>v>=-1 && v<=15),label+' foreground');
          assert.ok(bg.every(v=>v>=-1 && v<=7),label+' background');
          const text=decodeCP437(bytes);
          assert.doesNotMatch(text,/\x1b\[(?:\d+;)*(?:[34]8;[25];|10[0-7]m)/,label);
          const reader=new Painter(new Canvas(cols,rows),{height:rows,classic:true,ice:false});
          paint(reader,text,{mode:'none',ansi:true});
          assert.ok(reader.target.ch.some(c=>c.trim()),label+' blank wire');
        }
        if (indexed) assert.ok(fg.every(v=>v>=-1 && v<=255) && bg.every(v=>v>=-1 && v<=255),label+' RGB ink');
        if (profile!=='web' || i) assert.ok(!frame.images?.length,label+' ungranted pixels');
        if (profile==='web' && !i && frame.images?.length) {
          images++;
          delete wire.pixels;
          return {resize:[cols,rows]};
        }
      },{open(w){
        wire=w;
        if (indexed) w.caps.color=256;
        if (profile==='web') w.pixels={width:8,height:16};
      }});
      assertCleanCapture(capture);
    }
  }
  t.diagnostic(name+' • 18 profiles and sizes, '+images+' pixel withdrawals');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {assertCleanCapture} from '@lowtolerance/taf/testing';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {runCapture} from '../src/testing/capture.js';
import harbor from '../examples/harbor/app.js';

for (const [tier,profile,depth] of [
  ['ANSI 16','ansi',16],['indexed','modern',256],['RGB','modern','truecolor'],
  ['web','web','truecolor'],['web with indexed labels','web',256],
]) test('Night Harbor keeps its palette, paused ship and controls on '+tier,async()=>{
  const web=profile==='web', pixels={width:8,height:16};
  const steps=[{key:'right'},{resize:[80,25]},{resize:[80,25]},{resize:[20,8]},
    {key:'d'},{resize:[40,14]},{key:'q'}];
  let wire,ship;
  const capture=await runCapture(harbor,{profile,cols:80,rows:25},({frame,wireBase64,exited},i)=>{
    const text=frame.ch.join(''), bytes=Buffer.from(wireBase64,'base64');
    if (exited) return;
    if (depth===16) {
      assert.ok(frame.fg.every(c=>c>=-1 && c<16));
      assert.ok(frame.bg.every(c=>c>=-1 && c<8));
      assert.doesNotMatch(bytes.toString('latin1'),/\x1b\[(?:\d+;)*(38|48);[25];/);
      if (!i) {
        const wireText=decodeCP437(bytes);
        assert.match(wireText,/[░▒▓]/);
        assert.match(wireText,/▄/);
        assert.ok(new Set([...frame.fg,...frame.bg]).size>=11);
      }
    } else if (depth===256) {
      assert.ok(frame.fg.every(c=>c>=-1 && c<=255));
      assert.ok(frame.bg.every(c=>c>=-1 && c<=255));
      assert.ok(frame.fg.some(c=>c>15));
    } else assert.ok(frame.fg.some(c=>c>=0x1000000));
    if (web && [0,1,3,6].includes(i)) {
      const [water]=frame.images;
      assert.equal(water.width,(frame.cols-2)*4);
      assert.ok(new Set(water.pixels).size>40);
      assert.ok(water.y+water.h<=frame.rows-5);
    } else assert.equal(frame.images,undefined);
    if (i===1) {
      ship=text.indexOf('▄█▀█▄');
      assert.ok(ship>0);
      if (web) delete wire.pixels;
    }
    if (i===2 || i===3) {
      assert.match(text,/P Play.+Paused/);
      assert.equal(text.indexOf('▄█▀█▄'),ship);
      if (web && i===2) wire.pixels=pixels;
    }
    if (i===4) assert.match(text,/Resize to 40x14 +D Dawn +Q Quit/);
    if (i===5) assert.match(text,/Resize to 40x14 +D Night +Q Quit/);
    if (i===6) assert.match(text,/NIGHT HARBOR.+Dawn.+D Night.+Q Quit/);
    return steps[i];
  },{open(host) {
    wire=host;
    wire.caps.color=depth;
    if (web) wire.pixels=pixels;
  }});
  assertCleanCapture(capture);
  assert.equal(capture.exited,true);
});

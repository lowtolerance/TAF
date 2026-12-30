import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBlockArt} from '@lowtolerance/taf/game/blocks';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {board} from '../scripts/game-board.mjs';
import star,{nextMove,voyage} from '../examples/star-ferry/app.js';
import watch from '../examples/night-watch/app.js';
import roof from '../examples/roofline/app.js';
import echo from '../examples/echo-vault/app.js';
import tide from '../examples/tidepost/app.js';

const swatches={r:[1,160,0xe83f42],s:[15,231,0xffffff],y:[11,220,0xffda65,1]};
test('bright ink works above or below the horizon and shadows are explicit on DOS',()=>{
  const art=createBlockArt(4,1,swatches);
  art.rect(-1,0,8,2,'r');
  art.stamp(0,0,['s ss',' sys']);
  const frame=art.finish();
  assert.deepEqual(frame.ch,['▀','▄','▀','█']);
  assert.deepEqual([...frame.fg],[15,15,15,15]);
  assert.deepEqual([...frame.bg],[1,1,1,0]);
  assert.throws(()=>art.dot(1,1,'z'),RangeError);
  assert.throws(()=>createBlockArt(1,1,{a:[16,0,0]}),RangeError);
  assert.throws(()=>createBlockArt(1,1,swatches,'graphics'),RangeError);
  for (const [tier,bg] of [['indexed256',220],['truecolor',0x1ffda65]]) {
    const a=createBlockArt(1,1,swatches,tier);
    a.stamp(0,0,['s','y']);
    assert.equal(a.finish().bg[0],bg);
  }
});

test('offline preview retains both halves, textured ink and escaped symbols',()=>{
  const art=createBlockArt(3,1,swatches);
  art.stamp(0,0,['s','r']);
  const frame=art.finish();
  frame.set(1,0,'▒',3,0);
  frame.set(2,0,'<',6,0);
  const svg=board(frame,17);
  assert.match(svg,/<svg .*viewBox="0 0 24 16"/);
  assert.match(svg,/#dc535c.*M0 0h8v16/);
  assert.match(svg,/#ffffff.*M0 0h8v8/);
  assert.match(svg,/url\(#d17-3-1\)/);
  assert.match(svg,/&#60;/);
});

test('the ferry pilot can take over a manual detour and deliver all four stars',()=>{
  const trip=voyage();
  trip.move('down');
  for (let i=0;i<80 && !trip.arrived();i++) trip.move(nextMove(trip));
  assert.equal(trip.arrived(),true);
  assert.equal(trip.game.world.get(trip.boat,'cargo'),4);
  assert.equal(nextMove(trip),null);
});

const cp=makeCaps('ansi');
for (const [title,app] of [['Star Ferry',star],['Night Watch',watch],['Roofline',roof],['Echo Vault',echo],['Tidepost',tide]]) {
  test(title+' sends classic block graphics and expands on larger terminals',async()=>{
    let small=0;
    for (const [cols,rows] of [[40,14],[40,24],[80,25]]) {
      const capture=await captureApp(app,{profile:'ansi',cols,rows});
      assertCleanCapture(capture);
      assertAccessible(capture);
      const {ch,fg,bg}=capture.frame;
      const bytes=Buffer.from(capture.wireBase64,'base64');
      assert.match(cp.decode(bytes),/[▀▄█▌▐]/u);
      assert.doesNotMatch(bytes.toString('latin1'),/\x1b\[(?:\d+;)*(38|48);[25];/);
      assert.ok(bg.every(c=>c>=-1 && c<8));
      assert.ok(fg.every(c=>c>=-1 && c<16));
      assert.ok(new Set(bg.filter(c=>c>0)).size>=3,'colored backgrounds');
      const blocks=ch.filter(c=>/^[▀▄█▌▐░▒▓]$/u.test(c)).length;
      if (rows===14) small=blocks;
      else assert.ok(blocks>small,'use extra rows for art');
      assert.match(capture.text,/ANSI 16/);
    }
  });
}

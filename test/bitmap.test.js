import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { bitmapSurface } from '../src/term/bitmap.js';
const caps = { kittyGraphics:true, sixel:true, cellWidth:8, cellHeight:16 };
const frame = { pixels:Uint16Array.of(63488,0,31), pitch:2, width:1, height:2 };
for (const config of [[], [{},'auto'], [caps], [{...caps,color:16},'auto'], [{sixel:true},'auto']]) {
  assert.equal(bitmapSurface(...config).draw(frame,80,25),'');
}
const k = bitmapSurface(caps,'auto');
assert.equal(k.draw(frame,1,1),'');
const data = k.draw(frame,80,25).split('m=0;')[1].split('\x1b')[0];
assert.deepEqual([...inflateSync(Buffer.from(data,'base64'))],[255,0,0,0,0,255]);
assert.match(k.clear(),/d=I/);
assert.equal(k.clear(),'');
const s = bitmapSurface(caps,'sixel');
assert.ok(s.draw(frame,80,25).includes('$#48;2;100;0;0@$#3;2;0;0;100A'));
assert.equal(s.clear(),'\x1b[2J');

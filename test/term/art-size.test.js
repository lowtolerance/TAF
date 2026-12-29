import test from 'node:test';
import assert from 'node:assert/strict';
import {renderArt,makeSauce} from '../../src/term/ansi.js';

test('SAUCE width belongs to the document and survives narrow and wide grids',()=>{
  for(const width of [32,40,80,132,240,300]){
    const data=Buffer.from('x'.repeat(width)+'y');
    const {canvas}=renderArt(Buffer.concat([data,makeSauce({width,height:2,fileSize:data.length})]));
    assert.equal(canvas.cols,width);
    assert.equal(canvas.ch[width],'y');
  }
  assert.equal(renderArt(Buffer.concat([Buffer.from('z'),makeSauce({width:301})])).width,80);
});

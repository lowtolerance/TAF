import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h, createView, draw} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';

test('printable text matches individual writes across clipped and overlapping wide cells', () => {
  for (const align of ['start','center','end']) for (const x of [-3,0,1,2]) {
    const render = custom => {
      const screen = new Screen(14,2);
      for (let y=0; y<2; y++) screen.put(0,y,'界'.repeat(7),{fg:4,bg:3,at:2});
      const writes = [];
      if (custom) screen.set = (...args) => {
        writes.push(args);
        Screen.prototype.set.call(screen,...args);
      };
      draw(screen,h('column',null,
        h('text',{x,w:10,align,fg:7,bg:5,at:1},'a b~CDEF'),
        h('text',{x,w:10,align,fg:8},'0123456789ABCD')),
        {x:1,w:12});
      if (custom) {
        assert.ok(writes.some(([,y,ch])=>y===0 && ch==='C'));
        assert.ok(writes.every(([col])=>col>=1 && col<13));
      }
      return screen.snapshot();
    };
    assert.deepEqual(render(false),render(true));
  }
});

test('equal string and cell counts do not imply one printable character per cell', () => {
  const screen = new Screen(8,2);
  draw(screen,h('text',{align:'end'},'界\u0301😀\r\n\x1b\x7f\x85\ud800'));
  assert.deepEqual(screen.ch.slice(4,8),['界','','😀','']);
  assert.deepEqual(screen.ch.slice(12,16),['?','?','?','?']);
});

test('printable spans cover the caret only inside the clipped write', () => {
  const view = createView(), screen = new Screen(16,1);
  const render = x => view.draw(screen,[
    h('input',{id:'field',w:16,value:'abc'}),
    h('text',{x,w:8},'abcdefgh'),
  ]);
  render(4);
  assert.deepEqual(screen.cursor,{x:3,y:0,visible:true});
  render(3);
  assert.equal(screen.cursor.visible,false);
  render(4);
  assert.equal(screen.cursor.visible,true);
});

test('nested flow still validates offsets and translated edges before clipping', () => {
  const screen = new Screen(8,2);
  for (const props of [{x:null},{x:0.5},{y:NaN},{x:Number.MAX_SAFE_INTEGER},{y:Number.MAX_SAFE_INTEGER}])
    assert.throws(()=>draw(screen,h('column',null,h('text',props,'test'))),RangeError);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView } from '@lowtolerance/taf';
import { renderPlain } from '@lowtolerance/taf/ui/semantics';
import { Screen, REVERSE } from '@lowtolerance/taf/term/screen';
import { SplitPane } from '../../packages/kit/split.js';

for (const axis of ['columns','rows']) {
  test('controlled '+axis+' split handles minimums, drag, keyboard, clipping and resize',async () => {
    const view = createView({pointer:true,motion:{mode:'off'}}), screen = new Screen(28,24);
    const changes = [], across = axis === 'columns';
    let size = 8;
    function draw(extent = 20) {
      const dims = across ? {w:extent,h:6} : {w:6,h:extent};
      screen.clear();
      view.draw(screen,h(SplitPane,{id:'handle',axis,x:3,y:2,...dims,focused:view.focused,
        size,minFirst:4,minSecond:5,onResize:n => { changes.push(n); size = n; },
        children:[h('text',{},'A'),({w,h:height}) => h('text',{},''+(across ? w : height))],
      }));
    }
    function send(action,pos) {
      return view.dispatchPointer({action,kind:'pointer',col:3+(across ? pos : 2),
        row:2+(across ? 2 : pos),button:0,deltaRows:0,ctrl:false,alt:false,shift:false,revision:view.revision});
    }
    draw();
    assert.equal(view.focused,'handle');
    assert.match(renderPlain(view.describe()),/> surface Divider, 8/);
    assert.match(screen.ch.join(''),/11/);
    await send('press',8);
    await send('move',15);
    draw();
    assert.equal(screen.get(across ? 11 : 5,across ? 4 : 10).at,REVERSE);
    assert.deepEqual(changes,[]);
    await send('release',18);
    draw();
    assert.deepEqual(changes,[14]);
    for (const [name,shift] of [[across ? 'left' : 'up',true],['home'],['home'],['end']]) {
      await view.dispatch({name,shift});
      draw();
    }
    assert.deepEqual(changes,[14,9,4,14]);
    await send('press',14);
    await send('move',9);
    draw(12);
    await send('release',9);
    assert.equal(size,14);
    assert.match(renderPlain(view.describe()),/Divider, 6/);
    draw(3);
    assert.match(renderPlain(view.describe()),/Divider, 1/);
    draw();
    assert.match(renderPlain(view.describe()),/Divider, 14/);
  });
}

test('invalid or ambiguous split props fail before allocating a frame',() => {
  const defaults = {id:'split',size:5,w:20,h:5,children:['first','second'],onResize() {}};
  for (const props of [{id:''},{w:2},{w:301},{h:121},{minFirst:0},{size:NaN},{children:['one']},{axis:'x'}])
    assert.throws(()=>SplitPane({...defaults,...props}));
});

test('a sibling input scrolling back on blur does not cancel a fixed divider',async () => {
  const screen = new Screen(50,20), view = createView({pointer:true,initialFocus:'edit'});
  let size = 10;
  const draw = () => view.draw(screen,h(SplitPane,{id:'split',w:50,h:20,size,
    onResize:n => { size = n; },children:[h('input',{id:'edit',value:'ABCDEFGHIJKLMNOPQRSTUVWXYZ'}),'B']}));
  draw();
  for (const action of ['press','move','release']) {
    assert.ok(await view.dispatchPointer({kind:'pointer',action,button:0,deltaRows:0,revision:view.revision,
      col:action === 'press' ? 10 : 15,row:3,ctrl:false,alt:false,shift:false}));
    draw();
  }
  assert.equal(size,15);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createView, createElement as h, Surface } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

function fixture() {
  const screen = new Screen(24,10), view = createView({pointer:true});
  const frame = new Screen(5,3), hits = [];
  const map = (options = {}) => h(Surface, {
    id:'map', frame, x:-1, y:1, focusable:true,
    onPointer:e => { hits.push(e.action); }, onDrag:e => { hits.push(e); }, ...options,
  });
  const draw = (props, overlay) => view.draw(screen,[
    h('box',{x:2,y:1,w:9,h:6},map(props)),
    h('button',{x:12,y:3,w:10,h:1,id:'other',onActivate:() => { hits.push('button'); }},'Other'),
    overlay,
  ]);
  const send = (action,col = 3,row = 3,options) => view.dispatchPointer({
    kind:'pointer',action,col,row,button:0,deltaRows:0,shift:false,alt:false,ctrl:false,
    revision:view.revision,...options,
  });
  draw();
  return {draw,send,view,screen,hits};
}

test('a clipped surface captures moves and release outside, using each newly mounted handler',async () => {
  const {draw,send,view,hits} = fixture();
  assert.equal(view.dragEnabled,true);
  await send('press');
  await send('move');
  assert.equal(view.drag,undefined);
  await send('move',1,2,{ctrl:true});
  assert.deepEqual(view.drag,{
    type:'drag',action:'move',button:0,target:'map',startCol:1,startRow:0,previousCol:1,previousRow:0,
    col:-1,row:-1,screenCol:1,screenRow:2,ctrl:true,shift:false,alt:false,
  });
  draw({onDrag:e => { hits.push(['new',e.action,e.previousCol,e.col]); }});
  await send('release',14);
  assert.deepEqual(hits[1],['new','end',-1,12]);
  assert.equal(view.drag,undefined);
  assert.equal(await send('release',14),false);
  assert.equal(hits.length,2);
});

test('click, drag and wheel are mutually exclusive per gesture, including endpoint-only clients',async () => {
  const {send,hits} = fixture();
  await send('press');
  await send('release');
  await send('press');
  await send('release',4);
  await send('press');
  await send('move',5);
  await send('release');
  await send('wheel',3,3,{button:null,deltaRows:-1});
  await send('press',14);
  await send('move',15);
  await send('release',15);
  assert.deepEqual(hits.map(e => e.action ?? e),['click','end','move','end','wheel','button']);
  assert.equal(hits[1].previousCol,1);
  assert.equal(hits[3].previousCol,3);
});

test('layout changes, loss of ownership and malformed input cancel capture without a late action',async () => {
  for (const interrupt of [
    ({view}) => view.dispatch({name:'escape'}),
    ({view}) => view.focus('other'),
    ({view}) => view.invalidatePointer(),
    ({send}) => send('cancel'),
    ({send}) => send('move',-1),
    ({send}) => send('move',24),
    ({send}) => send('move',4,3,{button:2}),
    ({send}) => send('move',4,3,{revision:0}),
    ({draw}) => draw({id:'replacement'}),
    ({draw}) => draw({onDrag:undefined}),
    ({draw}) => draw({disabled:true}),
    ({draw}) => draw({frame:new Screen(4,3)}),
    ({draw}) => draw({},h('column',{id:'dialog',modal:true},h('button',{},'OK'))),
    ({screen,draw}) => { screen.resize(23,10); draw(); },
  ]) {
    const f = fixture();
    await f.send('press');
    await f.send('move',4);
    assert.ok(f.view.drag);
    await interrupt(f);
    assert.equal(f.view.drag,undefined);
    f.draw();
    assert.equal(await f.send('release',5),false);
    assert.deepEqual(f.hits.map(e => e.action),['move']);
  }
});

test('drag reporting requires a visible, enabled surface with stable identity in the current scope',() => {
  const {view,draw} = fixture();
  assert.throws(()=>draw({id:undefined}),/stable/);
  assert.throws(()=>draw({onDrag:true}),/handler/);
  for (const options of [{disabled:true},{x:80},{onDrag:undefined}]) {
    draw(options);
    assert.equal(view.dragEnabled,false);
  }
  draw({},h('row',{id:'menu',modal:true}));
  assert.equal(view.dragEnabled,false);
  draw();
  assert.equal(view.dragEnabled,true);
});

test('drag dispatch holds the input lock and a rejected handler releases capture',async () => {
  const {view,draw,send,hits} = fixture();
  const stop = Promise.withResolvers();
  draw({onDrag:() => stop.promise});
  await send('press');
  const moving = send('move',4);
  await assert.rejects(view.dispatch({name:'left'}),/in progress/);
  stop.reject(Error('rejected'));
  await assert.rejects(moving,/rejected/);
  assert.equal(view.drag,undefined);
  assert.equal(await send('release'),false);
  assert.deepEqual(hits,[]);
});

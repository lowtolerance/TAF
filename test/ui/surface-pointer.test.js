import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h, createView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

function send(view, action, col, row, overrides = {}) {
  return view.dispatchPointer({kind:'pointer', action, col, row, revision:view.revision,
    shift:false, alt:false, ctrl:false, button:0, deltaRows:0, ...overrides});
}

async function click(view, col, row) {
  await send(view,'press',col,row);
  return send(view,'release',col,row);
}

test('surface coordinates follow the painted frame through a clipped, inset box', async () => {
  const view = createView({pointer:true}), screen = new Screen(20,10), frame = new Screen(6,4);
  const hits = [];
  frame.put(0,1,'ABCDEF');
  frame.put(0,3,'mnopqr');
  const draw = () => view.draw(screen, h('box',{w:10,h:7,padding:1},
    h('surface',{id:'map', x:-2, y:-1, frame:frame.snapshot(), onPointer:e => { hits.push(e); }})),
  {x:3,y:1,w:12,h:8});
  draw();
  // The logical frame starts at (3,2), but the parent's first visible cell is (5,3).
  assert.equal(screen.get(5,3).ch,'C');
  assert.equal(screen.get(8,5).ch,'r');
  for (const [x,y] of [[4,3],[5,2],[9,4],[5,6]]) await click(view,x,y);
  const modifiers = {shift:true,alt:true,ctrl:true}, revision = view.revision;
  await send(view,'press',5,3,modifiers);
  assert.deepEqual(hits,[]);
  draw(); // As in runView, each render creates a new snapshot and callback.
  assert.ok(await send(view,'release',5,3,{...modifiers,revision}));
  assert.deepEqual(hits,[{type:'pointer', target:'map', action:'click', col:2, row:1,
    screenCol:5, screenRow:3, button:0, deltaRows:0, ...modifiers}]);
  await click(view,8,5);
  assert.deepEqual([hits[1].col,hits[1].row],[5,3]);
});

test('surface clicks require a fresh primary press and release on the same cell', async () => {
  const view = createView({pointer:true}), screen = new Screen(16,6), hits = [];
  const frame = new Screen(6,3);
  const draw = () => view.draw(screen,h('surface',{id:'map', x:1, y:1, w:10, h:4,
    frame, onPointer:e => { hits.push([e.col,e.row]); }}));
  draw();
  await send(view,'release',1,1);
  for (const end of [
    () => send(view,'release',2,1),
    () => send(view,'release',1,2),
    () => send(view,'release',1,1,{button:2}),
    () => send(view,'release',1,1,{revision:view.revision-1}),
    () => view.dispatch({name:'left'}),
    () => view.invalidatePointer(),
  ]) {
    await send(view,'press',1,1);
    await end();
    draw();
    await send(view,'release',1,1);
  }
  await send(view,'press',1,1,{button:1});
  await send(view,'release',1,1);
  const old = view.revision;
  await send(view,'press',1,1);
  frame.resize(4,3); // The same mutable frame and slot now paint a smaller grid.
  draw();
  assert.notEqual(view.revision,old);
  await send(view,'release',1,1);
  await send(view,'press',1,1,{revision:old});
  await send(view,'release',1,1);
  await click(view,5,2);
  await click(view,2,4);
  assert.deepEqual(hits,[]);
  await click(view,1,1);
  assert.deepEqual(hits,[[0,0]]);
});

test('a press cannot cross between pointer and keyboard-only surface handlers', async () => {
  const view = createView({pointer:true}), screen = new Screen(10,2), frame = new Screen(3,1);
  const draw = custom => view.draw(screen,h('surface',{id:'map',frame,focusable:true,
    onPointer:custom ? () => assert.fail('unexpected click') : undefined,
    onKey:() => assert.fail('unexpected Enter')}));
  for (const custom of [false,true]) {
    draw(custom);
    await send(view,'press',0,0);
    draw(!custom);
    await send(view,'release',0,0);
  }
});

test('disabled, covered and out-of-scope surfaces never receive a click or wheel', async () => {
  const view = createView({pointer:true}), screen = new Screen(16,5), hits = [];
  const frame = new Screen(4,1);
  const surface = (id,props) => h('surface',{id,frame,w:4,h:1,onPointer:e => { hits.push(e.target); },...props});
  const check = async () => {
    await click(view,1,0);
    await send(view,'wheel',1,0,{button:null,deltaRows:1});
  };
  view.draw(screen,h('row',{disabled:true},surface('nested')));
  await check();
  view.draw(screen,[surface('behind'),surface('cover',{disabled:true})]);
  await check();
  view.draw(screen,[surface('behind'),h('box',{modal:true,id:'dialog',y:1},surface('inside'))]);
  await check();
  await click(view,1,2);
  assert.deepEqual(hits,['inside']);
});

test('an unfocused surface consumes wheel locally or passes it to the scroll chain', async () => {
  const view = createView({pointer:true}), screen = new Screen(16,4), events = [];
  view.draw(screen,h('column',{id:'outer',onScroll:e => { events.push(e); return true; }},
    h('input',{id:'reply',onChange:e => { events.push(e.value); }}),
    h('surface',{id:'map',frame:new Screen(3,2),onKey:() => assert.fail('synthetic key'),
      async onPointer(e) { events.push(e); return e.deltaRows !== 1; }})));
  for (const deltaRows of [-1,1])
    assert.ok(await send(view,'wheel',2,2,{button:null,deltaRows,ctrl:true}));
  const wheel = {type:'pointer',target:'map',action:'wheel',button:null,ctrl:true,alt:false,
    shift:false,col:2,row:1,screenCol:2,screenRow:2};
  assert.deepEqual(events,[{...wheel,deltaRows:-1},{...wheel,deltaRows:1},
    {target:'map',currentTarget:'outer',deltaRows:1}]);
  await click(view,0,1);
  assert.equal(events.at(-1).action,'click');
  assert.equal(view.focused,'reply');
  await view.dispatch({name:'char',ch:'a'});
  assert.equal(events.at(-1),'a');
});

test('focusable surfaces keep real Enter and the existing key-only click behavior', async () => {
  const view = createView({pointer:true}), screen = new Screen(16,4), events = [];
  const frame = new Screen(4,1);
  const surface = (id,onPointer) => h('surface',{id,focusable:true,frame,onPointer,
    onKey:e => { events.push([e.target,e.key.name]); }});
  view.draw(screen,h('column',null,surface('old'),surface('map',e => { events.push([e.target,e.action]); })));
  await send(view,'press',0,1);
  assert.equal(view.focused,'map');
  await send(view,'release',0,1);
  await view.dispatch({name:'enter'});
  await click(view,0,0);
  assert.deepEqual(events,[['map','click'],['map','enter'],['old','enter']]);
});

test('an animated slide uses the visible source cell and invalidates a moving hit', async () => {
  let now = 0;
  const view = createView({pointer:true,now:() => now}), screen = new Screen(12,2), hits = [];
  const frame = new Screen(4,1);
  frame.put(0,0,'ABCD');
  const draw = () => view.draw(screen,h('surface',{id:'map',frame,x:2,w:4,h:1,
    onPointer:e => { hits.push(e.col); }}));
  view.motion.play({id:'move',tracks:[{target:'map',transition:'slide',durationMs:100}]});
  draw();
  now = 50;
  draw();
  assert.equal(screen.get(2,0).ch,'C');
  await click(view,2,0);
  await click(view,4,0);
  await send(view,'press',2,0);
  now = 100;
  draw();
  assert.equal(screen.get(2,0).ch,'A');
  await send(view,'release',2,0);
  await click(view,2,0);
  assert.deepEqual(hits,[2,0]);
  view.motion.dispose();
});

test('async surface handlers share the dispatch lock and release it after failure', async () => {
  const view = createView({pointer:true}), screen = new Screen(6,2), wait = Promise.withResolvers();
  view.draw(screen,h('surface',{frame:new Screen(3,1),focusable:true,onPointer:() => wait.promise}));
  await send(view,'press',1,0);
  const pending = send(view,'release',1,0);
  await assert.rejects(view.dispatch({name:'enter'}),/in progress/);
  await assert.rejects(send(view,'press',0,0),/in progress/);
  wait.reject(new Error('handler failed'));
  await assert.rejects(pending,/handler failed/);
  assert.ok(await view.dispatch({name:'tab'}));
});

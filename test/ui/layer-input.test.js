import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  Button, Container, Editor, Input, Layer, Surface, createElement as h, createSurface, createView,
} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';

function scene(t,options={}) {
  const screen = new Screen(32,8), view = createView({pointer:true,...options}), hits = [];
  t.after(()=>view.dispose());
  function draw(tree,bounds) {
    screen.clear();
    view.draw(screen,tree,bounds);
  }
  const button = (id,props)=>h(Button,{id,w:12,h:1,onActivate:e=>hits.push(e.target),...props},id);
  const send = (action,col,row,revision=view.revision)=>view.dispatchPointer({
    kind:'pointer',action,col,row,revision,shift:false,alt:false,ctrl:false,
    button:action==='wheel' ? null : 0,deltaRows:action==='wheel' ? 1 : 0,
  });
  async function click(col,row,revision=view.revision) {
    await send('press',col,row,revision);
    return send('release',col,row,revision);
  }
  const line = y=>screen.ch.slice(y*screen.cols,(y+1)*screen.cols).join('');
  return {screen,view,hits,draw,button,send,click,line};
}

test('zIndex stacks sibling subtrees, preserving declaration order for Tab and the reading view',async t=>{
  const {view,draw,button,line,click,hits} = scene(t);
  draw(h(Layer,null,
    h(Layer,{zIndex:3},button('first')),
    h(Layer,{zIndex:-2},button('second',{zIndex:99})),
    button('third',{zIndex:3,x:6})));
  assert.equal(view.focused,'first');
  assert.deepEqual(view.describe().map(item=>[item.label,item.focusOrder]),
    [['first',1],['second',2],['third',3]]);
  await view.dispatch({name:'tab'});
  assert.equal(view.focused,'second');
  await view.dispatch({name:'tab'});
  assert.equal(view.focused,'third');
  assert.match(line(0),/fir.*third/);
  await click(3,0);
  await click(7,0);
  assert.deepEqual(hits,['first','third']);
});

test('changing depth cancels presses, old pointer revisions and active surface drags',async t=>{
  const {view,draw,button,send,click,hits,line} = scene(t);
  const frame = createSurface(12,1);
  frame.put(0,0,'chart');
  const show = zIndex=>draw(h(Layer,null,button('home'),
    h(Surface,{id:'chart',zIndex,frame,w:12,h:1,
      onPointer:e=>hits.push(e.target),onDrag:e=>hits.push(e.action)})));
  show(-1);
  assert.match(line(0),/home/);
  const old = view.revision;
  await send('press',4,0);
  show(1);
  assert.notEqual(view.revision,old);
  assert.match(line(0),/chart/);
  await send('release',4,0);
  await click(4,0,old);
  await click(4,0);
  await send('press',3,0);
  await send('move',4,1);
  show(-1);
  await send('release',5,1);
  await click(4,0);
  assert.deepEqual(hits,['chart','move','home']);
});

test('visually transparent surfaces require explicit pass-through, including a partial reveal',async t=>{
  let now=0;
  const {view,draw,button,send,click,hits} = scene(t,{now:()=>now});
  const frame = createSurface(12,1);
  const show = pointerEvents=>draw(h(Layer,null,
    h(Layer,{id:'glass',zIndex:3},h(Surface,{id:'wash',w:12,h:1,frame,pointerEvents})),
    h(Layer,{onScroll:e=>{ hits.push(e.deltaRows); return true; }},button('save'))));
  show('auto');
  await click(5,0);
  const blocked = view.revision;
  show('none');
  assert.notEqual(view.revision,blocked);
  await click(5,0,blocked);
  await send('press',4,0);
  show('auto');
  await send('release',4,0);
  assert.deepEqual(hits,[]);
  view.motion.play({id:'intro',tracks:[{target:'wash',transition:'wipe',durationMs:100}]});
  now=50;
  show('none');
  await click(2,0);
  await click(9,0);
  await send('wheel',9,0);
  assert.deepEqual(hits,['save','save',1]);
});

test('a higher modal owns pointer, keys and reading order and restores focus on close',async t=>{
  const {draw,button,view,click,hits} = scene(t);
  const show = (upper,lower)=>draw(h(Layer,{onKeyCapture:()=>hits.push('outside')},
    button('open'),
    upper && h(Layer,{id:'alert',zIndex:9,modal:true,y:2,w:14,h:2},
      button('cancel'),button('confirm',{y:1})),
    lower && h(Layer,{id:'sheet',zIndex:2,modal:true,y:1,w:14,h:2},
      button('details'),button('apply',{y:1}))));
  show(false,false);
  show(false,true);
  assert.ok(view.focus('apply'));
  show(true,true);
  assert.equal(view.focused,'cancel');
  assert.deepEqual(view.describe().map(item=>item.label),['cancel','confirm']);
  assert.equal(view.focus('details'),false);
  await click(4,0);
  await click(4,1);
  await view.dispatch({name:'backtab'});
  assert.equal(view.focused,'confirm');
  await view.dispatch({name:'enter'});
  await click(4,2);
  show(false,true);
  assert.equal(view.focused,'apply');
  show(false,false);
  assert.equal(view.focused,'open');
  assert.deepEqual(hits,['confirm','cancel']);
});

test('clipped translucent layers retain logical pointer coordinates and pass empty space through',async t=>{
  const {draw,screen,click,hits} = scene(t);
  const map = createSurface(8,4), back = createSurface(16,6);
  map.put(0,1,'ABCDEFGH');
  draw(h(Layer,null,
    h(Layer,{x:3,y:1,w:7,h:4,padding:1,opacity:0.8,zIndex:4},
      h(Surface,{id:'map',x:-2,y:-1,frame:map,w:8,h:4,
        onPointer:e=>hits.push([e.target,e.col,e.row,e.screenCol,e.screenRow])})),
    h(Surface,{id:'back',frame:back,onPointer:e=>hits.push(e.target)})),
  {x:2,y:1,w:16,h:6});
  assert.equal(screen.get(6,3).ch,'C');
  await click(5,3);
  await click(6,3);
  await click(10,4);
  await click(11,4);
  await click(10,5);
  assert.deepEqual(hits,['back',['map',2,1,6,3],['map',6,2,10,4],'back','back']);
});

test('ordinary inputs and editors in isolated layers keep their caret and draft on reorder',async t=>{
  const {draw,screen,view,click,line} = scene(t);
  const changes = [], onChange = e=>changes.push([e.target,e.value]);
  const show = zIndex=>draw(h(Layer,{x:2,y:1,w:21,h:5,opacity:0.95},
    h(Layer,{id:'fields',x:2,y:1,zIndex,w:14,h:3,palette:[0,6]},
      h(Input,{id:'title',defaultValue:'A界B',h:1,onChange}),
      h(Editor,{id:'body',y:1,h:2,defaultValue:'first\n界xy',onChange})),
    h(Layer,null,h(Surface,{pointerEvents:'none',frame:createSurface(12,3)}))));
  show(1);
  await click(7,2);
  show(1);
  assert.deepEqual(screen.cursor,{x:7,y:2,visible:true});
  await view.dispatch({name:'char',ch:'!'});
  show(-1);
  assert.match(line(2),/A界!B/);
  await click(6,4);
  show(-1);
  assert.equal(view.focused,'body');
  assert.deepEqual(screen.cursor,{x:6,y:4,visible:true});
  await view.dispatch({name:'char',ch:'?'});
  show(1);
  assert.match(line(4),/界\?xy/);
  assert.deepEqual(changes,[['title','A界!B'],['body','first\n界?xy']]);
});

test('responsive zIndex follows the allocated container even without a screen resize',async t=>{
  const {draw,view,button,line,click,hits} = scene(t);
  const shared = h(Layer,{h:1},
    button('near',{zIndex:3,responsive:{tight:{zIndex:-1}}}),button('far'));
  const show = w=>draw(h(Container,{w,h:2,breakpoints:{tight:{maxCols:15}}},shared));
  show(16);
  const revision = view.revision;
  assert.match(line(0),/near/);
  await click(4,0);
  show(15);
  assert.match(line(0),/far/);
  assert.equal(view.focused,'near');
  await click(4,0,revision);
  await click(4,0);
  show(16);
  assert.match(line(0),/near/);
  assert.equal(view.focused,'far');
  assert.deepEqual(hits,['near','far']);
});

test('a moving layer and the reduced-motion resting frame share hit coordinates',async t=>{
  for (const mode of ['full','reduced']) {
    let now=0;
    const {view,draw,screen,click,hits} = scene(t,{now:()=>now,motion:{mode}});
    const frame = createSurface(4,1);
    frame.put(0,0,'ABCD');
    const tree = h(Layer,{id:'fly',x:5,w:4,h:1,opacity:0.8},
      h(Surface,{id:'art',frame,onPointer:e=>hits.push(e.col)}));
    view.motion.play({id:'pan',tracks:[{target:'fly',property:'x',from:-4,to:0,durationMs:100}]});
    now=50;
    draw(tree);
    const x = mode==='full' ? 3 : 5;
    assert.equal(screen.get(x,0).ch,'A');
    await click(x-1,0);
    await click(x+2,0);
    now=100;
    draw(tree);
    assert.equal(screen.get(5,0).ch,'A');
    await click(5,0);
    assert.deepEqual(hits,[2,0]);
  }
});

test('invalid depth and an interactive pass-through surface are rejected',t=>{
  const {draw} = scene(t);
  for (const zIndex of [Infinity,NaN,'1',1.1,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>draw(h(Layer,{zIndex})),/zIndex/);
  for (const props of [{focusable:true},{onPointer(){}},{onKey(){}},{onDrag(){}}])
    assert.throws(()=>draw(h(Surface,{id:'overlay',frame:createSurface(2,2),pointerEvents:'none',...props})),/passive/);
});

test('a tint cannot invoke invisible controls and opaque overlays cover the caret',async t=>{
  const {screen,view,hits,draw,button,click} = scene(t);
  const overlay=(opacity,extra={})=>h(Layer,{id:'overlay',opacity,zIndex:3,...extra},button('action'));
  const editor=h(Input,{id:'field',autoFocus:true,w:12,h:1,defaultValue:'A'});
  for (const opacity of [0,0.3,0.499]) {
    draw([editor,overlay(opacity)]);
    assert.equal(screen.cursor.visible,true);
    assert.deepEqual(view.describe().map(i=>i.role),['input']);
    await view.dispatch({name:'tab'});
    assert.equal(view.focused,'field');
    await click(2,0);
    assert.deepEqual(hits,[]);
  }
  draw([editor,overlay(0.5)]);
  assert.equal(screen.cursor.visible,false);
  await click(2,0);
  assert.deepEqual(hits,['action']);
  draw([editor,overlay(0.1,{modal:true})]);
  await click(2,0);
  assert.deepEqual(hits,['action']);
  assert.deepEqual(view.describe(),[]);
});

test('the editor caret survives holes and tints inside nested layers',t=>{
  const {screen,draw} = scene(t);
  const art=createSurface(6,1);
  const show=opacity=>draw(h(Layer,{x:2,y:1,w:8,h:1,opacity:0.9},
    h(Input,{id:'entry',w:6,h:1}),
    h(Layer,{opacity},h(Surface,{frame:art,decorative:true}))));
  show(1);
  assert.equal(screen.cursor.visible,true);
  art.fill(0,0,6,1,'#');
  show(0.25);
  assert.equal(screen.cursor.visible,true);
  show(0.8);
  assert.equal(screen.cursor.visible,false);
  art.erase();
  show(1);
  assert.equal(screen.cursor.visible,true);
});

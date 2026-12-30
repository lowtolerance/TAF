import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { layout } from '../../src/ui/layout.js';
import { applyMotion } from '../../src/ui/motion-layout.js';
import { paint } from '../../src/ui/draw.js';
import { initWidget } from '../../src/ui/widgets.js';

function render(screen, tree, effects, focus, bounds = {}) {
  screen.clear();
  const frame = layout(screen,tree,bounds);
  for (const node of frame.nodes) {
    node.id = node.props.id ?? node.path;
    if (node.widget) initWidget(node);
  }
  const active = frame.nodes.find(node => node.id === focus);
  applyMotion(frame,new Map(Object.entries(effects)),active);
  return paint(screen,frame,active);
}

const line = (s,y=0) => s.ch.slice(y*s.cols,(y+1)*s.cols).join('');

test('moving a clipped panel exposes its children but preserves slots, borders and outer bounds', () => {
  const s = new Screen(14,6);
  const tree = h('box',{id:'panel',x:-2,y:-1,w:12,h:5,kind:'single'},
    h('row',{h:1},h('text',{id:'title',w:6},'ABCDEF'),h('text',{w:4},'KEEP')),
    h('text',{id:'under',x:2,y:2,w:6,h:1},'123456'));
  render(s,tree,{panel:{x:3,y:2,fg:2},title:{x:-2,fg:3},under:{y:-1,x:-5}},
    undefined,{x:1,y:0,w:12,h:6});
  assert.equal(line(s,2),'  │CDEF  KEEP ');
  assert.equal(line(s,3),'  │456        ');
  assert.equal(s.get(3,2).fg,3);
  assert.equal(s.get(9,2).fg,2);
  assert.equal(tree.props.fg,undefined);
});

test('wipe, slide and cut preserve earlier layers and wide glyph boundaries', () => {
  const s = new Screen(12,1);
  const tree = [h('text',null,'............'),
    h('row',{id:'intro',x:2,w:8,h:1},h('text',{w:8},'ABCDEFGH'))];
  for (const [effect,expected] of [
    [{wipe:0},'............'], [{wipe:0.5},'..ABCD......'],
    [{slide:0.5},'..EFGH......'], [{slide:1},'..ABCDEFGH..'],
    [{cut:0},'............'], [{cut:1},'..ABCDEFGH..'],
  ]) {
    render(s,tree,{intro:effect});
    assert.equal(line(s),expected);
  }
  render(s,[tree[0],h('text',{id:'wide',w:4},'A界B')],{wide:{wipe:0.5}});
  assert.deepEqual(s.ch.slice(0,4),['A',' ','.','.']);
});

test('focused input keeps its caret and color while a sibling animates in a clipped box', () => {
  const s = new Screen(10,4);
  const tree = h('box',{id:'panel',w:10,h:4,x:-2,kind:'single'},
    h('input',{id:'entry',w:7,h:1,value:'ab'}),h('text',{id:'label',y:1},'waiting'));
  const cursor = render(s,tree,{
    panel:{x:1,slide:0},entry:{x:2,wipe:0,fg:2,bg:5},label:{wipe:0.5},
  },'entry');
  assert.deepEqual(cursor,{x:2,y:1});
  assert.equal(line(s,1),'ab     │  ');
  assert.equal(line(s,2),'ait    │  ');
  assert.equal(s.get(0,1).fg,2);
  assert.equal(s.get(0,1).bg,5);
});

test('sprite frames use the original surface slot and validate the selected source', () => {
  const s = new Screen(6,1), base = new Screen(2,1), next = new Screen(4,1);
  base.put(0,0,'AB');
  next.put(0,0,'WXYZ');
  const sprite = h('surface',{id:'sprite',frame:base,frames:[base,next,{}]});
  const tree = h('row',null,sprite,'End');
  render(s,tree,{sprite:{frame:1}});
  assert.equal(line(s),'WXEnd ');
  render(s,tree,{});
  assert.equal(line(s),'ABEnd ');
  assert.throws(() => render(s,tree,{sprite:{frame:2}}),/Invalid surface frame/);
  assert.throws(() => render(s,tree,{sprite:{frame:3}}),/frame index/);
  assert.throws(() => render(s,h('text',{id:'text'},'a'),{text:{frame:1}}),/surface/);
});

test('the router rejects unrevealed hits, stale revisions and gestures across geometry changes', async () => {
  let now = 0;
  const s = new Screen(12,1), view = createView({now:()=>now,pointer:true}), hits = [];
  const layer = (id,x,w) => h('row',{x,w,h:1,onScroll:e => { hits.push(e.target); return true; }},
    h('button',{id,w,onActivate:e => hits.push(e.target)},id));
  const tree = [layer('back',0,12),layer('front',2,8)];
  const draw = time => { now = time; s.clear(); view.draw(s,tree); };
  const send = (action,col,revision=view.revision) => view.dispatchPointer({
    kind:'pointer',action,col,row:0,revision,shift:false,alt:false,ctrl:false,
    button:action === 'wheel' ? null : 0,deltaRows:action === 'wheel' ? 1 : 0,
  });
  view.motion.play({id:'intro',tracks:[
    {target:'front',transition:'slide',durationMs:100},
    {target:'front',property:'fg',from:1,to:2,durationMs:100},
  ]});
  draw(50);
  const first = view.revision;
  assert.equal(await send('press',8),false);
  assert.equal(await send('wheel',8),false);
  assert.ok(await send('wheel',1));
  assert.ok(await send('wheel',3));
  assert.ok(await send('press',3));
  assert.equal(view.focused,'front');
  draw(75);
  assert.notEqual(view.revision,first);
  assert.equal(await send('wheel',3,first),false);
  assert.equal(await send('release',3),false);
  assert.ok(await send('press',3));
  draw(100);
  assert.ok(await send('release',3));
  assert.deepEqual(hits,['back','front','front']);
});

test('a neighboring animation preserves a held click unless it covers the pressed cell', async () => {
  let now=0, clicks=0;
  const view=createView({pointer:true,now:()=>now}), s=new Screen(20,2);
  const button=h('button',{id:'save',w:8,h:1,onActivate:()=>clicks++},'Save');
  const draw = time => {
    now=time;
    s.clear();
    view.draw(s,[button,h('text',{id:'banner',w:8,h:1,x:10},'moving')]);
  };
  const send = action => view.dispatchPointer({kind:'pointer',action,col:2,row:0,
    revision:view.revision,button:0,deltaRows:0,ctrl:false,shift:false,alt:false});
  view.motion.play({id:'pan',tracks:[
    {target:'banner',property:'x',from:0,to:-10,durationMs:100},
  ]});
  draw(0);
  assert.ok(await send('press'));
  draw(30);
  assert.ok(await send('release'));
  assert.equal(clicks,1);
  assert.ok(await send('press'));
  draw(100);
  view.motion.remove('pan');
  draw(110);
  assert.equal(await send('release'),false);
  assert.equal(clicks,1);
});

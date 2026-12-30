import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createElement as h, createView, draw, Stack, Row, Container, ContainerQuery, Text,
  useContainerSize, useViewportSize, useState, useEffect, createContext, useContext,
  matchesSize, Timeline,
} from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

const rows = s => Array.from({length:s.rows}, (_,i)=>s.ch.slice(i*s.cols,(i+1)*s.cols).join('').trimEnd());
const text = (value,props) => h(Text,props,value);

test('nested containers read inner allocation even in a clipped subview, with one render per child', () => {
  const seen=[], theme=createContext(null), screen=new Screen(160,50);
  let wakes=0, changes=0;
  const view=createView({onInvalidate(){wakes++;}});
  function Child() {
    const inner=useContainerSize(), viewport=useViewportSize();
    seen.push([inner,viewport.cols,useContext(theme)]);
    useEffect(()=>{changes++;},[inner]);
    return h(ContainerQuery,{minCols:60,minRows:10,otherwise:'compact'},'roomy');
  }
  const tree=h(theme.Provider,{value:'ocean'},
    h(Row,{gap:1},text('menu',{w:12}),
      h(Container,{grow:1,padding:1,breakpoints:{roomy:{minCols:60,minRows:10}}},
        h(Container,{grow:1},h(Child)))));
  for (const [w,ht] of [[75,12],[75,12],[74,12],[75,11]]) {
    screen.clear();
    view.draw(screen,tree,{x:0,y:0,w,h:ht});
    assert.equal(rows(screen)[1].trim(),w>=75 && ht>=12 ? 'roomy' : 'compact');
  }
  view.draw(screen,tree,{x:140,w:75,h:12});
  assert.deepEqual(seen[0],[{cols:60,rows:10,active:['roomy']},160,'ocean']);
  assert.equal(seen[1][0],seen[0][0]);
  assert.equal(seen[2][0].cols,59);
  assert.deepEqual(seen[4],seen[0]);
  assert.equal(wakes,0);
  assert.equal(changes,4);
  assert.equal(seen.length,5);
  view.dispose();
});

test('width and height queries cascade in definition order and never rewrite a reused tree', () => {
  const screen=new Screen(), view=createView();
  const props={hidden:true,responsive:{tall:{fg:12},both:{fg:13,hidden:false}}};
  const tree=h(Container,{breakpoints:{both:{minRows:20,minCols:80},tall:{minRows:20}}},
    h(Stack,{gap:1,responsive:{both:{direction:'row'}}},text('a'),text('b',props),text('c')));
  for (const [w,h] of [[80,20],[79,20],[80,19],[80,20]]) {
    screen.resize(w,h);
    view.draw(screen,tree);
    if (w===80 && h===20) {
      assert.equal(rows(screen)[0],'a b c');
      assert.equal(screen.get(2,0).fg,12);
    } else assert.deepEqual(rows(screen).slice(0,3),['a','','c']);
  }
  assert.equal(props.hidden,true);
  assert.ok(matchesSize({cols:40,rows:14},{maxCols:40,minRows:14}));
  view.dispose();
});

test('direction and visibility retain hooks, editor undo history and the original W9b player', async () => {
  const screen=new Screen(), view=createView({now:()=>0,pointer:true});
  const spec={id:'pulse',tracks:[{target:'light',property:'fg',from:2,to:8,durationMs:400}]};
  let starts=0, cleanups=0, update;
  function Nested() {
    const [count,set]=useState(0);
    update=set;
    useEffect(()=>{starts++;return ()=>{cleanups++;};},[]);
    return h(Stack,{grow:1,responsive:{wide:{direction:'row'}}},
      h('editor',{id:'draft',grow:1,autoFocus:true,defaultValue:'a'}),
      h('button',{id:'second',hidden:true,responsive:{wide:{hidden:false}}},'Save'),
      text(String(count),{id:'light',w:1,h:1}));
  }
  const tree=h(Timeline,{spec},h(Container,null,h(Nested)));
  const show=(w,ht)=>{screen.resize(w,ht);view.draw(screen,tree);};
  show(132,43);
  const player=view.motion.get('pulse');
  update(3);
  await view.dispatch({name:'char',ch:'b'});
  for (const [w,ht] of [[40,14],[80,25],[132,43],[160,50],[240,80],[40,14]]) {
    show(w,ht);
    assert.equal(view.focused,'draft');
    assert.equal(view.motion.get('pulse'),player);
    assert.equal(view.describe()[0].value,'ab');
    assert.equal(view.describe().at(-1).label,'3');
    assert.equal(view.describe().some(({label})=>label==='Save'),w>=120);
  }
  await view.dispatch({name:'z',ctrl:true});
  show(132,43);
  assert.equal(view.describe()[0].value,'a');
  assert.equal(starts,1);
  assert.equal(cleanups,0);
  view.dispose();
  assert.equal(cleanups,1);
});

test('minimums, saturation, priority and rounding across both axes', () => {
  const width=(extent,...items)=>{
    const seen=[];
    draw(new Screen(60,4),h(Row,{w:extent},items.map(p=>h(Container,p,({cols})=>{seen.push(cols);}))));
    return seen;
  };
  assert.deepEqual(width(25,{grow:3,maxW:5},{grow:1,minW:4},{grow:1}),[5,12,8]);
  assert.deepEqual(width(14,{w:10,minW:7,shrink:1},{w:10,priority:1,shrink:1}),[7,7]);
  assert.deepEqual(width(13,{w:10,shrink:1},{w:10,shrink:2}),[8,5]);
  assert.deepEqual(width(5,{w:10,minW:4,shrink:1},{w:10,minW:4,shrink:1}),[4,4]);
  assert.deepEqual(width(5,{grow:1},{grow:1}),[3,2]);
  const screen=new Screen(10,9);
  draw(screen,h(Stack,null,h(Container,{grow:1,maxH:3},({rows})=>String(rows)),
    h(Container,{grow:1,minH:2},({rows})=>String(rows))));
  assert.deepEqual(rows(screen).slice(0,4),['3','','','6']);
});

test('greedy toolbar wrapping works on the boundary itself and reserves intrinsic height', () => {
  const buttons=['A','B','C'].map(label=>h('button',{},label));
  const screen=new Screen(10,4);
  draw(screen,h(Container,{direction:'row',wrap:true},buttons));
  assert.deepEqual(rows(screen),['[ A ][ B ]','[ C ]','','']);
  screen.clear();
  draw(screen,h(Stack,null,h(Row,{wrap:true},buttons),text('after')));
  assert.deepEqual(rows(screen),['[ A ][ B ]','[ C ]','after','']);
  screen.resize(10,2);
  draw(screen,h(Stack,{wrap:true},text('a'),text('b'),text('c')));
  assert.deepEqual(rows(screen),['ac','b']);
});

test('nested reflow respects control filtering, complete clusters, words and CP437 fallback', () => {
  const screen=new Screen(5,8);
  const value='e\u0301x 👩‍💻A\r\nB\x1b';
  draw(screen,h(Stack,null,h(Row,null,text(value,{grow:1,wrap:'word'})),
    text(value,{wrap:'grapheme',encoding:'cp437'}),text('end')));
  assert.deepEqual(rows(screen).slice(0,6),['e\u0301x','👩‍💻A','B?','éx ?A','B?','end']);
  assert.deepEqual(screen.ch.slice(5,8),['👩‍💻','','A']);
  screen.resize(1,4);
  draw(screen,text('界x\ny',{wrap:'grapheme'}));
  assert.deepEqual(rows(screen),['?','x','y','']);
  screen.resize(5,3);
  draw(screen,h(Stack,null,text('abc def',{wrap:'word'}),text('xyz')));
  assert.deepEqual(rows(screen),['abc','def','xyz']);
});

test('explicitly hidden regions release modal ownership and occupy no gap or hit cells', async () => {
  const screen=new Screen(), view=createView({pointer:true});
  let count=0;
  const tree=h(Container,{breakpoints:{open:{minCols:50}}},
    h(Stack,{id:'popup',modal:true,h:2,hidden:true,responsive:{open:{hidden:false}}},
      h('button',{id:'close'},'Close')),
    h('button',{id:'behind',onActivate:()=>count++},'Go'));
  const pointer=(action,revision=view.revision)=>view.dispatchPointer({
    kind:'pointer',action,col:1,row:0,revision,deltaRows:0,button:0,shift:false,alt:false,ctrl:false});
  view.draw(screen,tree);
  assert.equal(view.focused,'close');
  const stale=view.revision;
  await pointer('press');
  screen.resize(40,14);
  view.draw(screen,tree);
  assert.deepEqual(view.describe().map(i=>i.label),['Go']);
  await pointer('release',stale);
  assert.equal(count,0);
  await pointer('press');
  await pointer('release');
  assert.equal(count,1);
  view.dispose();
});

test('inspection is bounded, identifies overflow and omits widget IDs and data', () => {
  const view=createView(), screen=new Screen(10,5);
  view.draw(screen,h(Container,{},h('box',{h:5},h(Stack,null,text('Lorem ipsum',{wrap:'word'})))));
  assert.ok(view.inspect().layout.every(n=>!n.overflowX && !n.overflowY));
  view.draw(screen,h(Container,{},h('editor',{id:'secret',defaultValue:'hidden value',h:7}),
    ...Array.from({length:150},()=>text('long sentence',{wrap:'word'}))));
  const {layout}=view.inspect();
  assert.equal(layout.length,128);
  assert.equal(layout[0].overflowY,true);
  assert.deepEqual(layout[0].active,['compact']);
  assert.doesNotMatch(JSON.stringify(layout),/secret|hidden value|long sentence/);
  view.dispose();
});

test('malformed constraints, invalid responsive changes and cycles fail before commit', () => {
  const screen=new Screen(), view=createView();
  const good=h('input',{id:'main',defaultValue:'draft'});
  view.draw(screen,good);
  const loop=()=>h(Container,{},loop);
  for (const bad of [h(Stack,{direction:'diagonal'}),text('x',{minH:3,maxH:1}),
    text('x',{responsive:{wide:{id:'b'}}}),text('x',{responsive:{invalid:{}}}),
    h(Container,{breakpoints:{tiny:{minCols:10,maxCols:4}}}),
    h(Container,{breakpoints:{'bad name':{}}}),h(Container,{breakpoints:Object.fromEntries(
      Array.from({length:33},(_,i)=>['p'+i,{}]))}),loop()]) {
    assert.throws(()=>view.draw(screen,bad));
    assert.equal(view.focused,'main');
    assert.equal(view.describe()[0].value,'draft');
  }
  view.dispose();
});

test('a stateless query fits wrapped text into a panel before reserving room for its sibling', () => {
  const screen=new Screen(10,7);
  draw(screen,h(Stack,null,h('box',{kind:'single'},text('one two three four',{wrap:'word'})),
    h(Container,{h:1},h(ContainerQuery,{minCols:10,otherwise:'small'},'end'))));
  assert.deepEqual(rows(screen),['┌────────┐','│one two │','│three   │','│four    │','└────────┘','end','']);
});

test('temporarily hidden list keeps its scroll anchor and restores focus until the user intervenes',async () => {
  const screen=new Screen(), view=createView();
  const tree=h(Stack,null,h('button',{id:'tools'},'Tools'),h('list',{id:'pages',h:3,
    responsive:{compact:{hidden:true}},items:['a','b','c','d','e','f','g','h']}));
  const show=cols=>{ screen.resize(cols,5); view.draw(screen,tree); return rows(screen); };
  show(80);
  view.focus('pages');
  for (const name of ['down','down','down','up']) await view.dispatch({name});
  const original=show(80);
  show(40);
  assert.equal(view.focused,'tools');
  assert.deepEqual(show(80),original);
  assert.equal(view.focused,'pages');
  show(40);
  await view.dispatch({name:'enter'});
  show(80);
  assert.equal(view.focused,'tools');
  view.dispose();
});

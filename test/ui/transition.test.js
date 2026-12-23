import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, Timeline, draw, createView } from '@lowtolerance/taf';
import { composeTransition } from '@lowtolerance/taf/ui/transition';
import { Screen } from '@lowtolerance/taf/term/screen';

function scene(value, fg = 7, cols = 4) {
  const screen = new Screen(cols,2);
  screen.put(0,0,value,{fg,bg:2,at:1});
  screen.put(0,1,value.toLowerCase(),{fg,bg:3,at:4});
  return screen;
}

test('replacement transitions retain both styles, clip each row and detach the result', () => {
  const a = scene('ABCD',12), b = scene('WXYZ',15);
  assert.deepEqual(composeTransition(a,b,0),a.snapshot());
  assert.deepEqual(composeTransition(a,b,1),b.snapshot());
  const wipe = composeTransition(a,b,0.5);
  assert.equal(wipe.ch.join(''),'WXCDwxcd');
  assert.deepEqual([...wipe.fg],[15,15,12,12,15,15,12,12]);
  assert.deepEqual([...wipe.bg],[2,2,2,2,3,3,3,3]);
  assert.deepEqual([...wipe.at],[1,1,1,1,4,4,4,4]);
  const slide = composeTransition(a,b,0.5,{transition:'slide'});
  assert.equal(slide.ch.join(''),'YZAByzab');
  assert.deepEqual(composeTransition(a,b,0.999,{transition:'cut'}),a.snapshot());
  assert.deepEqual(composeTransition(a,b,1,{transition:'cut'}),b.snapshot());
  const restarted = composeTransition(slide,scene('1234'),0.5);
  assert.equal(restarted.ch.join(''),'12AB12ab');
  a.clear();
  b.clear();
  assert.equal(wipe.ch.join(''),'WXCDwxcd');
  assert.equal(slide.fg[3],12);
});

test('the surface timeline composes inside its panel with identical imperative and JSX results', () => {
  for (const jsx of [true,false]) {
    let now = 0;
    const view = createView({now:()=>now});
    const spec = {id:'swap',tracks:[{target:'body',transition:'wipe',durationMs:100}]};
    const sink = new Screen(6,4);
    const pane = h('surface',{id:'body',x:-1,frame:scene('WXYZ'),outgoingFrame:scene('ABCD')});
    const tree = h('box',{kind:'single',w:5},jsx ? h(Timeline,{spec},pane) : pane);
    if (!jsx) view.motion.play(spec);
    function row(time) {
      now = time;
      view.draw(sink,tree);
      return sink.ch.slice(6,12).join('');
    }
    assert.equal(row(0),'│BCD│ ');
    assert.equal(row(50),'│XCD│ ');
    assert.equal(row(100),'│XYZ│ ');
    assert.equal(view.nextUpdateIn(),undefined);
    view.motion.dispose();
  }
});

test('partial wide pairs blank at the seam, slide and outer view boundaries', () => {
  const a = scene('A界B'), b = scene('C語D');
  const wipe = composeTransition(a,b,0.5);
  assert.equal(wipe.ch.join(''),'C  Bc  b');
  const slide = composeTransition(a,b,0.5,{transition:'slide'});
  assert.equal(slide.ch.join(''),' DA  da ');
  const s = new Screen(4,2);
  draw(s,h('surface',{frame:b}));
  assert.deepEqual(s.ch,b.ch);
  draw(s,h('surface',{frame:b,x:-2}));
  assert.deepEqual(s.ch.slice(0,2),[' ','D']);
  draw(s,h('surface',{frame:b,w:2}));
  assert.deepEqual(s.ch.slice(0,2),['C',' ']);
  const bad = b.snapshot();
  bad.ch[2] = '!';
  assert.throws(()=>composeTransition(a,bad,1),/glyph/);
  bad.ch[2] = '';
  bad.at[2]++;
  assert.throws(()=>composeTransition(a,bad,1),/styles/);
});

test('resize, static presentation, and cancellation go straight to the new scene', () => {
  const a = scene('ABCD'), b = scene('WXYZ');
  for (const mode of ['reduced','off'])
    assert.deepEqual(composeTransition(a,b,0,{mode}),b.snapshot());
  assert.deepEqual(composeTransition(scene('12',7,2),b,0.5),b.snapshot());
  const view = createView({now:()=>0});
  const tree = h('surface',{id:'body',frame:b,outgoingFrame:a});
  const sink = new Screen(4,2);
  const handle = view.motion.play({id:'swap',tracks:[{target:'body',transition:'slide',durationMs:100}]});
  view.draw(sink,tree);
  assert.deepEqual(sink.ch,a.ch);
  handle.cancel();
  view.draw(sink,tree);
  assert.deepEqual(sink.ch,b.ch);
  view.motion.dispose();
});

test('transition controls, snapshot bounds and malformed cells fail early', () => {
  const a = scene('ABCD');
  for (const p of [-0.1,1.1,NaN,Infinity,'1']) assert.throws(()=>composeTransition(a,a,p),/progress/);
  assert.throws(()=>composeTransition(a,a,0,{transition:'zoom'}),/transition/);
  assert.throws(()=>composeTransition(a,a,0,{mode:'unknown'}),/mode/);
  assert.throws(()=>composeTransition({},a,0),/frame/);
  const cells = new Array(262145);
  assert.throws(()=>composeTransition(a,{cols:cells.length,rows:1,ch:cells,fg:cells,bg:cells,at:cells},0),/262144/);
  a.ch[0] = '\x1b';
  assert.throws(()=>composeTransition(a,a,1),/glyph/);
});

test('opted-in interrupted replacement resumes the rendered blend, then releases it',()=>{
  let now = 0;
  const view = createView({now:()=>now});
  const screen = new Screen(4,2);
  const spec = {id:'swap',tracks:[{target:'body',transition:'wipe',durationMs:100}]};
  function row(time,revision,from,to) {
    now = time;
    view.draw(screen,h(Timeline,{spec,revision},h('surface',{
      id:'body',frame:scene(to),outgoingFrame:scene(from),continueTransition:true,
    })));
    return screen.ch.slice(0,4).join('');
  }
  assert.equal(row(0,1,'ABCD','WXYZ'),'ABCD');
  assert.equal(row(50,1,'ABCD','WXYZ'),'WXCD');
  assert.equal(row(50,2,'WXYZ','1234'),'WXCD');
  assert.equal(row(75,2,'WXYZ','1234'),'1XCD');
  assert.equal(row(150,2,'WXYZ','1234'),'1234');
  assert.equal(row(151,3,'abcd','WXYZ'),'abcd');
});

test('replacement layers share a per-view allocation limit and cut to the destination',()=>{
  const view = createView({now:()=>0}), sink = new Screen(4,2);
  const panes = ['a','b'].map(id=>h('surface',{id,frame:scene('NEXT'),
    outgoingFrame:scene('OLD!'),continueTransition:true}));
  const spec = {id:'swap',tracks:['a','b'].map(target=>({target,transition:'slide',durationMs:100}))};
  for (let i=0;i<10;i++) {
    view.motion.play(spec);
    view.draw(sink,panes);
    assert.deepEqual(view.motion.stats(),{cells:8,cuts:1});
    assert.equal(sink.ch.join(''),'NEXTnext');
  }
  view.motion.setMode('off');
  view.draw(sink,panes);
  assert.deepEqual(view.motion.stats(),{cells:0,cuts:0});
  assert.equal(view.nextUpdateIn(),undefined);
});

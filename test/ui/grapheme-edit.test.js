import test from 'node:test';
import assert from 'node:assert/strict';
import {createView,createElement as h,draw} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {composeTransition} from '@lowtolerance/taf/ui/transition';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';

const textProfile = {width:'grapheme',encoding:'utf8'};
const classic = {...textProfile,encoding:'cp437'};
const accent = 'e\u0301', tech = '👩‍💻';
const send = async (view,...keys)=>{
  for (const key of keys)
    await view.dispatch(typeof key==='string'?{name:key}:key);
};
async function click(view,col,row) {
  for (const action of ['press','release'])
    await view.dispatchPointer({kind:'pointer',action,button:0,deltaRows:0,col,row,
      revision:view.revision,ctrl:false,shift:false,alt:false});
}

for (const type of ['input','editor']) {
  test(type+' navigates and edits whole clusters, keeping the original source',async()=>{
    const view = createView({pointer:true}), s = new Screen(10,1);
    let value;
    const tree = h(type,{textProfile,defaultValue:accent+tech+'界!',onChange:e=>{value=e.value;}});
    view.draw(s,tree);
    assert.deepEqual(s.ch.slice(0,6),[accent,tech,'','界','','!']);
    assert.equal(s.cursor.x,6);
    await click(view,2,0);
    view.draw(s,tree);
    assert.equal(s.cursor.x,1);
    await send(view,'right','backspace');
    assert.equal(value,accent+'界!');
    await send(view,'home','delete');
    assert.equal(value,'界!');
    await send(view,'right',{name:'char',ch:'+'});
    assert.equal(value,'界+!');
  });
  test(type+' renders one CP437 fallback per cluster and never stores the fallback',async()=>{
    const view = createView({pointer:true}), s = new Screen(8,1);
    const tree = h(type,{textProfile:classic,defaultValue:tech+accent+'界Z'});
    view.draw(s,tree);
    assert.deepEqual(s.ch.slice(0,4),['?','é','?','Z']);
    assert.equal(s.cursor.x,4);
    await click(view,1,0);
    await send(view,'delete');
    assert.equal(view.describe()[0].value,tech+'界Z');
    view.draw(s,tree);
    assert.equal(s.cursor.x,1);
  });
  test(type+' respects a code-point quota at whole boundaries on initial text and paste',async()=>{
    const view = createView(), s = new Screen(10,1);
    const tree = h(type,{textProfile,maxLength:3,defaultValue:accent+tech});
    view.draw(s,tree);
    assert.equal(view.describe()[0].value,accent);
    await send(view,{name:'paste',text:tech+'a'});
    assert.equal(view.describe()[0].value,accent);
    await send(view,{name:'paste',text:'x'+tech});
    assert.equal(view.describe()[0].value,accent+'x');
  });
}

test('a joining edit can change both adjacent cluster boundaries without breaking undo',async()=>{
  const view = createView(), s = new Screen(10,2);
  let source;
  const tree = h('editor',{textProfile,defaultValue:'👩💻',onChange:e=>{source=e.value;}});
  view.draw(s,tree);
  await send(view,'left',{name:'char',ch:'\u200d'});
  view.draw(s,tree);
  assert.equal(s.ch[0],tech);
  assert.equal(s.cursor.x,2);
  await send(view,{name:'z',ctrl:true});
  view.draw(s,tree);
  assert.equal(view.describe()[0].value,'👩💻');
  assert.equal(s.cursor.x,2);
  await send(view,{name:'y',ctrl:true},'backspace');
  assert.equal(view.describe()[0].value,'');
  await send(view,{name:'paste',text:'A\n\u0301'},'home','backspace');
  assert.equal(view.describe()[0].value,'A\u0301');
  await send(view,{name:'z',ctrl:true});
  assert.equal(source,'A\n\u0301');
});

test('vertical motion uses the same cell goal through short lines, clipping and resize',async()=>{
  const view = createView(), s = new Screen(9,3);
  const tree = h('editor',{textProfile,defaultValue:tech+accent+'a\nx\n123'});
  view.draw(s,tree);
  await send(view,'up','up');
  view.draw(s,tree);
  assert.deepEqual(s.cursor,{x:3,y:0,visible:true});
  s.resize(3,1);
  view.draw(s,tree);
  assert.deepEqual(s.ch,[' ',accent,'a']);
  assert.equal(s.cursor.x,2);
  await send(view,'home');
  view.draw(s,tree);
  assert.deepEqual(s.ch,[tech,'',accent]);
});

test('password masks one cluster at a time and never discloses it in the plain view',async()=>{
  const view = createView({pointer:true}), s = new Screen(8,1);
  const tree = h('input',{password:true,textProfile,defaultValue:tech+accent,accessibleLabel:'PIN'});
  view.draw(s,tree);
  assert.deepEqual(s.ch.slice(0,3),['*','*',' ']);
  assert.equal(renderPlain(view.describe()),'> input PIN protected');
  await click(view,1,0);
  await send(view,'backspace');
  view.draw(s,tree);
  assert.equal(s.cursor.x,0);
  assert.deepEqual(s.ch.slice(0,2),['*',' ']);
});

test('diffs, snapshots and transition seams preserve compound glyphs and reject invalid cells',()=>{
  const s = new Screen(8,1);
  const text = '🇰🇷♥️'+accent+'B';
  draw(s,h('input',{textProfile,value:text}));
  assert.deepEqual(s.ch.slice(0,6),['🇰🇷','','♥️','',accent,'B']);
  const caps = makeCaps('modern');
  assert.ok(s.render(caps).includes(text));
  assert.equal(s.render(caps),'');
  const copy = new Screen(8,1);
  copy.restore(s.snapshot());
  const ansi = makeCaps('ansi');
  assert.ok(ansi.decode(ansi.encode(copy.render(ansi))).includes('? ? éB'));
  const old = new Screen(8,1);
  assert.deepEqual(composeTransition(old,s,3/8).ch.slice(0,4),['🇰🇷','',' ',' ']);
  for (const bad of ['a\u001b','ab','\ud800']) {
    const frame = s.snapshot();
    frame.ch[4]=bad;
    assert.throws(()=>composeTransition(old,frame,1),/glyph/);
  }
});

test('measurement stays opt-in and invalid profiles cannot silently switch the field geometry',async()=>{
  const view = createView(), s = new Screen(8,1);
  view.draw(s,h('input',{defaultValue:accent}));
  await send(view,'backspace');
  assert.equal(view.describe()[0].value,'e');
  assert.throws(()=>view.draw(s,h('editor',{textProfile:{...textProfile,encoding:'other'}})),/profile/);
});

test('a profile change rejects stale pointer coordinates and retains the source text',async()=>{
  const v = createView({pointer:true}), s = new Screen(10,1);
  v.draw(s,h('input',{textProfile,defaultValue:tech+'abc'}));
  const revision = v.revision;
  v.draw(s,h('input',{textProfile:classic}));
  assert.ok(v.revision>revision);
  assert.equal(await v.dispatchPointer({kind:'pointer',action:'press',button:0,deltaRows:0,
    col:1,row:0,revision,shift:false,ctrl:false,alt:false}),false);
  assert.equal(v.describe()[0].value,tech+'abc');
});

test('one-cell clips blank wide placeholders and symbols without disturbing adjacent columns',()=>{
  for (const type of ['input','editor']) {
    const s = new Screen(4,1);
    s.put(0,0,'abcd');
    draw(s,h(type,{textProfile,placeholder:'♥️A'}),{x:1,w:1});
    assert.deepEqual(s.ch,['a',' ','c','d']);
    draw(s,h(type,{textProfile,placeholder:'e\u0301'}),{x:1,w:1});
    assert.deepEqual(s.ch,['a',accent,'c','d']);
  }
});

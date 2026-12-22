import test from 'node:test';
import assert from 'node:assert/strict';
import { createTheme, themes, draw, createElement as h, createView } from '@lowtolerance/taf';
import { Screen, rgb } from '@lowtolerance/taf/term/screen';
import { makeCaps } from '@lowtolerance/taf/term/caps';

test('role patches, explicit color zero and sibling scopes are local and immutable', () => {
  const color = rgb(80,40,30);
  const patch = {status:{fg:color}, focus:{bg:2}};
  const theme = createTheme(patch,themes.ocean);
  patch.status.fg = 1;
  assert.equal(theme.status.fg,color);
  assert.equal(theme.status.bg,themes.ocean.status.bg);
  assert.throws(() => { theme.focus.bg = 9; },TypeError);
  const s = new Screen(8,4);
  draw(s,h('column',{theme},
    h('status',null,'Outer'),
    h('column',{theme:{status:{fg:10}}},h('status',null,'Inner')),
    h('status',{fg:0,bg:0},'Zero'),
    h('status',null,'Outer')));
  assert.deepEqual([0,1,2,3].map(y=>s.get(0,y).fg),[color,10,0,color]);
  assert.equal(s.get(0,1).bg,themes.ocean.status.bg);
  assert.equal(s.get(0,2).bg,0);
  for (const bad of [{typo:{}},{header:{fg:256}},{focus:{bg:null}},{status:{bold:true}}])
    assert.throws(() => createTheme(bad));
});

test('view themes and local focus styles are isolated and support both wire profiles', async () => {
  for (const profile of ['ansi','modern']) {
    const s = new Screen(16,3), caps = makeCaps(profile);
    const tree = h('column',null,h('input',{id:'field',defaultValue:'Hi'}),
      h('button',{focusStyle:{bg:5}},'OK'),h('checkbox',{disabled:true},'No'));
    for (const theme of [themes.ocean,themes.amber]) {
      const view = createView({theme});
      view.draw(s,tree);
      assert.equal(s.get(0,0).bg,theme.focus.bg);
      assert.equal(s.get(0,2).fg,theme.disabled.fg);
      assert.ok(caps.encode(s.render(caps)).length);
      await view.dispatch({name:'tab'});
      view.draw(s,tree);
      assert.equal(s.get(0,1).bg,5);
      s.render(caps);
      view.draw(s,tree);
      assert.equal(s.render(caps),'');
    }
  }
});

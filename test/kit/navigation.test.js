import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h, createView} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {encodeCP437,decodeCP437} from '@lowtolerance/taf/term/cp437';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';
import {createMenuBar, MenuBar, createTreeView, TreeView} from '../../packages/kit/navigation.js';

function mount(render, options = {}) {
  const screen = new Screen(40, 12);
  const view = createView({pointer:true, motion:{mode:'off'}, ...options});
  function draw() {
    screen.clear();
    view.draw(screen, render());
  }
  draw();
  return {
    view, screen, draw,
    plain:() => renderPlain(view.describe()),
    async key(name, ch) {
      await view.dispatch({name, ch});
      draw();
    },
    async click(col, row) {
      const revision = view.revision;
      for (const action of ['press', 'release']) {
        await view.dispatchPointer({kind:'pointer', action, col, row, revision,
          button:0, shift:false, ctrl:false, alt:false, deltaRows:0});
        draw();
      }
    },
  };
}

function menus(options) {
  const log = [];
  let enabled = true;
  const bar = createMenuBar([
    {label:'File', commands:createCommands([
      {id:'file.read', label:'Read', key:'r', enabled:() => enabled, run() { log.push('read'); }},
      {id:'file.save', label:'Save', run() { log.push('save'); }},
    ])},
    {label:'Help', commands:createCommands([
      {id:'help.about', label:'About', run() { log.push('about'); }},
    ])},
  ], options);
  return {log, bar, revoke() { enabled = false; }, ...mount(() => h('column', null,
    h(MenuBar, {id:'bar', bar}), h('input', {id:'draft'})),
  {initialFocus:'draft', onKey:bar.onKey})};
}

test('shortcut respects the focused editor and modal scope, switches groups and restores focus', async () => {
  const {bar, key, plain, view, log} = menus({shortcut:'f8'});
  await key('char', 'r');
  await key('f10');
  assert.equal(bar.open, false);
  assert.match(plain(), /input r/);
  await key('f8');
  assert.equal(bar.open, true);
  assert.match(plain(), /> menu File \[R\] Read/);
  assert.doesNotMatch(plain(), /input/);
  await key('right');
  assert.match(plain(), /Help About/);
  await key('enter');
  assert.equal(view.focused, 'draft');
  assert.deepEqual(log, ['about']);
  await key('f8');
  await key('left');
  await key('char', 'R');
  await key('f8');
  await key('escape');
  assert.equal(view.focused, 'draft');
  assert.deepEqual(log, ['about', 'read']);
  assert.match(plain(), /input r/);
});

test('click, keyboard and revoked menu actions share registry policy', async () => {
  const {click, log, key, bar, view, revoke} = menus();
  await click(1,0);
  assert.equal(bar.open, true);
  await click(1,2);
  assert.deepEqual(log, ['save']);
  await click(10,0);
  await click(1,2); // Back
  assert.equal(bar.open, false);
  assert.ok(view.focus('bar:group:0'));
  await key('down');
  revoke();
  await key('enter');
  assert.deepEqual(log, ['save']);
  await key('f10');
  await key('enter');
  assert.deepEqual(log, ['save', 'save']);
});

test('tree loads on demand, navigates by parent, and shares activation across keyboard and mouse', async () => {
  let calls = 0;
  const activated = [], selected = [];
  const tree = createTreeView([{id:'lib', label:'Library', async children() {
    calls++;
    return [{id:'inbox', label:'Inbox'}, {id:'sent', label:'Sent'}];
  }}]);
  const {plain, key, click, draw, screen} = mount(() => h(TreeView, {
    id:'mail', tree, accessibleLabel:'Mail', onActivate:n => activated.push(n.id),
    onSelect:n => selected.push(n.id),
  }));
  assert.match(plain(), /level 1, collapsed \+ Library/);
  assert.equal(calls,0);
  await key('right');
  assert.match(plain(), /expanded - Library/);
  await key('right');
  assert.match(plain(), /level 2, leaf .*Inbox/);
  await key('enter');
  await key('left');
  await key('left');
  await click(3,0);
  await click(6,2);
  screen.resize(24,1);
  draw();
  assert.equal(tree.selected.id,'sent');
  assert.match(plain(), /Sent/);
  assert.deepEqual(activated, ['inbox','sent']);
  assert.deepEqual(selected, ['inbox','lib','sent']);
  assert.equal(calls,1);
});

test('rejected loads are retryable, batch registration is atomic, and empty children stay cached', async () => {
  const errors = [];
  let attempt = 0, empty = 0;
  const root = {id:'top',label:'Top', children() {
    attempt++;
    if (attempt === 1) throw Error('offline');
    const child = {id:'empty',label:'Folder',children() { empty++; return []; }};
    return attempt === 2 ? [child,root] : [child];
  }};
  const tree = createTreeView([root]);
  const {key, plain} = mount(() => h(TreeView, {id:'tree',tree,onError:(e,n) => errors.push([n.id,e.message])}));
  await key('enter');
  await key('enter');
  assert.deepEqual(errors, [['top','offline'],['top','Invalid or duplicate tree ID']]);
  assert.match(plain(), /collapsed/);
  await key('enter');
  await key('down');
  await key('right');
  await key('enter');
  assert.equal(empty,1);
  assert.match(plain(), /level 2, empty/);
  assert.throws(() => createTreeView(Array(4097).fill(root)), RangeError);
  assert.throws(() => createTreeView([root,root]), /duplicate/);
});

test('empty trees do not trap focus and separate views never share selection or loaded branches', async () => {
  const nodes = [{id:'a',label:'One',children:() => [{id:'b',label:'Two'}]}];
  const first = createTreeView(nodes), second = createTreeView(nodes), empty = createTreeView([]);
  const {view,key,plain} = mount(() => h('column', null,
    h(TreeView,{id:'none',tree:empty}),h(TreeView,{id:'first',tree:first}),h(TreeView,{id:'second',tree:second})));
  assert.equal(view.focused, 'first');
  assert.match(plain(), /Tree \(empty\)/);
  await key('right');
  await key('right');
  assert.equal(first.selected.id, 'b');
  assert.equal(second.selected.id, 'a');
  assert.match(plain(), /collapsed \+ One/);
});

test('keyboard-only CP437 navigation keeps labels, group switching and modal cancellation', async () => {
  const commands = createCommands([{id:'file.open',label:'Ouvrir',run() {}}]);
  const bar = createMenuBar([{label:'Fichier',commands}, {label:'Aide',commands}]);
  const tree = createTreeView([{id:'c',label:'Café',children:() => [{id:'t',label:'Thé'}]}]);
  const {screen,key,view} = mount(() => h('column',null,
    h(MenuBar,{id:'bar',bar}), h(TreeView,{id:'tree',tree,grow:1})),
  {pointer:false,initialFocus:'tree',onKey:bar.onKey});
  const read = () => {
    screen.invalidate();
    return decodeCP437(encodeCP437(screen.render({encoding:'cp437',color:16})));
  };
  assert.match(read(), /Café/);
  await key('right');
  await key('right');
  assert.match(read(), /Thé/);
  await key('f10');
  await key('left');
  assert.match(read(), /Aide/);
  await key('escape');
  assert.equal(view.focused,'tree');
  assert.equal(tree.selected.id,'t');
});

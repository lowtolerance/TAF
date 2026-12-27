import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h, createView } from '@lowtolerance/taf';
import { createCommands } from '@lowtolerance/taf/ui/commands';
import { Screen } from '@lowtolerance/taf/term/screen';
import { assertAccessible, assertCleanCapture, captureApp, recordApp, replayApp } from '@lowtolerance/taf/testing';
import { createLocale } from '@lowtolerance/taf/locale';
import { ActionStrip, RailPane, kitCatalogs } from '../../packages/kit/index.js';
import post from '../../packages/kit/example/post.js';

test('the allocated strip chooses whole labels, restores focus and rejects a stale hit', async () => {
  const screen = new Screen(160,25), view = createView({pointer:true});
  let authorized = true;
  const calls = [];
  const commands = createCommands([
    {id:'file.open',label:'Open',run:()=>{calls.push('open');}},
    {id:'file.save',label:'保存',enabled:()=>authorized,run:()=>{calls.push('save');}},
    {id:'file.exit',label:'Back',run:()=>{calls.push('back');}},
  ]);
  function draw(w) {
    screen.clear();
    view.draw(screen,h('column',{w},h(ActionStrip,{id:'bar',commands,
      keep:['file.exit'],onMore:()=>{calls.push('more');}})));
    return screen.ch.slice(0,w).join('');
  }
  assert.equal(draw(24),'[ Open ][ 保存 ][ Back ]');
  await view.dispatch({name:'right'});
  assert.equal(view.focused,'bar/file.save');
  const revision = view.revision;
  assert.equal(draw(16),'[ More ][ Back ]');
  assert.equal(view.focused,'bar/more');
  assert.equal(await view.dispatchPointer({kind:'pointer',action:'press',col:10,row:0,
    button:0,deltaRows:0,revision,shift:false,alt:false,ctrl:false}),false);
  draw(24);
  assert.equal(view.focused,'bar/file.save');
  authorized = false;
  await view.dispatch({name:'enter'});
  assert.deepEqual(calls,[]);
  assert.equal(draw(16),'[ Open ][ Back ]');
  assert.equal(draw(5),'[ + ]');
  await view.dispatch({name:'enter'});
  assert.deepEqual(calls,['more']);
  draw(4);
  assert.equal(view.focused,undefined);
  await view.dispatch({name:'enter'});
  assert.deepEqual(calls,['more']);
});

test('a collapsed rail does not run the secondary renderer or rewrite the preferred width',async () => {
  const view = createView(), screen = new Screen(200,60), primary = [], secondary = [], changed = [];
  const draw = (w,height,open=true) => view.draw(screen,h(RailPane,{
    id:'divider',w,h:height,open,size:46,minMain:80,minRail:35,minHeight:7,
    onResize:value=>{changed.push(value);},
    children:[geometry=>{primary.push(geometry);return 'mail';},geometry=>{secondary.push(geometry);return 'events';}],
  }));
  draw(160,40,false);
  draw(115,25);
  draw(116,6);
  assert.deepEqual(secondary,[]);
  assert.deepEqual(primary.at(-1),{w:116,h:6,paired:false});
  draw(116,7);
  draw(160,40);
  assert.deepEqual(primary.at(-1),{w:113,h:40,paired:true});
  assert.deepEqual(secondary,[{w:35,h:7},{w:46,h:40}]);
  assert.deepEqual(changed,[]);
  await view.dispatch({name:'left',shift:true});
  assert.deepEqual(changed,[51]);
});

test('invalid strip and rail inputs are rejected before rendering',()=>{
  assert.throws(()=>ActionStrip({id:'bar',commands:createCommands([])}),TypeError);
  const props = {id:'a',open:true,w:40,h:13,size:25,minMain:10,minRail:5,onResize(){},children:[()=>'',()=>'']};
  for (const bad of [{size:0},{minMain:NaN},{w:301},{minHeight:0},{open:1},{children:['a','b']}])
    assert.throws(()=>RailPane({...props,...bad}));
});

for (const profile of ['ansi','modern','web']) {
  test(profile+' restores the selected letter and expanded activity across rail collapse',async()=>{
    const options = {profile,cols:160,rows:25,reducedMotion:true,steps:[
      {key:'down'},{text:'p'},{key:'tab'},{key:'left'},{key:'tab'},{key:'down'},
      {key:'f2'},{key:'escape'},{resize:[40,13]},{resize:[160,25]},
    ]};
    const {capture,trace} = await recordApp(post,options);
    assertAccessible(capture,{focus:'Letters',actions:['Expand','Back','Activity']});
    assert.match(capture.text,/Zero \/ Field recordings/);
    assert.equal(capture.semantics.find(x=>x.label==='Activity').value,'New file in Field Notes');
    assert.equal(capture.text.split('\n')[2].indexOf('│'),123);
    assertCleanCapture(capture);
    assertCleanCapture(await replayApp(post,trace));
    const exit = await captureApp(post,{...options,steps:[...options.steps,{key:'escape'}]});
    assert.deepEqual(exit.result,{selected:1,activity:1,preferred:36,open:true});
    assertCleanCapture(exit);
  });
}

test('web touch and reduced motion retain modal and return paths',async()=>{
  const steps = [{tap:[3,12]},{key:'escape'},{tap:[13,12]}];
  const capture = await captureApp(post,{profile:'web',cols:40,rows:13,mouse:true,reducedMotion:true,steps});
  assertAccessible(capture,{focus:'Activity',actions:['Esc Back']});
  assert.equal(capture.semantics.some(x=>x.label==='Letters'),false);
  assertCleanCapture(capture);
  const returned = await captureApp(post,{profile:'web',cols:40,rows:13,mouse:true,steps:[...steps,{key:'escape'}]});
  assertAccessible(returned,{focus:'Expand'});
  assertCleanCapture(returned);
});

test('compact menu, plain transcript and minimum-size fallback keep keyboard-only exits', async()=>{
  const steps = [{key:'down'},{key:'tab'},{key:'enter'},{key:'down'},{key:'enter'}];
  const options = {profile:'ansi',cols:32,rows:10,steps};
  const chosen = await captureApp(post,options);
  assertAccessible(chosen,{focus:'More',actions:['Expand','Back']});
  assert.match(chosen.text,/Rail at 116/);
  const plain = await captureApp(post,{...options,plain:true,steps:[{key:'f2'}]});
  assertAccessible(plain,{focus:'Activity'});
  assert.match(plain.text,/Activity/);
  const small = await captureApp(post,{...options,steps:[...steps,{resize:[28,9]},{text:'n'},{key:'escape'}]});
  assert.equal(small.result.selected,1);
  for (const capture of [chosen,plain,small]) assertCleanCapture(capture);
});

test('post-freeze actions retain localized divider semantics and accessible overflow labels', () => {
  const locale = createLocale({locale:'es-MX',catalogs:kitCatalogs});
  const view = createView(), screen = new Screen(40,12);
  const commands = createCommands([{id:'doc.open',label:'Abrir documento',run(){}}]);
  view.draw(screen,h(RailPane,{id:'split',w:40,h:12,size:12,open:true,minMain:20,minRail:10,
    onResize(){},locale,children:[()=>'Texto',()=>h(ActionStrip,{id:'bar',commands,moreLabel:'Más',onMore(){}})]}));
  assert.ok(view.describe().some(item=>item.label.startsWith('Divisor, 27 columnas.')));
  assert.ok(view.describe().some(item=>item.label==='Más' && item.actions.includes('activate')));
  assert.match(screen.ch.join(''),/\[ Más \]/);
  view.dispose();
});

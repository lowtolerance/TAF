import test from 'node:test';
import assert from 'node:assert/strict';
import {createView,createElement as h,FocusScope,runView} from '@lowtolerance/taf';
import {jsx,jsxs} from '@lowtolerance/taf/jsx-runtime';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createReader,renderPlain} from '@lowtolerance/taf/ui/semantics';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';

function fixture(t,options) {
  const reader = createReader(options), screen = new Screen(80,25);
  let items;
  const view = createView({onSemantics:snapshot=>{ items=snapshot; }});
  t.after(()=>view.dispose());
  return {view,draw(tree) {
    view.draw(screen,tree);
    return {items,...reader(items)};
  }};
}

test('JSX snapshots report focus groups, inherited language and localized actions without raw IDs',async t=>{
  const terms = {group:'grupo',button:'botón',activate:'activar',disabled:'desactivado'};
  const {view,draw} = fixture(t,{translate:(key,language)=>language==='es-MX' ? terms[key] : undefined});
  function Toolbar() {
    return jsxs(FocusScope,{as:'row',id:'secret-scope',arrows:'horizontal',accessibleLabel:'Correo',children:[
      jsx('button',{id:'secret-id',accessibleLabel:'Leer',accessibleDescription:'Ver mensaje',children:'L'}),
      jsx('button',{disabled:true,language:'bad tag',children:'Mover'}),
      jsx('button',{language:'en',children:'Reply'}),
    ]});
  }
  const tree = jsx('column',{language:'ES-mx',children:jsx(Toolbar,{})});
  const first = draw(tree);
  assert.equal(first.announcement,'botón Leer Ver mensaje, Correo');
  assert.match(first.text,/> botón Leer Ver mensaje · activar/);
  assert.match(first.text,/botón Mover desactivado/);
  assert.deepEqual(first.items.map(item=>item.language),['es-MX','es-MX','es-MX','en']);
  assert.deepEqual(first.items.map(item=>item.focusOrder),[undefined,1,undefined,2]);
  assert.doesNotMatch(JSON.stringify(first),/secret/);
  assert.equal(draw(tree).announcement,'');
  await view.dispatch({name:'right'});
  assert.equal(draw(tree).announcement,'button Reply, Correo');
  assert.equal(first.items[1].focused,true);
  assert.ok(Object.isFrozen(first.items) && Object.isFrozen(first.items[1].actions));
});

test('modal reading order excludes the background and announces restored focus',async t=>{
  const {draw} = fixture(t);
  const tree = modal=>h('column',{language:'en-US',accessibleLabel:'Background'},
    h('button',{id:'open'},'Open'),
    modal && h('box',{modal:true,id:'dialog-id',title:'Choose'},
      h('button',{id:'cancel'},'Cancel')));
  assert.match(draw(tree(false)).announcement,/button Open/);
  const top = draw(tree(true));
  assert.deepEqual(top.items.map(i=>i.label),['Choose','Cancel']);
  assert.equal(top.items[0].modal,true);
  assert.equal(top.items[1].language,'en-US');
  assert.equal(top.announcement,'dialog Choose. button Cancel');
  assert.doesNotMatch(JSON.stringify(top),/Background|dialog-id|Open/);
  assert.equal(draw(tree(true)).announcement,'');
  assert.match(draw(tree(false)).announcement,/button Open/);
});

test('live messages are ephemeral and independent of focus, selection and decorative updates',async t=>{
  const {view,draw} = fixture(t);
  const frame = new Screen(3,1);
  const tree = (hint,msg) => h('column',{decorative:true},
    h('surface',{frame,decorative:true,describe:()=>assert.fail('read decorative surface')}),
    h('text',{decorative:true},'sparkles'),
    h('list',{accessibleLabel:'Posts',accessibleDescription:hint,items:['First','Second']}),
    h('status',{},'Online'), msg && h('status',{},msg));
  assert.equal(draw(tree('0:01')).announcement,'list Posts First 0:01. status Online');
  const update = draw(tree('0:02'));
  assert.match(update.text,/First 0:02/);
  assert.doesNotMatch(update.text,/sparkles/);
  assert.equal(update.announcement,'');
  await view.dispatch({name:'down'});
  assert.equal(draw(tree('0:03')).announcement,'list Posts Second 0:03');
  assert.equal(draw(tree('0:04','Saved')).announcement,'status Saved');
  assert.equal(draw(tree('0:05','Saved')).announcement,'');
  assert.equal(draw(tree('0:06')).announcement,'');
  assert.equal(draw(tree('0:07','Saved')).announcement,'status Saved');
});

test('automatic snapshots and reader text suppress edits, masked validators and duplicate errors',async t=>{
  const {draw,view} = fixture(t);
  const tree = h('form',{messages:{protectedError:'Try again'}},
    h('input',{name:'hidden-name',password:true,required:true,accessibleLabel:'PIN',
      defaultValue:'private-pin',validate:value=>'Invalid '+value}),
    h('formError'),h('formError',{name:'hidden-name'}),
    h('input',{defaultValue:'private-subject',accessibleLabel:'Subject'}),
    h('editor',{value:'private-draft',accessibleLabel:'Draft'}));
  const first = draw(tree);
  assert.match(first.text,/PIN protected required/);
  assert.doesNotMatch(JSON.stringify(first),/private|hidden-name/);
  assert.match(renderPlain(view.describe()),/private-subject/);
  assert.doesNotMatch(JSON.stringify(createReader()(view.describe())),/private/);
  await view.dispatch({name:'enter'});
  const failed = draw(tree);
  assert.equal(failed.items[0].invalid,true);
  assert.equal(failed.announcement,'input PIN protected required invalid. error PIN Try again');
  assert.doesNotMatch(JSON.stringify(failed),/private|hidden-name/);
  assert.equal(draw(tree).announcement,'');
});

test('readers isolate state and bound long output, retaining the focused control and live status',t=>{
  const {draw} = fixture(t,{translate:key=>key==='button' ? 'button\x1b' : undefined});
  const long = 'A'.repeat(1000);
  const tree = [...Array.from({length:400},()=>h('text',{},long)),
    h('button',{accessibleDescription:'\x07\u202e'+long},'Last'),
    h('status',{},'Done\x1b')];
  const {items,text,announcement} = draw(tree);
  assert.equal(items.length,256);
  assert.ok(items.every(i=>i.label.length<=512));
  assert.equal(items.at(-2).focused,true);
  assert.ok(text.length<=8192 && announcement.length<=512);
  assert.match(text,/> button\? Last/);
  assert.match(announcement,/status Done\?/);
  assert.doesNotMatch(text+announcement,/[\x1b\x07\u202e]/);
  assert.equal(draw(tree).announcement,'');
  assert.match(createReader()(items).announcement,/button Last/);
});

test('snapshot paragraphs preserve word boundaries while legacy direct reading stays literal',t=>{
  const {draw,view} = fixture(t);
  const tree = h('column',{},h('text',{},'Left\nRight\r\nCenter\x1b[2J'),
    h('button',{accessibleDescription:'One\nTwo'},'Read'));
  const {items,text,announcement} = draw(tree);
  assert.equal(items[0].label,'Left Right Center?[2J');
  assert.equal(text,'text Left Right Center?[2J\n> button Read One Two · activate');
  assert.equal(announcement,'button Read One Two');
  assert.equal(renderPlain(view.describe()),'text Left?Right??Center?[2J\n> button Read');
});

test('session and runView observers share one semantic read per draw without changing terminal input',async t=>{
  const local = [], host = [];
  const wire = new MemoryTransport({cells:true});
  const session = new TerminalSession(wire,{onSemantics:items=>host.push(items)});
  t.after(()=>session.close());
  let reads = 0;
  const frame = new Screen(2,1);
  const done = runApp(session,ui=>runView(ui,({exit})=>h('column',{},
    h('surface',{frame,describe:()=>{ reads++; return 'Map'; }}),
    h('checkbox',{},'Follow'),
    h('button',{onActivate:()=>exit('done')},'Quit')),{
    onSemantics:items=>local.push(items),
  }));
  wire.send({name:'tab'});
  wire.send({name:'enter'});
  assert.equal(await done,'done');
  assert.deepEqual(local.map(items=>items.find(i=>i.focused).label),['Follow','Quit']);
  assert.deepEqual(host,local);
  assert.equal(reads,2);
});

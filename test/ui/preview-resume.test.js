import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import {
  createElement as h, runView, Timeline, useEffect, useMemo, useReducer, useRef, useState,
} from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { createPreviewState } from '../../src/dev/preview-state.js';
import { presentation } from '../../src/session/presentation.js';

const previewState = {id:'example',version:1};
function launch(t,render,restore,options = {},dev = true) {
  const transport = new MemoryTransport({cells:true,capacity:128});
  const session = new TerminalSession(transport,{mouse:true});
  const preview = createPreviewState(restore);
  if (dev) presentation.get(session).preview = preview;
  const done = runApp(session,ui => {
    preview.root = ui;
    return runView(ui,ctx => render(ctx,ui),{previewState,...options});
  }).catch(e => e);
  t.after(() => session.close());
  return {
    preview, done, session,
    text:() => session.screen.ch.join(''),
    frame:() => transport.take().at(-1),
    async send(...keys) {
      for (const key of keys) transport.send(typeof key !== 'string' ? key :
        key.length === 1 ? {name:'char',ch:key} : {name:key});
      for (let i = 0; i < 64; i++) {
        await turn();
        if (session.reading && !session.queue.length) return;
      }
      assert.fail('Preview did not return to its input wait');
    },
  };
}

test('preserve keyed component state and focus, recreate other hooks and retire old dispatchers', async t => {
  const effects = [];
  const setters = [];
  function version(label,items,step) {
    function Counter({id}) {
      const [value,set] = useState(() => ({count:0}));
      const [score,add] = useReducer((n,m) => n+m*step,0);
      const name = useRef('ref-'+label);
      const memo = useMemo(() => 'memo-'+label,[]);
      useEffect(() => {
        setters.push(set);
        effects.push('mount '+label+id);
        return () => { effects.push('unmount '+label+id); };
      },[]);
      return h('button',{id,onActivate() { set({count:value.count+1}); add(1); }},
        id+' '+value.count+'/'+score+' '+name.current+' '+memo);
    }
    return () => h('column',{},items.map(id => h(Counter,{key:id,id})));
  }
  const old = launch(t,version('A',['x','y'],2));
  assert.equal(old.preview.canSave(),true);
  await old.send('tab','enter');
  const saved = old.preview.save();
  assert.equal(saved.focus.id,'y');
  assert.deepEqual(saved,old.preview.save());
  assert.doesNotMatch(JSON.stringify(saved),/ref-A|memo-A/);
  const next = launch(t,version('B',['y','x'],5),structuredClone(saved));
  assert.equal(next.preview.status,'preserved');
  assert.match(next.text(),/y 1\/2 ref-B memo-B/);
  assert.match(next.text(),/x 0\/0 ref-B memo-B/);
  assert.equal(next.preview.save().focus.id,'y');
  old.session.close();
  assert.ok(await old.done instanceof Disconnected);
  assert.equal(old.preview.save,undefined);
  setters[1]({count:99});
  await next.send('enter');
  assert.match(next.text(),/y 2\/7 ref-B memo-B/);
  assert.deepEqual(effects,['mount Ax','mount Ay','mount By','mount Bx','unmount Ay','unmount Ax']);
});

test('identified widgets restore drafts, cursor and scroll, controlled props still win', async t => {
  const render = (value,initialCursor) => () => h('column',{},
    h('list',{id:'choice',h:2,items:['One','Two','Three','Four']}),
    h('checkbox',{id:'flag'},'Active'),
    h('editor',{id:'notes',h:2,defaultValue:'first\nsecond\nthird',value,initialCursor}));
  const old = launch(t,render());
  await old.send('down','down','down','tab',' ','tab','!','left');
  const saved = old.preview.save();
  assert.equal(saved.focus.id,'notes');
  assert.deepEqual(saved.widgets[0].state,{sel:3,top:2});
  assert.equal(saved.widgets[1].state.checked,true);
  assert.equal(saved.widgets[2].state.top,1);
  const next = launch(t,render(undefined,{line:1,column:1}),saved);
  assert.equal(next.preview.status,'preserved');
  assert.deepEqual(next.preview.save(),saved);
  assert.deepEqual(next.frame().cursor,old.frame().cursor);
  await next.send('?');
  assert.match(next.text(),/third\?!/);
  assert.match(launch(t,render('updated'),saved).text(),/updated/);
});

test('same name in a different form, new types and path-only fields start fresh', async t => {
  const render = (id,type) => () => h('form',{id},h('column',{},
    h('input',{name:'username'}),h(type,{id:'note'}),h('input')));
  const old = launch(t,render('login','input'));
  await old.send('a','tab','b','tab','c');
  const saved = old.preview.save();
  assert.equal(saved.focus,null);
  assert.equal(saved.widgets.length,2);
  const next = launch(t,render('login','editor'),saved);
  assert.equal(next.preview.save().widgets[0].state.value,'a');
  assert.equal(next.preview.save().widgets[1].state.value,'');
  const other = launch(t,render('support','input'),saved);
  assert.equal(other.preview.status,'reset');
  assert.ok(other.preview.save().widgets.every(w => w.state.value === ''));
});

test('schema and key changes reset, incompatible hook order rejects without touching the running view', async t => {
  function Counter({changed}) {
    if (changed) useRef(0);
    const [n,set] = useState(0);
    return h('button',{onActivate:()=>set(n+1)},'Count '+n);
  }
  const render = () => h(Counter,{key:'one'});
  const old = launch(t,render);
  await old.send('enter');
  const saved = old.preview.save();
  for (const mode of [{id:'example',version:2},{id:'other',version:1},undefined]) {
    const next = launch(t,render,saved,{previewState:mode});
    assert.equal(next.preview.status,'reset');
    assert.match(next.text(),/Count 0/);
  }
  assert.equal(launch(t,()=>h(Counter,{key:'two'}),saved).preview.status,'reset');
  const bad = launch(t,()=>h(Counter,{changed:true,key:'one'}),saved);
  assert.match((await bad.done).message,/hook order changed/);
  assert.deepEqual(old.preview.save(),saved);
  const ordinary = launch(t,render,saved,{},false);
  assert.equal(ordinary.preview.save,undefined);
  assert.match(ordinary.text(),/Count 0/);
});

test('exclude password views even after unmount, reject oversized and non-JSON hook state', async t => {
  function Login() {
    const [visible,set] = useState(true);
    const [secret] = useState('controlled');
    return h('column',{},h('button',{onActivate:()=>set(false)},'Hide'),
      visible && h('input',{id:'pin',password:true,value:secret}));
  }
  const old = launch(t,()=>h(Login));
  assert.equal(old.preview.save(),undefined);
  await old.send('enter');
  assert.equal(old.preview.save(),undefined);
  const cycle = {};
  cycle.self = cycle;
  for (const x of ['é'.repeat(34000),cycle,()=>{},new Map(),{get value(){assert.fail('getter invoked');}}]) {
    function Unsafe() { useState(()=>x); return h('text',{},'OK'); }
    const app = launch(t,()=>h(Unsafe));
    assert.throws(()=>app.preview.save(),/Checkpoint|Expected/);
    assert.equal(app.preview.canSave(),true);
  }
});

test('pending invalidations and nested child views block capture even on unmarked roots', async t => {
  for (const enabled of [true,false]) {
    let update;
    function Parent({ui}) {
      const [n,set] = useState(0);
      update = set;
      return h('button',{id:'open',onActivate:()=>ui.push(child =>
        runView(child,({exit})=>h('button',{id:'close',onActivate:()=>exit()},'Child'),{previewState}))},'Open '+n);
    }
    const app = launch(t,(_,ui)=>h(Parent,{ui}),undefined,{previewState:enabled ? previewState : undefined});
    update(1);
    assert.equal(app.preview.canSave(),false);
    await turn();
    assert.equal(app.preview.canSave(),true);
    await app.send('enter');
    assert.match(app.text(),/Child/);
    assert.equal(app.preview.canSave(),false);
    assert.equal(app.preview.save(),undefined);
    await app.send('enter');
    assert.equal(app.preview.canSave(),true);
    assert.equal(app.preview.save()?.focus.id,enabled ? 'open' : undefined);
  }
});

test('held presses and playing transitions are not stable boundaries', async t => {
  const app = launch(t,()=>h('button',{id:'press'},'Press'),undefined,{pointer:true});
  const frame = app.frame();
  const event = {kind:'pointer',revision:frame.pointerRevision,button:0,deltaRows:0,
    col:frame.ch.indexOf('P'),row:0,ctrl:false,alt:false,shift:false};
  await app.send({...event,action:'press'});
  assert.equal(app.preview.canSave(),false);
  await app.send({...event,action:'release'});
  assert.equal(app.preview.canSave(),true);
  const spec = {id:'transition',tracks:[
    {target:'panel',transition:'wipe',durationMs:1000},
    {target:'panel',property:'fg',from:1,to:7,durationMs:2000},
  ]};
  let time = 0;
  const panel = h('surface',{id:'panel',frame:new Screen(3,1),outgoingFrame:new Screen(3,1)});
  const transition = launch(t,()=>h(Timeline,{spec},panel),undefined,{now:()=>time});
  assert.equal(transition.preview.canSave(),false);
  time = 1200;
  await transition.send('tab');
  assert.equal(transition.preview.canSave(),true);
});

test('table restores source selection and sort, rebuilding order and clamping after data shrinks', async t => {
  const rows = [['one',1],['two',2],['three',3],['four',4]];
  const render = data => () => h('table',{id:'scores',columns:['Name','Score'],rows:data,h:3});
  const old = launch(t,render(rows));
  await old.send('right',' ','down','down','down');
  const saved = old.preview.save();
  assert.deepEqual(saved.widgets[0].state,{sel:3,column:1,list:{top:2},sort:{column:1,direction:'asc'}});
  const next = launch(t,render(rows),saved);
  assert.deepEqual(next.preview.save(),saved);
  const short = launch(t,render(rows.slice(0,1)),saved);
  assert.equal(short.preview.save().widgets[0].state.sel,0);
});

test('reject malformed captures, leave the prior session and its data intact', async t => {
  function Draft() {
    const [state] = useState({value:1});
    return h('input',{id:'draft',defaultValue:'x'+state.value});
  }
  const render = () => h(Draft);
  const old = launch(t,render);
  const save = old.preview.save;
  const saved = save();
  const altered = structuredClone(saved);
  altered.tree[0][3][0][1].value = 100;
  altered.widgets[0].state.cursor = -1;
  assert.match((await launch(t,render,altered).done).message,/Invalid preview checkpoint/);
  altered.tree[0][0] = 0;
  assert.match((await launch(t,render,altered).done).message,/Invalid preview checkpoint/);
  assert.match((await launch(t,render,saved,{previewState:{id:'x',version:0}}).done).message,/previewState/);
  assert.deepEqual(save(),saved);
  old.session.close();
  await old.done;
  assert.equal(save(),undefined);
});

test('an initial child cannot consume the checkpoint of its future parent', async t => {
  const prior = launch(t,()=>h('input',{id:'draft'}));
  await prior.send('z');
  const preview = createPreviewState(prior.preview.save());
  const wire = new MemoryTransport({cells:true});
  const session = new TerminalSession(wire);
  t.after(()=>session.close());
  presentation.get(session).preview = preview;
  const done = runApp(session,async ui => {
    preview.root = ui;
    await ui.push(child => runView(child,({exit})=>h('input',{id:'draft',onActivate:()=>exit()}),{previewState}));
    await runView(ui,()=>h('input',{id:'draft'}),{previewState});
  }).catch(e=>e);
  assert.equal(preview.canSave(),false);
  assert.equal(preview.save(),undefined);
  assert.doesNotMatch(session.screen.ch.join(''),/z/);
  wire.send({name:'enter'});
  await turn();
  assert.equal(preview.canSave(),true);
  assert.equal(preview.status,'preserved');
  assert.match(session.screen.ch.join(''),/z/);
  session.close();
  assert.ok(await done instanceof Disconnected);
});

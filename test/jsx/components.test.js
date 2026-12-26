import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createElement as h, createView, runView, normalize, draw, Fragment,
  useState, useEffect, useReducer, useMemo, useRef, createContext, useContext,
} from '@lowtolerance/taf';
import { jsxDEV } from '@lowtolerance/taf/jsx-dev-runtime';
import { Screen } from '@lowtolerance/taf/term/screen';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';

test('keyed branches preserve local state and stable dispatch across reorder and resize', () => {
  const screen = new Screen(50,4);
  let wakes = 0, starts = 0;
  const view = createView({onInvalidate() { wakes++; }});
  const setters = new Map();
  function Count({name}) {
    const [count,set] = useState(() => { starts++; return 0; });
    setters.set(name,set);
    return h('text', {},name,'=',count,' ');
  }
  const show = keys => {
    screen.clear();
    view.draw(screen,h('row',null,keys.map(key => h(Fragment,{key},h(Count,{name:key})))));
    return screen.ch.join('').trim();
  };
  assert.equal(show(['x','y']),'x=0 y=0');
  const set = setters.get('x');
  set(0);
  assert.equal(wakes,0);
  set(n => n+1);
  set(n => n*2);
  assert.equal(wakes,1);
  screen.resize(30,5);
  assert.equal(show(['y','x']),'y=0 x=2');
  assert.equal(setters.get('x'),set);
  assert.equal(starts,2);
  assert.equal(show(['y']),'y=0');
  set(() => assert.fail('stale setter'));
  assert.equal(show(['x','y']),'x=0 y=0');
  assert.notEqual(setters.get('x'),set);
  assert.equal(starts,3);
  assert.throws(() => show(['x','x']),/Duplicate JSX key/);
  assert.equal(show(['x','y']),'x=0 y=0');
  assert.equal(starts,3);
  view.dispose();
});

test('key types and parent component identities never alias', () => {
  const view = createView(), screen = new Screen(32,4);
  let init = 0;
  function Serial() {
    const [value] = useState(() => ++init);
    return h('text', {}, value);
  }
  const branch = () => [1,'1','1/2',null].map(key => h(Serial,{key}));
  function Parent() { return branch(); }
  function Other() { return branch(); }
  for (const [type,n] of [[Parent,4],[Parent,4],[Other,8]]) {
    view.draw(screen,h(type,{key:0}));
    assert.equal(init,n);
  }
  view.dispose();
});

test('reducers use current props, refs persist and memo deps use Object.is', () => {
  const view = createView(), screen = new Screen();
  let inits = 0, computations = 0, send, ref;
  function Tally({increment}) {
    const [count,dispatch] = useReducer((n,delta) => n+delta*increment, 1,
      value => { inits++; return value+1; });
    const saved = useRef('initial');
    const label = useMemo(() => { computations++; return 'count '+count; },[count,NaN]);
    if (ref) assert.equal(saved,ref);
    if (send) assert.equal(send,dispatch);
    ref = saved;
    send = dispatch;
    return label;
  }
  const render = increment => view.draw(screen,h(Tally,{increment}));
  render(1);
  ref.current = 'retained';
  render(3);
  assert.equal(computations,1);
  send(2);
  render(1);
  assert.match(screen.ch.join(''),/^count 8/);
  assert.equal(inits,1);
  assert.equal(computations,2);
  assert.equal(ref.current,'retained');
  view.dispose();
  send(4);
});

test('nested providers shadow, unwind, and stay private during reentrant draws', () => {
  const Label = createContext('default');
  const left = createView(), right = createView();
  const screen = new Screen(), other = new Screen();
  function Value() { return h('text',{},useContext(Label) ?? '-'); }
  function Wrapper({children}) {
    const before = useContext(Label);
    right.draw(other,h(Value));
    assert.equal(useContext(Label),before);
    return [h(Value),children,h(Value)];
  }
  left.draw(screen, h('row',{},h(Value),
    h(Label.Provider,{value:'a'}, h(Wrapper,{},h(Label.Provider,{value:undefined},h(Value)))), h(Value)));
  assert.match(screen.ch.join(''),/^defaulta-adefault/);
  assert.match(other.ch.join(''),/^default/);
  assert.throws(() => useContext(Label),/function component/);
  assert.throws(() => normalize(h(Value)),/function component/);
  assert.throws(() => draw(other,h(Value)),/function component/);
  left.dispose();
  right.dispose();
});

test('effects commit after paint and clean up exactly once before replacement or disposal', () => {
  const view = createView({pointer:true}), screen = new Screen();
  const log = [];
  function Parent({id,bad}) {
    useEffect(() => {
      log.push('mount '+id+' '+screen.ch[0]);
      return () => log.push('stop '+id);
    }, [id]);
    return [h('text',{id:'first'},id), h(Child), bad && h('text',{id:'first'})];
  }
  function Child() {
    useEffect(() => {
      log.push('child');
      return () => log.push('stop child');
    }, []);
    return null;
  }
  const render = (id,bad) => view.draw(screen,h(Parent,{id,bad}));
  render('A');
  render('A');
  assert.throws(() => render('B',true),/Duplicate view id/);
  assert.deepEqual(log,['mount A A','child']);
  render('B');
  view.draw(screen,null);
  assert.deepEqual(log,['mount A A','child','stop A','mount B B','stop child','stop B']);
  render('C');
  view.dispose();
  view.dispose();
  assert.deepEqual(log.slice(-4), ['mount C C','child','stop child','stop C']);
  assert.throws(() => render('A'),/disposed/);
  assert.deepEqual(view.inspect(),{components:[],focusIndex:-1,focusCount:0});
});

test('invalid hooks fail at the source and a rejected frame leaves prior slots intact', () => {
  const screen = new Screen(), view = createView();
  function Conditional({mode}) {
    const [value,set] = useState(5);
    if (mode === 'write') set(3);
    if (mode === 'extra') useMemo(() => 0,[]);
    if (mode === 'ref') useRef(1);
    if (mode !== 'skip') useEffect(() => {},[]);
    return String(value);
  }
  const show = mode => view.draw(screen,jsxDEV(Conditional,{mode},'a',false,
    {fileName:'test.jsx',lineNumber:3,columnNumber:9}));
  show('ok');
  for (const mode of ['extra','ref','skip'])
    assert.throws(() => show(mode),/Conditional: hook order changed.*test.jsx:3:9/);
  assert.throws(() => show('write'),/while rendering/);
  show('ok');
  assert.equal(screen.ch[0],'5');
  view.dispose();
});

test('inspection snapshots omit user values, callbacks, ids and arbitrary source fields', () => {
  const screen = new Screen(), snapshots = [];
  const view = createView({onInspect:s => snapshots.push(s)});
  function Form() {
    const [value] = useState('never-show-this');
    return h('input',{id:'user-secret',password:true,value});
  }
  view.draw(screen,jsxDEV(Form,{username:'secret'},'private-key',false,
    {fileName:'form.jsx',lineNumber:5,columnNumber:4,extra:'private'}));
  assert.deepEqual(snapshots,[{components:[{name:'Form',depth:0,hooks:['useState'],
    source:{fileName:'form.jsx',lineNumber:5,columnNumber:4}}],focusIndex:0,focusCount:1}]);
  snapshots[0].components[0].hooks.push('mutated');
  assert.deepEqual(view.inspect().components[0].hooks,['useState']);
  view.dispose();
});

test('initial focus and external updates request one redraw without replacing the pending key read', async t => {
  const wire = new MemoryTransport({cells:true});
  const session = new TerminalSession(wire);
  t.after(() => session.close());
  let setter, draws = 0, cleanups = 0;
  function Action({exit}) {
    const [value,set] = useState(0);
    setter = set;
    useEffect(() => () => { cleanups++; },[]);
    return h('button',{onFocus:() => set(1),onActivate:() => exit(value)},String(value));
  }
  const done = runApp(session,ui => runView(ui,({exit}) => h(Action,{exit}),{onFrame() {draws++;}}));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(draws,2);
  assert.equal(session.reading,true);
  assert.match(wire.take().at(-1).ch.join(''),/\[ 1 \]/);
  setter(2);
  setter(n => n+3);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(draws,3);
  assert.equal(session.reading,true);
  wire.send({name:'enter'});
  assert.equal(await done,5);
  assert.equal(session.reading,false);
  assert.equal(cleanups,1);
  setter(() => assert.fail('retired setter'));
});

test('reuseTree cannot skip component state between ordered, coalesced keys', async t => {
  const wire = new MemoryTransport({cells:true});
  const session = new TerminalSession(wire);
  t.after(() => session.close());
  const seen = [];
  function Add() {
    const [n,set] = useState(0);
    return h('button',{onActivate() { seen.push(n); set(n+1); }},n);
  }
  const tree = h(Add);
  const done = runApp(session, ui => runView(ui,()=>tree,{
    coalesceFrames:true, reuseTree:true, onKey:(_,{exit})=>exit(),
  }));
  for (let i=0;i<40;i++) wire.send({name:'enter'});
  wire.send({name:'escape'});
  await done;
  assert.deepEqual(seen,Array.from({length:40},(_,i)=>i));
});

test('runView releases every effect on disconnect, effect setup failure or render failure', async t => {
  for (const reason of ['disconnect','setup','redraw']) {
    const wire = new MemoryTransport({cells:true});
    const session = new TerminalSession(wire);
    t.after(() => session.close());
    const log = [];
    function Owner() {
      const [n,set] = useState(0);
      useEffect(() => () => { log.push('clean'); },[]);
      useEffect(() => {
        if (reason === 'setup') throw Error('setup');
        if (reason === 'redraw') set(1);
      },[]);
      if (n) throw Error('redraw');
      return 'ok';
    }
    const done = runApp(session,ui => runView(ui,()=>h(Owner)));
    if (reason === 'disconnect') wire.close();
    await assert.rejects(done,reason === 'disconnect' ? Disconnected : new RegExp(reason));
    assert.equal(session.reading,false);
    assert.deepEqual(log,['clean']);
  }
});

test('a bad cleanup does not strand other resources and asynchronous effects are rejected', () => {
  const view = createView(), screen = new Screen();
  let calls = 0;
  function Broken() {
    useEffect(() => () => { calls++; },[]);
    useEffect(() => () => { throw Error('broken'); },[]);
    return null;
  }
  view.draw(screen,h(Broken));
  assert.throws(() => view.dispose(), /broken/);
  view.dispose();
  assert.equal(calls,1);
  const other = createView();
  function Async() {
    useEffect(async () => { throw Error('rejected'); },[]);
    return null;
  }
  assert.throws(() => other.draw(screen,h(Async)),/synchronous/);
  other.dispose();
});

test('failed mounts cannot leave new controls, effects or modal focus in the dispatch path', async () => {
  const view = createView({pointer:true}), screen = new Screen();
  let calls = 0;
  function Good() {
    return h('button',{id:'old',onActivate() {calls++;}},'safe');
  }
  function Bad() {
    useEffect(() => { throw Error('should never mount'); },[]);
    return h('column',{modal:true,id:'modal'},
      h('button',{id:'bad',onFocus() {throw Error('reject');},
        onActivate() {assert.fail('rejected handler');}}, 'bad'));
  }
  view.draw(screen,h(Good));
  assert.throws(() => view.draw(screen,h(Bad)), /reject/);
  assert.equal(view.focused,'old');
  assert.equal(view.inspect().components[0].name,'Good');
  assert.equal(view.focus('bad'),false);
  await view.dispatch({name:'enter'});
  assert.equal(calls,1);
  view.dispose();
});

test('memo and initializer callbacks cannot schedule render-phase updates or consume slots', () => {
  const view = createView(), screen = new Screen();
  function Example({write}) {
    const [n,set] = useState(0);
    return useMemo(() => write ? set(n+1) : n);
  }
  view.draw(screen,h(Example,{write:false}));
  assert.throws(() => view.draw(screen,h(Example,{write:true})),/while rendering/);
  function Recursive() { useState(() => useRef(0)); }
  assert.throws(() => view.draw(screen,h(Recursive)),/function component/);
  view.dispose();
});

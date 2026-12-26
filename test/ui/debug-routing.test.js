import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h,runView,useEffect,useMemo,useReducer,useState} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {captureApp} from '@lowtolerance/taf/testing';

async function inspect(render,steps=[],options={}) {
  const result = await captureApp(ui=>runView(ui,ctx=>render(ctx,ui),options),
    {profile:'web',cols:18,rows:4,steps,debug:true});
  return result.debug;
}

function routes(report,step) {
  return report.events.filter(event=>event.kind==='route' && (step===undefined || event.step===step));
}

test('capture, bubble, cancellation and widget delivery follow the active component and focus order',async ()=>{
  function Entry() {
    const [value,set] = useState(0);
    useEffect(()=>()=>{},[]);
    return h('button',{id:'private-entry',onKey(){},onActivate:()=>set(value+1)},'private label');
  }
  function Panel() {
    return h('column',{onKeyCapture(event) {
      if (event.key.name==='up') { event.preventDefault(); event.stopPropagation(); }
    },onKey(){}},h(Entry),h('checkbox',{id:'private-control'},'check'));
  }
  const report = await inspect(()=>h(Panel),[
    {key:'enter'},{key:'up'},{key:'tab'},{key:'space'},{resize:[28,5]},
  ],{debugValues:{Entry:{state:[0]}}});
  assert.deepEqual(routes(report,1).map(e=>[e.phase,e.name]),[
    ['input','Entry'],['capture','Panel'],['bubble','Entry'],['bubble','Panel'],
    ['activate','Entry'],['handled',undefined],
  ]);
  assert.deepEqual(routes(report,2).map(e=>e.phase),['input','capture','prevent','handled']);
  const blocked = routes(report,2)[2];
  assert.ok(blocked.stopped && blocked.prevented && blocked.component===0);
  assert.deepEqual(routes(report,3).filter(e=>['blur','focus'].includes(e.phase))
    .map(e=>[e.phase,e.name,e.focus]),[['blur','Entry',0],['focus','Panel',1]]);
  assert.ok(routes(report,4).some(e=>e.phase==='change' && e.node==='checkbox'));
  assert.deepEqual(routes(report,5).map(e=>e.phase),['input','resize','handled']);
  assert.equal(report.focus,1);
  assert.equal(report.effects,1);
  assert.deepEqual(report.events.filter(e=>e.kind==='effect').map(e=>e.phase),['setup','cleanup']);
  assert.deepEqual(report.components[1],{index:1,name:'Entry',x:0,y:0,w:28,h:1,state:{0:1}});
  assert.doesNotMatch(JSON.stringify(report),/private/);
});

test('only explicitly selected own scalar data is inspected and public inspection stays unchanged',async ()=>{
  const props = Object.assign(Object.create({inherited:12}),{roomy:true,nan:NaN,title:'private'});
  Object.defineProperty(props,'lazy',{get(){assert.fail('inspector invoked a getter');}});
  const names = ['roomy','nan','title','inherited','lazy'];
  Object.defineProperty(names,5,{get(){assert.fail('inspector invoked a selector getter');}});
  function Card() {
    useState(0);
    useState('private');
    useMemo(()=>42,[]);
    useReducer(value=>!value,false);
    useState(185);
    return h('text',null,'private');
  }
  let snapshot;
  const options = {onInspect:value=>snapshot=value};
  const plain = await inspect(()=>({type:Card,props}),[],options);
  assert.equal(plain.components[0].props,undefined);
  assert.equal(plain.components[0].state,undefined);
  const expected = snapshot;
  const guarded = {get debugValues(){assert.fail('inspector invoked the option getter');}};
  await inspect(()=>({type:Card,props}),[],guarded);
  await captureApp(ui=>runView(ui,()=>({type:Card,props}),guarded));
  const report = await inspect(()=>({type:Card,props}),[],{
    ...options,debugValues:{Card:{props:names,state:[0,1,2,3,-1,1e10]}},
  });
  assert.deepEqual(snapshot,expected);
  assert.deepEqual(report.components[0].props,{roomy:true});
  assert.deepEqual(report.components[0].state,{0:0,3:false});
  assert.doesNotMatch(JSON.stringify(report),/private/);
});

test('password fields disable scalar inspection even after unmount',async ()=>{
  function Login() {
    const [shown,set] = useState(true);
    return shown ? h('input',{password:true,onActivate:()=>set(false)}) : h('text',null,'done');
  }
  const options = {debugValues:{Login:{props:['roomy'],state:[0]}}};
  for (const steps of [[],[{key:'enter'}]]) {
    const report = await inspect(()=>h(Login,{roomy:true}),steps,options);
    assert.equal(report.focus,steps.length ? -1 : 0);
    assert.equal(report.components[0].props,undefined);
    assert.equal(report.components[0].state,undefined);
  }
});

test('clipped unions include transparent descendants and excess owners never alias an inspected row',async ()=>{
  function Short() { return h('text',{x:-3,y:-1,w:9,h:3},'sample'); }
  function Wrapper() { return [h(Short),h('text',{x:11,y:2,w:12,h:3},'sample')]; }
  const clipped = await inspect(()=>h(Wrapper));
  assert.deepEqual(clipped.components,[
    {index:0,name:'Wrapper',x:0,y:0,w:18,h:4},
    {index:1,name:'Short',x:0,y:0,w:6,h:2},
  ]);
  function Item({last}) { return last ? h('button',null,'last') : null; }
  const many = await inspect(()=>Array.from({length:33},(_,i)=>h(Item,{key:i,last:i===32})),[{key:'enter'}]);
  assert.equal(many.components.length,32);
  assert.ok(many.components.every((c,i)=>c.index===i && c.x===undefined));
  const activation = routes(many).find(e=>e.phase==='activate');
  assert.equal(activation.component,undefined);
  assert.equal(activation.name,undefined);
});

test('a retained keyed control is attributed to its current index after a reorder',async ()=>{
  function Choice({id,swap}) {
    const [count,set] = useState(0);
    return h('button',{id,onActivate() { set(count+1); swap(); }},id);
  }
  let choices = ['left','right'];
  const report = await inspect(()=>h('column',null,choices.map(id=>h(Choice,{
    id,key:id,swap() { choices = ['right','left']; },
  }))),[{key:'enter'},{key:'enter'}],{debugValues:{Choice:{state:[0]}}});
  assert.deepEqual(routes(report).filter(e=>e.phase==='activate').map(e=>e.component),[0,1]);
  assert.deepEqual(report.components.map(c=>c.state[0]),[0,2]);
  assert.equal(report.focus,1);
});

test('responsive surface pointer targets, real fallback handlers and forced focus have distinct routes',async ()=>{
  let clicks = 0;
  const frame = new Screen(4,1);
  function Pad() { return h('surface',{frame,onPointer:()=>{ clicks++; }}); }
  const report = await inspect(()=>h('column',null,
    h('container',{h:1},()=>h(Pad)),
    h('button',{id:'first'},'first'),h('button',{id:'second'},'second')),
  [{tap:[1,0]},{key:'Ω'}],{pointer:true,onKey(event,ctx) { ctx.focus('second'); event.preventDefault(); }});
  assert.equal(clicks,1);
  assert.deepEqual(routes(report,1).filter(e=>e.phase==='pointer').map(e=>[e.name,e.node]),
    [['Pad','surface'],['Pad','surface']]);
  assert.deepEqual(routes(report,2).map(e=>e.phase),['input','root','blur','focus','prevent','handled']);
  assert.equal(routes(report,2)[0].input,'text');
  assert.doesNotMatch(JSON.stringify(report),/Ω|first|second/);
  const plain = await inspect(()=>h('text',null,'hello'),[{key:'x'}]);
  assert.deepEqual(routes(plain).map(e=>e.phase),['input','unhandled']);
});

test('handler failures preserve route evidence without forwarding error messages or typed characters',async ()=>{
  await assert.rejects(inspect(()=>h('button',{onKey(){throw Error('private reason');}},'x'),
    [{key:'Ω'}]),error=>{
    assert.deepEqual(routes(error.debug).map(e=>e.phase),['input','bubble','error']);
    assert.doesNotMatch(JSON.stringify(error.debug),/Ω|private reason/);
    return true;
  });
});

test('scroll and submit identify the operating container without recording form fields',async ()=>{
  function Field() { return h('input',{name:'private-field'}); }
  function Form() { return h('form',{onScroll:()=>true,onSubmit(){}},h(Field)); }
  const report = await inspect(()=>h(Form),[{key:'down'},{key:'enter'}]);
  assert.deepEqual(routes(report).filter(e=>e.name).map(e=>[e.phase,e.name]),
    [['input','Field'],['scroll','Form'],['input','Field'],['form','Form']]);
  assert.doesNotMatch(JSON.stringify(report),/private-field/);
});

test('nested applications reuse local indices and restore the parent view',async ()=>{
  function Child({exit}) { return h('button',{onActivate:()=>exit()},'close'); }
  function Parent({ui}) {
    return h('button',{onActivate:()=>ui.push(child=>runView(child,ctx=>h(Child,{exit:ctx.exit})))},'open');
  }
  const report = await inspect((ctx,ui)=>h(Parent,{ui}),[{key:'enter'},{key:'enter'}]);
  assert.deepEqual(routes(report).filter(e=>e.phase==='activate').map(e=>[e.component,e.name]),
    [[0,'Parent'],[0,'Child']]);
  assert.equal(report.components[0].name,'Parent');
});

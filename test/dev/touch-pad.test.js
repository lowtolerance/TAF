import assert from 'node:assert/strict';
import test from 'node:test';
import {touchPadStyle} from '@lowtolerance/taf/web';
import {actionKeys} from '../../src/dev/web/responsive.js';
import {touchPadConfig,renderTouchPad,bindTouchPad} from '../../src/dev/web/touch-pad.js';

const jump={key:'z',label:'Jump'}, strike={key:'x',label:'Strike'}, pause={key:'escape',label:'Pause'};
const layout={buttons:[jump,strike],system:[pause]};
test('a whole pad is validated as bounded data with distinct keys',()=>{
  assert.deepEqual(touchPadConfig(layout),layout);
  assert.deepEqual(touchPadConfig({buttons:[{...jump,html:'ignored'}]}),{buttons:[jump],system:[]});
  for (const spec of [false,{},[],{buttons:[]},{buttons:[jump,jump]},{buttons:[{key:'up',label:'Jump'}]},
    {buttons:[{key:'ctrl-c',label:'No'}]},{buttons:[{key:'x',label:'\x1b'}]},
    {buttons:[jump,strike,pause,{key:'a',label:'1'},{key:'b',label:'2'}]},
    {buttons:[jump],system:[jump]},{buttons:[jump],system:[pause,strike,{key:'enter',label:'Go'}]},
    {get buttons(){throw Error('Getter executed');}},{buttons:[jump],get system(){throw Error('Getter executed');}}])
    assert.equal(touchPadConfig(spec),undefined);
});

class Node extends EventTarget {
  ownerDocument={createElement:()=>new Node()};
  dataset={};
  children=[];
  attrs={};
  left=0;
  top=0;
  width=100;
  height=100;
  setAttribute(name,value){this.attrs[name]=value;}
  append(child){this.children.push(child);}
  replaceChildren(...nodes){this.children=nodes;}
  setPointerCapture(id){this.captured=id;}
  getBoundingClientRect(){return this;}
  fire(type,pointerId=1,clientX=50,clientY=50,extra={}){
    this.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{
      button:0,pointerId,pointerType:'touch',clientX,clientY,...extra,
    }));
  }
}

function setup() {
  const row=new Node(), signal=new AbortController();
  const groups=renderTouchPad(row,touchPadConfig(layout));
  const [pad,buttons,system]=groups;
  buttons.children[1].left=100;
  let revision=1;
  const events=[],visible=()=>({actionRevision:revision}),send=m=>events.push(...m.keys);
  const physical=actionKeys(visible,send);
  const bound=bindTouchPad(groups,physical,visible,send,()=>{},signal.signal);
  const held=()=>groups.flatMap(g=>g.children.filter(b=>b.dataset.held).map(b=>b.dataset.tafKey));
  return {row,pad,buttons,system,held,events,physical,signal,bound,revision:r=>{revision=r;}};
}

test('a captured thumb can slide from neutral through all eight directions without re-pressing an unchanged axis',()=>{
  const {pad,held,events}=setup();
  pad.fire('pointerdown',7,52,54);
  assert.equal(pad.captured,7);
  assert.deepEqual(held(),[]);
  for(const [x,y,keys] of [[90,50,['right']],[90,10,['right','up']],[50,10,['up']],
    [10,10,['left','up']],[10,50,['left']],[10,90,['down','left']],[50,90,['down']],
    [90,90,['down','right']],[50,50,[]]]) {
    pad.fire('pointermove',7,x,y);
    assert.deepEqual(held().sort(),keys);
  }
  assert.deepEqual(events.slice(0,3).map(e=>[e.name,e.phase]),[['right','press'],['up','press'],['right','release']]);
  assert.equal(events.length,10);
  pad.fire('pointerup',7);
  pad.fire('pointermove',7,90,10);
  assert.equal(events.length,10);
});

test('diagonals, action chords, sliding across buttons, duplicate holders and independent cancellation',()=>{
  const {pad,buttons,events,held,physical}=setup();
  pad.fire('pointerdown',1,90,10);
  buttons.fire('pointerdown',2);
  buttons.fire('pointerdown',3);
  assert.deepEqual(held(),['up','right','z']);
  assert.equal(events.length,3);
  buttons.fire('pointermove',2,150,50);
  assert.deepEqual(held(),['up','right','z','x']);
  buttons.fire('pointercancel',3);
  buttons.fire('lostpointercapture',3);
  assert.deepEqual(held(),['up','right','x']);
  physical.down({code:'KeyX'},{name:'char',ch:'x'});
  buttons.fire('pointerup',2);
  assert.equal(events.at(-1).phase,'press');
  physical.up({code:'KeyX'});
  assert.equal(events.at(-1).phase,'release');
  pad.fire('lostpointercapture',1);
  assert.deepEqual(held(),[]);
  assert.deepEqual(events.filter(e=>e.phase==='release').map(k=>k.ch??k.name),['z','x','right','up']);
});

test('keyboard and assistive button activation send taps, independent of pointer input',()=>{
  const {row,pad,buttons,system,events}=setup();
  assert.deepEqual(row.children.map(node=>node.dataset.taf),['dpad','actions','system']);
  assert.equal(pad.children[0].attrs['aria-label'],'up');
  assert.equal(buttons.children[0].textContent,'Jump');
  assert.equal(buttons.children[0].type,'button');
  buttons.children[0].fire('click',2,50,50,{detail:0});
  assert.deepEqual(events,[]);
  buttons.children[0].fire('click',0,50,50,{detail:0,pointerType:''});
  system.fire('pointerdown');
  system.fire('pointerup');
  assert.deepEqual(events,[{name:'char',ch:'z'},{name:'escape'}]);
  assert.match(touchPadStyle,/orientation: landscape/);
});

test('cancel, action owner changes and teardown ignore stale pointer streams',()=>{
  const {events,held,pad,buttons,signal,physical,bound,revision}=setup();
  pad.fire('pointerdown',1,90,10);
  buttons.fire('pointerdown',2);
  bound.reset();
  physical.cancel();
  assert.deepEqual(held(),[]);
  pad.fire('pointermove',1,10,50);
  buttons.fire('pointerup',2);
  assert.equal(events.at(-1).phase,'cancel');
  pad.fire('pointerdown',3,90,50);
  revision(2);
  pad.fire('pointermove',3,10,50);
  assert.deepEqual(held(),[]);
  assert.equal(events.at(-1).actionRevision,1);
  signal.abort();
  buttons.fire('pointerdown',4);
  assert.deepEqual(held(),[]);
});

test('a fresh reader accepts the same key while a stale finger is still down',()=>{
  const {buttons,events,held,revision}=setup();
  buttons.fire('pointerdown',1);
  revision(2);
  buttons.fire('pointerdown',2);
  buttons.fire('pointerup',1);
  assert.deepEqual(held(),['z']);
  buttons.fire('pointerup',2);
  assert.deepEqual(events.map(e=>[e.actionRevision,e.phase]),[[1,'press'],[2,'press'],[2,'release']]);
});

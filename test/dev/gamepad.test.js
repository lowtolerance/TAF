import test from 'node:test';
import assert from 'node:assert/strict';
import {gamepadMap,bindGamepad} from '../../src/dev/web/gamepad.js';
import {actionKeys} from '../../src/dev/web/responsive.js';

function fixture(mapping=true){
  const window=new EventTarget(),document=new EventTarget(),canvas=new EventTarget();
  let next,revision=1;
  const pad={index:0,connected:true,mapping:'standard',axes:[0,0,0,0],buttons:[]};
  window.navigator={getGamepads:()=>[null,pad]};
  window.requestAnimationFrame=fn=>{next=fn;return 1;};
  window.cancelAnimationFrame=()=>{next=null;};
  document.defaultView=window;
  document.activeElement=canvas;
  canvas.ownerDocument=document;
  const events=[];
  const view=()=>({actionRevision:revision});
  const physical=actionKeys(view,m=>events.push(...m.keys));
  const binding=bindGamepad(canvas,mapping,physical,view);
  return {binding,events,pad,physical,window,canvas,document,
    poll(){assert.ok(next);next();},idle(){assert.ok(!next);},revision(n){revision=n;}};
}
test('standard controller uses dead zones, hysteresis, independent axes and shared key ownership',()=>{
  const {pad,events,poll,binding,physical}=fixture();
  pad.axes=[.1,-.6,.5,0];
  poll();
  assert.equal(binding.service.state.x,0);
  assert.equal(binding.service.state.rx,.5);
  assert.ok(Object.isFrozen(binding.service.state.buttons));
  pad.axes[1]=-.4;
  poll();
  assert.equal(events.length,1);
  physical.down({code:'ArrowUp'},{name:'up'});
  pad.axes[1]=-.2;
  poll();
  assert.ok(!events.some(e=>e.phase==='release'));
  physical.up({code:'ArrowUp'});
  assert.equal(events.at(-1).phase,'release');
  pad.buttons[0]={pressed:true};
  pad.buttons[7]={value:.67};
  poll();
  assert.equal(binding.service.state.rightTrigger,.67);
  assert.equal(events.at(-1).name,'enter');
  pad.connected=false;
  poll();
  assert.equal(binding.service.state,undefined);
  assert.equal(events.at(-1).phase,'release');
  binding.close();
});
test('custom bindings, hot swap, focus loss and teardown never carry a hold to the next reader',()=>{
  const {events,canvas,pad,poll,revision,binding,idle}=fixture({south:'z',east:'z'});
  pad.buttons=[{pressed:true},{pressed:true}];
  poll(); poll();
  assert.deepEqual(events,[{name:'char',ch:'z',phase:'press',actionRevision:1}]);
  revision(2);
  poll();
  assert.equal(events.length,1);
  pad.buttons=[];poll();
  pad.buttons=[{pressed:true}];poll();
  canvas.dispatchEvent(new Event('blur'));
  idle();
  assert.equal(events.at(-1).phase,'release');
  canvas.dispatchEvent(new Event('focus'));
  poll();
  assert.equal(events.length,3);
  binding.close();
  idle();
  canvas.dispatchEvent(new Event('focus'));
  idle();
});
test('disabled and invalid maps never poll, nonstandard controllers stay silent',()=>{
  for (const map of [false,{},[],{south:'ctrl+x'},{other:'left'},{south:'\x1b'}]){
    assert.equal(gamepadMap(map),undefined);
    fixture(map).idle();
  }
  const {pad,poll,events,binding}=fixture();
  pad.mapping='';
  pad.buttons=[{pressed:true}];poll();
  assert.deepEqual(events,[]);
  binding.close();
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {actionKeys,bindMouse,inputQueue} from '../../src/dev/web/responsive.js';
import {bindTouch,keyPad,rowKey,touchInput,touchKeys} from '../../src/dev/web/touch.js';
import {cleanInput} from '../../src/dev/server.js';

class Target extends EventTarget {
  dataset={};
  width=200;
  height=100;
  focus() {}
  setPointerCapture() {}
  getBoundingClientRect(){return {left:5,top:5,width:100,height:50};}
  fire(name,pointerId,clientX=20,clientY=10,extra={}) {
    const e=Object.assign(new Event(name,{cancelable:true}),{
      pointerType:'touch',pointerId,clientX,clientY,button:0,isPrimary:pointerId===1,...extra,
    });
    this.dispatchEvent(e);
  }
}

test('only bounded key rows and cell contacts cross the preview boundary',()=>{
  const one={label:'Jump',key:'space'};
  assert.deepEqual(touchKeys([{...one,untrusted:'discard'}]),[one]);
  for (const value of [null,{},[],Array(9).fill(one),[one,one],[{...one,key:'ctrl-c'}],
    [{...one,key:'cancel'}],[{...one,label:'  '}],[{...one,label:'a'.repeat(17)}],
    [{...one,label:'a\x1b'}],[{...one,label:'a\u202e'}],[null]]) assert.equal(touchKeys(value),undefined);
  assert.equal(touchKeys([{get key(){throw Error('Getter executed');},label:'No'}]),undefined);
  assert.deepEqual(rowKey('space'),{name:'char',ch:' '});
  assert.deepEqual(rowKey('backtab'),{name:'backtab',shift:true});
  const event={id:0,col:1,row:2,phase:'down'};
  assert.deepEqual(cleanInput({type:'touch',event:{...event,device:999}}),{type:'touch',event});
  for (const change of [{id:2},{id:-1},{phase:'press'},{row:80},{row:NaN},{col:240},{col:1.5}])
    assert.equal(cleanInput({type:'touch',event:{...event,...change}}),null);
});

test('a key row supports chords, individual cancellation and shared physical holds',()=>{
  const sent=[],send=message=>sent.push(...message.keys);
  let token=1;
  const physical=actionKeys(()=>({actionRevision:token}),send);
  const pad=keyPad(physical,send,()=>{});
  const left=new Target(),fire=new Target();
  pad.bind(left,rowKey('left')); pad.bind(fire,rowKey('space'));
  left.fire('pointerdown',1);
  fire.fire('pointerdown',2);
  left.fire('pointercancel',1);
  left.fire('lostpointercapture',1);
  assert.equal(fire.dataset.held,'true');
  fire.fire('pointerup',2);
  fire.fire('click',2,0,0,{detail:0});
  assert.deepEqual(sent.map(k=>[k.name,k.phase]),[
    ['left','press'],['char','press'],['left','release'],['char','release'],
  ]);
  physical.down({code:'ArrowLeft'},{name:'left'});
  left.fire('pointerdown',3);
  physical.up({code:'ArrowLeft'});
  assert.equal(sent.at(-1).phase,'press');
  left.fire('lostpointercapture',3);
  assert.equal(sent.at(-1).phase,'release');
  left.fire('pointerdown',4);
  token++;
  left.fire('pointerup',4);
  assert.equal(sent.at(-1).phase,'press');
  token=undefined;
  left.fire('pointerdown',5); left.fire('pointerup',5);
  fire.fire('click',6,0,0,{pointerType:'',detail:0});
  assert.deepEqual(sent.slice(-2),[{name:'left'},{name:'char',ch:' '}]);
});

test('two canvas contacts retain their slots, cancel independently and leave mouse intact',()=>{
  const canvas=new Target(),reports=[],mouse=[];
  const frame={cols:10,rows:5,multiTouch:true,pointerRevision:3};
  const touch=touchInput();
  const stop=touch.service.subscribe(e=>{assert.ok(Object.isFrozen(e));reports.push(e);});
  bindMouse(canvas,()=>frame,m=>mouse.push(m.event));
  const cancel=bindTouch(canvas,()=>frame,m=>touch.receive(m.event));
  canvas.fire('pointerdown',1);
  canvas.fire('pointerdown',2,104.9,54.9);
  canvas.fire('pointerdown',3);
  canvas.fire('pointermove',1,21,11);
  canvas.fire('pointermove',2,60,20);
  canvas.fire('pointercancel',1);
  canvas.fire('pointerdown',4,35,14);
  canvas.fire('pointerup',2,70,30);
  cancel(); cancel();
  assert.equal(mouse.length,0);
  assert.deepEqual(reports.map(e=>[e.id,e.phase,e.col,e.row]),[
    [0,'down',1,0],[1,'down',9,4],[1,'move',5,1],[0,'cancel',1,0],
    [0,'down',3,0],[1,'up',6,2],[0,'cancel',3,0],
  ]);
  stop();
  canvas.fire('pointerdown',5);
  canvas.fire('pointermove',5,200,20);
  assert.equal(reports.length,7);
  canvas.fire('pointerdown',1,18,22,{pointerType:'mouse'});
  canvas.fire('pointerup',1,18,22,{pointerType:'mouse'});
  frame.multiTouch=false;
  canvas.fire('pointerdown',1);
  canvas.fire('pointerup',1);
  assert.deepEqual(mouse.map(e=>e.action),['press','release','press','release']);
});

test('an untrusted sequence cannot create an orphaned move or duplicate a release',()=>{
  const input=touchInput(),events=[];
  input.service.subscribe(e=>events.push(e.phase));
  for(const phase of ['move','up','down','down','move','up','cancel','down'])
    input.receive({id:1,phase,col:2,row:3});
  input.close(); input.close();
  assert.deepEqual(events,['down','move','up','down','cancel']);
});

test('queued moves keep the latest cell before a release',async()=>{
  const gate=Promise.withResolvers(),events=[],session={};
  const input=inputQueue(()=>session,async(_,data)=>{events.push(data.event);await gate.promise;},assert.fail);
  const send=(id,phase,col)=>input({type:'touch',event:{id,phase,col,row:1}});
  send(0,'down',0);
  send(1,'down',1);
  for(let col=2;col<100;col++) send(col%2,'move',col);
  send(0,'up',100);
  send(1,'cancel',99);
  gate.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events.map(e=>e.col),[0,1,98,99,100,99]);
});

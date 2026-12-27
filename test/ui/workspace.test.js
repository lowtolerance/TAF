import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h,createView,createDataGrid,DataGrid,AppShell,SplitPane,TreeView,createTreeView} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import * as kit from '../../packages/kit/index.js';
import office from '../../examples/harbor-office/app.js';
import studio from '../../examples/studio/app.js';

const columns=[{key:'name',label:'Name',w:9},{key:'value',label:'Count',w:7,searchable:false}];
const rows=[{id:'c',name:'Cape',value:10},{id:'a',name:'Aster',value:23},{id:'b',name:'Bay',value:31}];
const create=()=>createDataGrid({columns,rows,rowKey:'id'});
test('Kit and core share the same workspace controls',()=>{
  assert.equal(kit.createTreeView,createTreeView);
  assert.equal(kit.TreeView,TreeView);
  assert.equal(kit.SplitPane,SplitPane);
});

test('filtered and sorted rows preserve source identity through replacements and empty results',async()=>{
  const grid=create(), screen=new Screen(35,6), view=createView();
  const calls=[];
  const draw=(query='')=>{
    screen.clear();
    view.draw(screen,h(DataGrid,{grid,id:'g',w:35,h:6,query,resizable:true,
      accessibleLabel:'Fleet',emptyText:'No vessels',onActivate:e=>{calls.push([e.id,e.index]);}}));
    return screen.ch.join('');
  };
  const key=(name,ch)=>view.dispatch({name,ch});
  draw();
  await key('char',' ');
  assert.match(draw(),/Aster.*Bay.*Cape/);
  await key('home'); draw(); await key('enter');
  assert.deepEqual(calls,[['a',1]]);
  grid.replace([...rows].reverse());
  assert.match(draw('bAY'),/Bay/);
  await key('enter');
  assert.deepEqual(calls.at(-1),['b',0]);
  assert.equal(grid.selectedKey,'b');
  assert.match(draw('31'),/No vessels/);
  await key('enter');
  assert.equal(calls.length,2);
  draw();
  assert.match(renderPlain(view.describe()),/Name Bay/);
  assert.throws(()=>grid.replace([rows[0],rows[0]]),/duplicate/);
  assert.equal(grid.selectedKey,'b');
  assert.throws(()=>grid.resize(1,301));
  const before=draw().indexOf('Count');
  await key('char','+');
  assert.equal(draw().indexOf('Count'),before+1);
  await key('char','-');
  assert.equal(draw().indexOf('Count'),before);
  view.dispose();
});

test('grid cancels stale pointer events when the same cells display new keys',async()=>{
  const grid=create(), view=createView({pointer:true}), screen=new Screen(30,6);
  const draw=()=>view.draw(screen,h(DataGrid,{id:'grid',grid,w:30,h:6}));
  draw();
  const revision=view.revision;
  const send=(action,rev)=>view.dispatchPointer({kind:'pointer',action,revision:rev,button:0,
    row:2,col:1,deltaRows:0,ctrl:false,alt:false,shift:false});
  await send('press',revision);
  grid.replace([rows[0],rows[2],rows[1]]);
  draw();
  assert.notEqual(view.revision,revision);
  await send('release',revision);
  assert.equal(grid.selectedKey,'c');
  await send('press',view.revision); await send('release',view.revision);
  assert.equal(grid.selectedKey,'b');
  view.dispose();
});

test('large grid reads visible cells and reuses one sort until replacement',async()=>{
  let reads=0;
  const data=Array.from({length:100000},(_,id)=>({id,get n(){reads++;return 100000-id;}}));
  const grid=createDataGrid({rowKey:'id',columns:[{key:'n',label:'Number'}],rows:data});
  const view=createView(), screen=new Screen(24,6);
  const draw=()=>view.draw(screen,h(DataGrid,{id:'g',grid,w:24,h:6}));
  draw(); assert.ok(reads<20);
  await view.dispatch({name:'char',ch:' '}); draw();
  assert.ok(reads>=data.length);
  reads=0;
  await view.dispatch({name:'home'}); draw();
  assert.equal(grid.selectedKey,99999);
  assert.ok(reads<20);
  grid.replace(data); draw();
  assert.ok(reads>=data.length);
  view.dispose();
});

test('shell prioritizes content, skips hidden renderers and restores divider after resize',async()=>{
  const view=createView(), screen=new Screen(60,10);
  let sideWidth=16, calls=[];
  const pane=name=>({w,h:height})=>{calls.push([name,w,height]);return h('text',{},name);};
  function draw(w,height,showSidebar=false) {
    screen.resize(w,height); calls=[];
    view.draw(screen,h(AppShell,{id:'shell',w,h:height,sideWidth,showSidebar,header:'Top',footer:'End',
      onResize:n=>{sideWidth=n;},sidebar:pane('Nav')},pane('Main')));
  }
  draw(60,10); assert.deepEqual(calls,[['Nav',16,8],['Main',43,8]]);
  await view.dispatch({name:'right'});
  draw(24,1); assert.deepEqual(calls,[['Main',24,1]]);
  draw(24,2,true); assert.deepEqual(calls,[['Nav',24,1]]);
  draw(60,10); assert.equal(calls[0][1],17);
  view.dispose();
});

for (const profile of ['ansi','web']) test('Studio Harbor Office, '+profile,async()=>{
  async function show(app,cols,keys) {
    const report=await captureApp(app,{profile,cols,rows:15,inspect:true,reducedMotion:true,steps:keys.map(key=>({key}))});
    assertCleanCapture(report); assertAccessible(report);
    return report.text;
  }
  assert.match(await show(studio,80,['g','g','g','g','g']),/Harbor Office/);
  assert.match(await show(office,70,['right','down','tab','tab','o','s','enter','enter']),/Osprey 10 \/ Berth 23/);
  assert.match(await show(office,38,['f2','right','down','enter']),/North Pier/);
});

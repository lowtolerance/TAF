import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { examples, scaffold } from '../../src/dev/project.js';
import { cleanInput } from '../../src/dev/server.js';

test('project creation rejects missing or occupied destinations and unknown templates', t => {
  const dir = mkdtempSync(join(tmpdir(),'taf-existing-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'app.js'),'keep');
  assert.throws(() => scaffold(),/new directory/);
  assert.throws(() => scaffold(dir),/overwrite/);
  assert.throws(() => scaffold(join(dir,'child'),'unknown'),/basic/);
  assert.equal(readFileSync(join(dir,'app.js'),'utf8'),'keep');
});

test('preview accepts only bounded, normalized browser events', () => {
  const keys = [{name:'char',ch:'🌲'},{name:'backtab'},{name:'s',ctrl:true},{name:'f12'},
    {name:'char',ch:'j',alt:true},{name:'char',ch:'7',ctrl:true}];
  const data = {type:'keys',keys};
  assert.deepEqual(cleanInput({...data,keys:keys.map(k => ({...k,extra:'ignored'})),id:'ignored'}),data);
  for (const size of [[20,8],[180,60]]) {
    const resize = {type:'resize',cols:size[0],rows:size[1]};
    assert.deepEqual(cleanInput({...resize,extra:true}),resize);
  }
  for (const invalid of [null,{}, {type:'post'}, {type:'resize',cols:181,rows:24},
    {type:'resize',cols:32.5,rows:20},{type:'resize',cols:40,rows:7},
    {type:'keys',keys:[]},{type:'keys',keys:Array(129).fill({name:'enter'})}])
    assert.equal(cleanInput(invalid),null);
  for (const item of [null, {name:'resize'}, {name:'char',ch:'ab'}, {name:'char',ch:'\x1b'},
    {name:'char',ch:'\ud800'}, {name:'s'}, {name:'f13'}, {name:'ctrl-c'}])
    assert.equal(cleanInput({type:'keys',keys:[...keys,item]}),null);
});

function preview(t,app) {
  const worker = new Worker(new URL('../../src/dev/worker.js',import.meta.url),{
    workerData:{app,cols:80,rows:25},execArgv:[],
  });
  t.after(() => worker.terminate());
  return async (...messages) => {
    const result = once(worker,'message',{signal:AbortSignal.timeout(5000)});
    for (const message of messages) worker.postMessage(message);
    return (await result)[0];
  };
}

const drain = {type:'drain'};
const keys = (...names) => ({type:'keys',keys:names.map(name =>
  name.length === 1 ? {name:'char',ch:name} : {name})});

test('Horizon publishes colored cell snapshots, handles queued input and exits', async t => {
  const receive = preview(t,examples.find(app => app.name === 'Horizon'));
  const frame = await receive();
  assert.equal(frame.type,'frame');
  assert.equal(frame.ch.length,2000);
  assert.match(frame.ch.join(''),/Ember Lake/);
  assert.equal(frame.styles[0][0],0);
  assert.ok(frame.styles.some(([,fg,bg]) => fg >= 0x1000000 && bg >= 0x1000000));
  assert.equal(frame.cursor.visible,false);
  const updated = await receive(keys(' ','right'),{type:'resize',cols:72,rows:24},drain);
  assert.equal(updated.ch.length,72*24);
  assert.match(updated.ch.join(''),/PAUSED.*Blue Hour/);
  assert.deepEqual(await receive(keys('q')),{type:'exit'});
});

test('a named app can open a nested editor and return through the preview', async t => {
  const receive = preview(t,examples.find(app => app.name === 'Logbook'));
  assert.match((await receive()).ch.join(''),/SIGNAL LOGBOOK/);
  const form = await receive(keys('n'),drain);
  assert.match(form.ch.join(''),/NEW STATION/);
  assert.equal(form.cursor.visible,true);
  assert.match((await receive(keys('escape'),drain)).ch.join(''),/SIGNAL LOGBOOK/);
  assert.deepEqual(await receive(keys('escape')),{type:'exit'});
});

test('entry errors are visible to the preview without crashing the host', async t => {
  const receive = preview(t,{...examples[0],exportName:'missing'});
  const failure = await receive();
  assert.equal(failure.type,'failure');
  assert.match(failure.message,/exported as missing/);
});

test('preview normalizes clicks and paste without accepting uploads or file paths as keys',()=>{
  assert.deepEqual(cleanInput({type:'pointer',x:5,y:11,double:true,filename:'anything'}),
    {type:'pointer',x:5,y:11,double:true});
  assert.deepEqual(cleanInput({type:'paste',text:'select 1',path:'/example'}),{type:'paste',text:'select 1'});
  for (const value of [{type:'pointer',x:180,y:2},{type:'pointer',x:0,y:-1},
    {type:'paste',text:'x'.repeat(8193)},{type:'database',file:'somewhere.sqlite'}])
    assert.equal(cleanInput(value),null);
});

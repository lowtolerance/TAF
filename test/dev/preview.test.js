import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { createView, createElement as h, Container } from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';
import { examples, scaffold } from '../../src/dev/project.js';
import { cleanInput, startServer } from '../../src/dev/server.js';
import { formatInspection, inspectionReport } from '../../src/dev/inspect.js';

test('project creation rejects missing or occupied destinations and unknown templates', t => {
  const dir = mkdtempSync(join(tmpdir(),'taf-existing-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'app.js'),'keep');
  assert.throws(() => scaffold(),/new directory/);
  assert.throws(() => scaffold(dir),/overwrite/);
  assert.throws(() => scaffold(join(dir,'child'),'unknown'),/basic/);
  assert.equal(readFileSync(join(dir,'app.js'),'utf8'),'keep');
});

test('preview validates the requested initial size and offers the five qualification presets', async t => {
  for (const size of ['','40×14','120x80?','19x8','241x80','240x81','040x14','80x0',{}])
    await assert.rejects(startServer({apps:[],size,watch:false,port:0}),/--size/);
  const server = await startServer({apps:[],size:'75x21',watch:false,port:0});
  t.after(()=>server.close());
  assert.equal((await (await fetch(server.url+'/config')).json()).size,'75x21');
  const page = await (await fetch(server.url)).text();
  for (const size of ['40x14','80x25','132x43','160x50','240x80'])
    assert.ok(page.includes('<option value="'+size+'">'));
});

test('hot reload requires an explicit, watched loopback project',async () => {
  const project = process.cwd();
  const app = {entry:join(project,'src/app.tsx'),exportName:'default'};
  for (const options of [{apps:[]},{apps:[app,app]},{host:'0.0.0.0'},{watch:false},
    {apps:[{...app,exportName:'nested'}]},{apps:[{...app,entry:join(project,'dist/app.js')}]},
    {apps:[{...app,icon:'database'}]}]) {
    await assert.rejects(startServer({project,apps:[app],hot:true,port:0,...options}),/--hot/);
  }
});

test('staged startup drains loading screens while waiting for the first input read',async t => {
  const dir = mkdtempSync(join(tmpdir(),'taf-startup-'));
  const entry = join(dir,'index.mjs');
  writeFileSync(entry,`
    export default async function app(ui) {
      ui.screen.put(0,0,'Loading');
      ui.flush();
      await new Promise(resolve=>setTimeout(resolve,100));
      ui.screen.put(0,0,'Welcome');
      ui.flush();
      await ui.key();
    }
  `);
  const worker = new Worker(new URL('../../src/dev/worker.js',import.meta.url),{
    workerData:{hot:true,app:{entry,exportName:'default'},cols:40,rows:14},execArgv:[],
  });
  t.after(async()=>{await worker.terminate(); rmSync(dir,{recursive:true,force:true});});
  const frames = [];
  const signal = AbortSignal.timeout(15000);
  for (;;) {
    const [msg] = await once(worker,'message',{signal});
    if (msg.type==='prepared') break;
    assert.equal(msg.type,'frame',msg.message);
    frames.push(msg.ch.join('').trim());
  }
  assert.deepEqual(frames,['Loading','Welcome']);
});

test('preview accepts only bounded, normalized browser events', () => {
  const keys = [{name:'char',ch:'🌲'},{name:'backtab'},{name:'s',ctrl:true},{name:'f12'},
    {name:'char',ch:'j',alt:true},{name:'char',ch:'7',ctrl:true}];
  const data = {type:'keys',keys};
  assert.deepEqual(cleanInput({...data,keys:keys.map(k => ({...k,extra:'ignored'})),id:'ignored'}),data);
  for (const size of [[20,8],[40,14],[80,25],[132,43],[160,50],[180,60],[240,80]]) {
    const resize = {type:'resize',cols:size[0],rows:size[1]};
    assert.deepEqual(cleanInput({...resize,extra:true}),resize);
  }
  for (const invalid of [null,{}, {type:'post'}, {type:'resize',cols:241,rows:24},
    {type:'resize',cols:80,rows:81},{type:'resize',cols:32.5,rows:20},{type:'resize',cols:40,rows:7},
    {type:'keys',keys:[]},{type:'keys',keys:Array(129).fill({name:'enter'})}])
    assert.equal(cleanInput(invalid),null);
  for (const item of [null, {name:'resize'}, {name:'char',ch:'ab'}, {name:'char',ch:'\x1b'},
    {name:'char',ch:'\ud800'}, {name:'s'}, {name:'f13'}, {name:'ctrl-c'}])
    assert.equal(cleanInput({type:'keys',keys:[...keys,item]}),null);
});

function preview(t,app,inspect,reader=false,locale) {
  const worker = new Worker(new URL('../../src/dev/worker.js',import.meta.url),{
    workerData:{app,cols:80,rows:25,inspect,reader,locale},execArgv:[],
  });
  t.after(() => worker.terminate());
  return async (...messages) => {
    const result = once(worker,'message',{signal:AbortSignal.timeout(10000)});
    for (const message of messages) worker.postMessage(message);
    return (await result)[0];
  };
}

const drain = {type:'drain'};
const keys = (...names) => ({type:'keys',keys:names.map(name =>
  name.length === 1 ? {name:'char',ch:name} : {name})});

test('the inspector limits metadata and omits app data and absolute paths', () => {
  const component = {name:'Field', depth:2, props:{private:'private'}, id:'private-id',
    hooks:['useRef','private',...Array(20).fill('useState')],
    source:{fileName:'C:\\private\\entry.tsx',lineNumber:3,columnNumber:8}};
  const report = inspectionReport({components:[
    {...component,name:'\x1b[2Jprivate',source:{...component.source,fileName:'/private/bad\nfile.jsx'}},
    ...Array(40).fill(component),
  ],focusIndex:-1,focusCount:0});
  assert.equal(report.summary,'41 components · No focus');
  const text = formatInspection(report);
  assert.doesNotMatch(JSON.stringify(report),/private|bad/);
  assert.match(text,/^    Anonymous  useRef/);
  assert.match(text,/entry\.tsx:3:8/);
  assert.match(text,/… 9 more$/);
  assert.equal(text.split('\n').length,33);
  assert.doesNotMatch(text,/private|\x1b|bad/);
  assert.ok(text.length<8192);
});

test('layout inspector bounds output and strips identifiers, control codes and arbitrary props', () => {
  const record = {type:'row',id:'private',w:18,h:2,x:-2,y:1,overflowX:true,overflowY:false,
    active:['narrow','b_2','\x1b[1m','one.two',null,'x'.repeat(33),...Array(50).fill('tiny')],text:'private'};
  const report = inspectionReport({components:[],focusIndex:-1,focusCount:0,layout:[
    {...record,type:'private'}, {...record,x:Infinity}, {...record,h:-2}, ...Array(200).fill(record),
  ]});
  assert.equal(report.layout.length,125);
  assert.deepEqual(report.layout[0].active,['narrow','b_2',...Array(26).fill('tiny')]);
  assert.match(formatInspection(report),/1 row 18×2 at -2,1 · narrow, b_2.*overflow X/);
  assert.doesNotMatch(JSON.stringify(report),/private|one\.two|x{33}|1m/);
});

test('the layout report follows panel size and clears overflow without a terminal resize', t => {
  const screen = new Screen(80,25), view = createView();
  t.after(()=>view.dispose());
  function report(w) {
    view.draw(screen,h(Container,{x:2,y:3,w,h:3,id:'private',breakpoints:{short:{maxCols:10}}},
      h('text',{h:1},'redacted content')));
    return formatInspection(inspectionReport(view.inspect()));
  }
  const small = report(9);
  assert.match(small,/container 9×3 at 2,3 · short/);
  assert.match(small,/text 9×1 at 2,3 · short · overflow X/);
  assert.doesNotMatch(small,/private|redacted/);
  assert.doesNotMatch(report(36),/short|overflow/);
});

test('JSX inspection is opt-in per preview, reports focus and omits secrets and input', async t => {
  await assert.rejects(startServer({apps:[],inspect:true,host:'0.0.0.0',port:0,watch:false}),/loopback/);
  const app = {entry:fileURLToPath(new URL('./fixtures/inspect.jsx',import.meta.url)),exportName:'default'};
  const inspected = preview(t,app,true), normal = preview(t,app);
  const [first,other] = await Promise.all([inspected(),normal()]);
  assert.equal(first.type,'frame',first.message);
  assert.equal(other.type,'frame',other.message);
  assert.equal('inspector' in other,false);
  assert.equal('reader' in other,false);
  assert.equal('reader' in first,false);
  assert.equal(first.inspector.summary,'2 components · Focus 1 of 2');
  assert.match(formatInspection(first.inspector),/^Form  inspect.jsx:\d+:\d+\n  Field  useState  inspect.jsx:\d+:\d+$/);
  // Under load the dispatcher can yield halfway through a batch. Acknowledge
  // each edit so the next frame after Tab cannot be a pending password edit.
  for (const ch of 'secret') {
    const typed = await inspected(keys(ch),drain);
    assert.deepEqual(typed.inspector,first.inspector);
  }
  const second = await inspected(keys('tab'),drain);
  assert.equal(second.inspector.summary,'2 components · Focus 2 of 2');
  assert.doesNotMatch(JSON.stringify(second.inspector),/secret|private|fixtures/i);
  assert.equal('inspector' in await normal(keys('tab'),drain),false);
});

test('preview reader is loopback only and omits field values and control IDs', async t => {
  await assert.rejects(startServer({apps:[],reader:true,host:'0.0.0.0',port:0,watch:false}),/loopback/);
  const app = {entry:fileURLToPath(new URL('./fixtures/inspect.jsx',import.meta.url)),exportName:'default'};
  const read = preview(t,app,false,true);
  const first = await read();
  assert.equal('inspector' in first,false);
  assert.match(first.reader.text,/> input protected/);
  assert.doesNotMatch(JSON.stringify(first.reader),/private-(id|state|key)/);
  const typed = await read(keys('s'),drain);
  assert.equal(typed.reader.text,first.reader.text);
  assert.equal(typed.reader.announcement,'');
  const next = await read(keys('tab'),drain);
  assert.match(next.reader.announcement,/button Private label/);
});

test('preview applies the requested locale to the displayed and spoken catalog', async t => {
  const app = {entry:fileURLToPath(new URL('../../examples/catalog/app.js',import.meta.url)),exportName:'default'};
  const read = preview(t,app,false,true,'es-MX');
  const first = await read();
  assert.match(first.ch.join(''),/CATÁLOGO|Catálogo/);
  assert.equal(first.reader.language,'es');
  assert.match(first.reader.text,/Catálogo de aplicaciones/i);
  assert.equal((await read(keys('l'),drain)).reader.language,'en');
});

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
  for (const value of [{type:'pointer',x:240,y:2},{type:'pointer',x:0,y:-1},
    {type:'paste',text:'x'.repeat(8193)},{type:'database',file:'somewhere.sqlite'}])
    assert.equal(cleanInput(value),null);
});

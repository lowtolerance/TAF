import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {test} from 'node:test';
import vm from 'node:vm';
import {buildPage,buildProject} from '../../src/dev/index.js';
import {encodeFrame,paintCells} from '../../src/dev/web/painter.js';
import {browserKey,gridSize,pageStorage} from '../../src/web/index.js';
import {Buffer as PageBuffer} from '../../src/web/shims/buffer.js';
import {EventEmitter} from '../../src/web/shims/events.js';
import {randomUUID} from '../../src/web/shims/crypto.js';
import {createSettings} from '../../src/services/settings.js';

const root = resolve(import.meta.dirname,'../..');
const app = `import {Button,Column,Text,runView,useState} from '@lowtolerance/taf'
function Counter({done}) {
  const [n,setN] = useState(0)
  return <Column><Text h={1}>{'Count '+n+' $& </script> <!-- '}</Text>
    <Button id="more" onActivate={()=>setN(n+1)}>More</Button><Button id="quit" onActivate={done}>Quit</Button></Column>
}
/** @param {any} ui */
export default function app(ui) { return runView(ui,({exit})=><Counter done={()=>exit(undefined)} />,{pointer:true}) }
`;
function project(t,{source = app,bundler = true,label = 'Tom & <Jerry>',files = {}} = {}) {
  const directory = mkdtempSync(join(tmpdir(),'taf-page-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  mkdirSync(join(directory,'src'));
  mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
  const link = (from,to)=>symlinkSync(from,join(directory,'node_modules',to),'junction');
  link(root,'@lowtolerance/taf');
  link(join(root,'node_modules/typescript'),'typescript');
  if (bundler) link(join(root,'node_modules/esbuild'),'esbuild');
  writeFileSync(join(directory,'package.json'),'{"name":"page","type":"module"}');
  writeFileSync(join(directory,'taf.json'),JSON.stringify({schema:1,id:'test.page',label,entry:'page',version:'0.1.0',taf:'^1.4.0'}));
  writeFileSync(join(directory,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',lib:['ES2022'],module:'NodeNext',
    jsx:'react-jsx',jsxImportSource:'@lowtolerance/taf',allowJs:true,skipLibCheck:true,types:[],rootDir:'src',outDir:'dist'},include:['src']}));
  writeFileSync(join(directory,'src/app.jsx'),source);
  for (const [name,text] of Object.entries(files)) writeFileSync(join(directory,name),text);
  return directory;
}

test('one page holds the app, with no other file or address to load',async t=>{
  const directory = project(t), {build,web} = await buildPage({directory});
  assert.deepEqual(build.files,['dist/app.js']);
  assert.equal(web.file,'dist/web/index.html');
  assert.equal(web.audio,false);
  const html = readFileSync(join(directory,web.file),'utf8');
  assert.equal(Buffer.byteLength(html),web.bytes);
  assert.match(html,/<title>Tom &#38; &#60;Jerry&#62;<\/title>/);
  assert.doesNotMatch(html,/<(?:link|img|iframe)\b|<script[^>]+src=|\/\*BUNDLE\*\//);
  // App text cannot end the script or open a comment inside it.
  assert.equal(html.match(/<\/script/gi).length,1);
  assert.equal(html.match(/<!--/g),null);
  const code = html.slice(html.indexOf('<script>')+8,html.lastIndexOf('</script>'));
  new vm.Script(code);
  assert.ok(code.includes('$&'));
  assert.equal(readFileSync(join(directory,(await buildPage({directory})).web.file),'utf8'),html,'repeat builds match');
});

test('builds can overlap and leave no helper process behind',async t=>{
  const directories = [project(t),project(t)];
  const pages = await Promise.all(directories.map(directory=>buildPage({directory})));
  assert.equal(pages[0].web.bytes,pages[1].web.bytes);
  assert.ok((await buildPage({directory:directories[0]})).web.bytes,'the bundler starts again after it stops');
  assert.equal(process.getActiveResourcesInfo().includes('ProcessWrap'),false);
});

test('an app opts in to sound in Silent mode, and only with true',async t=>{
  // Run the built page's own startup against a stand-in engine.
  const asked = async line=>{
    const directory = project(t,{source:line+'\n'+app}), engine = join(directory,'node_modules/@lowtolerance/taf-audio');
    mkdirSync(engine,{recursive:true});
    writeFileSync(join(engine,'package.json'),JSON.stringify({name:'@lowtolerance/taf-audio',version:'0.0.0',type:'module',
      exports:{'./web/page':'./page.js','./web/worklet':'./worklet.js','./bank':'./bank.js'}}));
    writeFileSync(join(engine,'page.js'),'export const createPageAudio=options=>{ globalThis.asked=options.playbackSession; throw Error("stop"); };');
    writeFileSync(join(engine,'worklet.js'),'globalThis.worklet=1;');
    writeFileSync(join(engine,'bank.js'),'export const defineBank=x=>x, isBank=()=>false;');
    const {web} = await buildPage({directory});
    assert.equal(web.audio,true);
    const html = readFileSync(join(directory,web.file),'utf8');
    const part = {hidden:false,querySelector:()=>part,addEventListener(){}};
    const sandbox = {document:{body:part},Blob,URL:{createObjectURL:()=>'blob:test'},TextEncoder,TextDecoder,
      crypto:globalThis.crypto,performance,MessageChannel:class { port1={}; port2={postMessage(){}}; },AbortController,queueMicrotask,setTimeout,clearTimeout,console:{warn(){}}};
    // The stand-in page has no canvas, so mounting stops after sound is set up.
    try { vm.runInNewContext(html.slice(html.indexOf('<script>')+8,html.lastIndexOf('</script>')),sandbox); }
    catch (error) { assert.match(error.message,/defaultView/); }
    return sandbox.asked;
  };
  assert.equal(await asked(''),false);
  assert.equal(await asked('export const playThroughSilent = true'),true);
  assert.equal(await asked('export const playThroughSilent = "yes"'),false);
});

test('a project chooses the columns a phone keeps',async t=>{
  const directory = project(t), page = async minCols=>readFileSync(join(directory,(await buildPage({directory,minCols})).web.file),'utf8');
  assert.match(await page(56),/id:"test\.page",minCols:56/);
  assert.doesNotMatch(await page(),/id:"test\.page",minCols/);
  for (const minCols of [0,12,56.5,241,'56']) await assert.rejects(buildPage({directory,minCols}),{code:'TAF_OPTIONS'});
  const cli = join(root,'src/dev/cli.js'), run = (...args)=>spawnSync(process.execPath,[cli,'build',...args],{cwd:directory,encoding:'utf8',timeout:60000});
  assert.equal(run('--web','--min-cols','56').status,0);
  assert.equal(run('--min-cols','56').status,1);
  assert.equal(run('--web','--min-cols','wide').status,1);
});

test('the project supplies the bundler',async t=>{
  await assert.rejects(buildPage({directory:project(t,{bundler:false})}),{code:'TAF_BUNDLER',message:/npm install -D esbuild/});
});

test('a Node import in the app stops the build at its line',async t=>{
  const directory = project(t,{files:{'src/data.js':"\nimport {readFileSync} from 'node:fs'\nexport const read = readFileSync\n"},
    source:"// @ts-ignore\nimport {read} from './data.js'\n"+app.replace("'Count '","String(read).length+'Count '")});
  // Declarations for Node are absent on purpose. The bundler makes the check.
  writeFileSync(join(directory,'src/data.js'),"// @ts-ignore\nimport {readFileSync} from 'node:fs'\nexport const read = readFileSync\n");
  await assert.rejects(buildPage({directory}),error=>{
    assert.equal(error.code,'TAF_WEB');
    assert.equal(error.diagnostics[0].file,'dist/data.js');
    assert.ok(error.diagnostics[0].line>0);
    assert.match(error.diagnostics[0].message,/node:fs is not available in a page/);
    return true;
  });
  assert.equal(existsSync(join(directory,'dist/web/index.html')),false);
});

test('the command reports the page as JSON and rejects unknown flags',t=>{
  const directory = project(t), cli = join(root,'src/dev/cli.js');
  const run = (...args)=>spawnSync(process.execPath,[cli,'build',...args],{cwd:directory,encoding:'utf8',timeout:60000});
  const built = run('--web','--json');
  assert.equal(built.status,0,built.stderr);
  const report = JSON.parse(built.stdout);
  assert.equal(report.ok,true);
  assert.equal(report.web.file,'dist/web/index.html');
  assert.equal(run('--web','--minify').status,1);
});

test('grids fill the box, keep a readable minimum and stay in range',()=>{
  assert.deepEqual(gridSize(1000,760),{cols:100,rows:40});
  assert.deepEqual(gridSize(390,700),{cols:40,rows:37});
  assert.deepEqual(gridSize(0,0),{cols:40,rows:14});
  assert.deepEqual(gridSize(9000,9000),{cols:240,rows:80});
  assert.deepEqual(gridSize(320,480,{minCols:32,minRows:10}),{cols:32,rows:25});
});

test('browser keys become TAF keys and leave browser shortcuts alone',()=>{
  assert.deepEqual(browserKey({key:'a'}),{name:'char',ch:'a'});
  assert.deepEqual(browserKey({key:' '}),{name:'char',ch:' '});
  assert.deepEqual(browserKey({key:'ArrowUp',shiftKey:true}),{name:'up',shift:true});
  assert.deepEqual(browserKey({key:'Tab',shiftKey:true}),{name:'backtab',shift:true});
  assert.deepEqual(browserKey({key:'F10'}),{name:'f10'});
  assert.deepEqual(browserKey({key:'S',ctrlKey:true}),{name:'s',ctrl:true});
  for (const event of [{key:'v',ctrlKey:true},{key:'r',ctrlKey:true},{key:'I',ctrlKey:true,shiftKey:true},{key:'a',metaKey:true},
    {key:'ArrowLeft',altKey:true},{key:'Shift'},{key:'Dead'},{key:'a',isComposing:true}]) assert.equal(browserKey(event),undefined);
});

test('page settings survive a visit and refuse a stale write',()=>{
  const items = new Map(), storage = {getItem:k=>items.get(k) ?? null,setItem:(k,v)=>{ items.set(k,v); }};
  const open = ()=>createSettings({adapter:pageStorage('taf:',storage)}).open({tenant:'page',app:'test.page',user:'visitor',kind:'data'});
  open().update(1,()=>({best:7}));
  assert.deepEqual(open().read().data,{best:7});
  const [key] = [...items.keys()], adapter = pageStorage('',storage);
  assert.equal(adapter.save(key,'an older value','x'),false);
  const full = pageStorage('',{getItem:()=>null,setItem() { throw Error('Quota'); }});
  assert.equal(full.save('k',undefined,'x'),false);
});

test('page stand-ins match Node where TAF uses them',()=>{
  for (const text of ['','plain','é ▀ 🎛']) {
    assert.equal(PageBuffer.byteLength(text),Buffer.byteLength(text));
    assert.deepEqual([...PageBuffer.from(text)],[...Buffer.from(text)]);
    assert.equal(PageBuffer.from(text).toString(),text);
  }
  for (const encoding of ['latin1','hex','base64']) assert.equal(PageBuffer.from([0,127,128,255]).toString(encoding),Buffer.from([0,127,128,255]).toString(encoding));
  assert.deepEqual([...PageBuffer.concat([PageBuffer.from('ab'),PageBuffer.from('cd')],3)],[97,98,99]);
  const emitter = new EventEmitter(), seen = [], first = ()=>{ seen.push(1); emitter.off('x',second); }, second = ()=>seen.push(2);
  emitter.on('x',first).on('x',second).once('x',()=>seen.push(3));
  emitter.emit('x'); emitter.emit('x');
  assert.deepEqual(seen,[1,2,3,1],'a listener removed mid-emit still hears that event');
  assert.throws(()=>emitter.emit('error',Error('lost')),/lost/);
  assert.match(randomUUID(),/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
});

test('the shared painter repaints only changed rows',()=>{
  const frame = text=>encodeFrame({cols:2,rows:2,ch:[...text],fg:new Int32Array(4).fill(7),bg:new Int32Array(4),at:new Uint8Array(4),cursor:{x:0,y:0,visible:false}});
  const drawn = [], context = {canvas:{width:20,height:40},fillRect(x,y) { drawn.push([x,y]); },fillText() {}};
  const before = frame('abcd');
  paintCells(context,before);
  assert.equal(drawn.length,4);
  drawn.length = 0;
  paintCells(context,frame('abcz'),{before});
  assert.deepEqual(drawn,[[0,20],[10,20]]);
});

test('standalone export embeds local translations without changing JS-only project builds',async t=>{
  const directory=project(t,{source:`import data from './en.json' with {type:'json'};
    export default function app(ui) { ui.screen.put(0,0,data.greeting); }`});
  const path=join(directory,'tsconfig.json');
  const config=JSON.parse(readFileSync(path,'utf8'));
  config.compilerOptions.resolveJsonModule=true;
  writeFileSync(path,JSON.stringify(config));
  writeFileSync(join(directory,'src/en.json'),'{"greeting":"Local greeting"}');
  assert.throws(()=>buildProject({directory}),{code:'TAF_CONFIG'});
  const {web}=await buildPage({directory});
  assert.match(readFileSync(join(directory,web.file),'utf8'),/Local greeting/);
});

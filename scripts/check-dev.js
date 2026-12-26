// Exercise a real HTTP server, worker restarts and the filesystem watcher.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/dev/server.js';
import { examples, manifest, root, writeStarter } from '../src/dev/project.js';
import { loadApp } from '../src/dev/load.js';

// Exercise the generated files without requiring a registry or a warm npm cache.
const starter = mkdtempSync(join(tmpdir(),'taf-jsx-'));
try {
  writeStarter(starter,'counter','jsx','taf.tgz');
  const check = execFileSync(process.execPath,[join(root,'src/dev/cli.js'),'check','--target','1.4.0'],
    {cwd:starter,encoding:'utf8',timeout:10000});
  assert.match(check,/1[.]4[.]0 +example[.]counter@0[.]1[.]0/);
  const pkg = JSON.parse(readFileSync(join(starter,'package.json'),'utf8'));
  assert.equal(pkg.devDependencies.typescript,manifest.devDependencies.typescript);
  assert.equal(pkg.scripts.build,'tsc -p tsconfig.json');
  assert.equal(pkg.scripts.test,'npm run build && node --test src/check.mjs');
  const modules = join(starter,'node_modules');
  mkdirSync(join(modules,'@lowtolerance'),{recursive:true});
  symlinkSync(root,join(modules,manifest.name),'junction');
  symlinkSync(join(root,'node_modules','typescript'),join(modules,'typescript'),'junction');
  const entry = join(starter,'src','app.jsx');
  assert.equal(typeof await loadApp({entry,exportName:'default'}),'function');
  for (const args of [['node_modules/typescript/bin/tsc','-p','tsconfig.json'],['--test','src/check.mjs']])
    execFileSync(process.execPath,args,{cwd:starter,stdio:'inherit',timeout:30000});
  console.log('Verified generated JSX, preview loader, compiled counter and input tests.');
} finally {
  rmSync(starter,{recursive:true,force:true});
}

const project = mkdtempSync(join(tmpdir(),'taf-preview-'));
const entry = join(project,'app.mjs'), dependency = join(project,'title.mjs');
const app = {name:'Counter',entry,exportName:'default',path:'app.mjs',icon:'code'};
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(),20000);
let server;
const request = (path,options) => fetch(server.url+path,{signal:controller.signal,...options});

async function connect() {
  const response = await request('/events?app=0&cols=80&rows=25');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'text/event-stream');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  return async function next(type) {
    for (;;) {
      while (!buffer.includes('\n\n')) {
        const {done,value} = await reader.read();
        assert.equal(done,false,'stream ended early');
        buffer += value;
      }
      const split = buffer.indexOf('\n\n');
      const line = buffer.slice(0,split);
      buffer = buffer.slice(split+2);
      if (line.startsWith(':')) continue;
      const data = JSON.parse(line.slice(6));
      if (data.type==='frame' && data.ch.join('').includes('Running…    Esc')) continue;
      assert.equal(data.type,type,data.message);
      return data;
    }
  };
}

async function send({id,generation},data,status=204) {
  const result = await request('/input',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id,generation,...data})});
  assert.equal(result.status,status);
}

try {
  writeFileSync(dependency,'export default "Count"');
  writeFileSync(entry,`
    import title from './title.mjs';
    let count = 0;
    export default async function counter(ui) {
      for (;;) {
        ui.screen.clear();
        ui.screen.put(0,0,title+' '+count+' 界',{fg:3,bg:4,at:1});
        ui.flush();
        const key = await ui.key();
        if (key.name === 'escape') return;
        if (key.name === 'enter') count++;
      }
    }
  `);
  server = await startServer({project,apps:[app],port:0});
  const config = await (await request('/config')).json();
  assert.deepEqual(config.apps,[{name:'Counter',path:'app.mjs',icon:'code'}]);
  assert.equal((await request('/app.mjs')).status,404);
  assert.equal((await request('/events?app=1&cols=80&rows=24')).status,400);
  assert.equal((await request('/events?app=0&cols=80&rows=0')).status,400);
  assert.equal((await request('/config',{headers:{Origin:'https://other.example'}})).status,403);
  assert.equal((await request('/input',{method:'POST',body:'{}'})).status,415);
  for (const [body,status] of [['{',400],['x'.repeat(16385),413]]) {
    const res = await request('/input',{method:'POST',headers:{'Content-Type':'application/json'},body});
    assert.equal(res.status,status);
  }

  const left = await connect(), right = await connect();
  const first = await left('ready'), second = await right('ready');
  assert.notEqual(first.id,second.id);
  for (const next of [left,right]) {
    const frame = await next('frame');
    assert.equal(frame.ch.slice(0,9).join(''),'Count 0 界');
    assert.equal(frame.ch[9],'');
    assert.deepEqual(frame.styles,[[0,3,4,1],[10,-1,-1,0]]);
  }
  const enter = {type:'keys',keys:[{name:'enter'}]};
  await send(first,{type:'keys',keys:[{name:'resize'}]},400);
  await send(first,enter);
  assert.match((await left('frame')).ch.join(''),/^Count 1/);
  await send(second,{type:'resize',cols:60,rows:18});
  const resized = await right('frame');
  assert.equal(resized.ch.length,60*18);
  assert.match(resized.ch.join(''),/^Count 0/);

  // An imported module changes while both streams stay open.
  writeFileSync(dependency,'export default "Updated"');
  const fresh = await left('ready');
  assert.equal(fresh.id,first.id);
  assert.ok(fresh.generation > first.generation);
  assert.match((await left('frame')).ch.join(''),/^Updated 0/);
  await send(first,enter,409);
  await right('ready');
  const other = await right('frame');
  assert.match(other.ch.join(''),/^Updated 0/);
  assert.equal(other.cols,60);

  writeFileSync(dependency,'export default (');
  await left('ready');
  assert.match((await left('failure')).message,/SyntaxError/);
  writeFileSync(dependency,'export default "Recovered"');
  const recovered = await left('ready');
  assert.match((await left('frame')).ch.join(''),/^Recovered 0/);
  await send(recovered,{type:'keys',keys:[{name:'escape'}]});
  await left('exit');
  await server.close();

  server = await startServer({apps:[app],port:0,watch:false});
  assert.equal((await (await request('/config')).json()).watch,false);
  const manual = await connect();
  const active = await manual('ready');
  await manual('frame');
  writeFileSync(dependency,'export default "Manual"');
  const next = await connect();
  await next('ready');
  assert.match((await next('frame')).ch.join(''),/^Manual 0/);
  await send(active,enter);
  assert.match((await manual('frame')).ch.join(''),/^Recovered 1/);
  console.log('Verified HTTP preview, input, tab isolation, resize, reload, error recovery, exit and manual mode.');
  const sqlite=await import('node:sqlite').catch(()=>null);
  if (sqlite?.DatabaseSync.prototype.deserialize && sqlite.DatabaseSync.prototype.setAuthorizer) {
    await server.close();
    server=await startServer({apps:[examples.find(a=>a.icon==='database')],port:0,watch:false});
    const one=await connect(), two=await connect();
    const session=await one('ready'), otherSession=await two('ready');
    for (const stream of [one,two]) assert.match((await stream('frame')).ch.join(''),/After the Rain/);
    const db=new sqlite.DatabaseSync(':memory:');
    db.exec("CREATE TABLE demo(label TEXT); INSERT INTO demo VALUES ('Local snapshot')");
    const body=db.serialize();
    db.close();
    const headers={'Content-Type':'application/octet-stream','X-TAF-Id':session.id,'X-TAF-Generation':String(session.generation)};
    const upload=(bytes,headers)=>request('/database?title=sample.db',{method:'POST',headers,body:bytes});
    assert.equal((await upload(body,{...headers,'X-TAF-Generation':'0'})).status,409);
    assert.equal((await upload(Buffer.alloc(100),headers)).status,400);
    assert.equal((await upload(body,headers)).status,204);
    assert.equal((await one('database')).title,'sample.db');
    assert.match((await one('frame')).ch.join(''),/Local snapshot/);
    await send(session,{type:'export'});
    assert.equal((await one('download')).csv,'"label"\r\n"Local snapshot"\r\n');
    await send(otherSession,{type:'export'});
    assert.match((await two('download')).csv,/After the Rain/);
    console.log('Verified SQLite snapshot validation, session isolation and CSV download.');
  }
} finally {
  clearTimeout(timeout);
  controller.abort();
  await server?.close();
  rmSync(project,{recursive:true,force:true});
}

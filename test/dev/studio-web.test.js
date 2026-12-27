import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {startServer} from '../../src/dev/server.js';

const cli = fileURLToPath(new URL('../../src/dev/cli.js',import.meta.url));
function fixture() {
  const dir = mkdtempSync(join(tmpdir(),'taf web studio '));
  const entry = join(dir,'src/app.js');
  mkdirSync(join(dir,'src'));
  writeFileSync(join(dir,'package.json'),'{"type":"module"}');
  writeFileSync(join(dir,'fixture.txt'),'Harbour light');
  writeFileSync(entry,`
    import {readFileSync,writeFileSync} from 'node:fs';
    const label = readFileSync('./fixture.txt','utf8');
    writeFileSync('./started','1');
    export default async ui=>{
      let key = 'ready';
      for (;;) {
        ui.screen.put(0,0,label+' '+key);
        ui.flush();
        key = (await ui.key()).name;
      }
    };
  `);
  return {dir,entry,remove:()=>rmSync(dir,{recursive:true,force:true,maxRetries:5})};
}

test('Web Studio rejects implicit trust, extra grants, linked entries and network hosting',async t=>{
  const {dir,entry,remove} = fixture();
  t.after(remove);
  const refuse = (args,pattern=/taf studio/)=>{
    const result = spawnSync(process.execPath,[cli,'studio','--web','--port','0',...args],
      {encoding:'utf8',timeout:10000});
    assert.equal(result.status,1,result.stderr);
    assert.match(result.stderr,pattern);
  };
  refuse([dir]);
  refuse(['--trust-project']);
  for (const args of [['--write'],['--host','0.0.0.0'],['--examples'],[dir]])
    refuse([dir,'--trust-project',...args]);
  linkSync(entry,join(dir,'also.js'));
  refuse([dir,'--trust-project'],/ordinary src\/app/);
  assert.equal(existsSync(join(dir,'started')),false);
  await assert.rejects(startServer({studioDirectory:dir,apps:[{}],host:'0.0.0.0',watch:false,port:0}),/loopback/);
});

test('Web Studio opens only the CLI project and runs its preview and live worker on demand',async t=>{
  const {dir,entry,remove} = fixture();
  const original = readFileSync(entry,'utf8');
  const child = spawn(process.execPath,[cli,'studio',dir,'--web','--trust-project','--port','0'],{
    env:{...process.env,CODEX_PREVIEW_HOST:'preview.invalid'},stdio:['ignore','pipe','pipe'],
  });
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]);
  const closed = once(child,'close');
  t.after(async()=>{
    controller.abort();
    child.kill();
    await closed;
    remove();
  });
  const lines = createInterface({input:child.stdout});
  const [line] = await once(lines,'line',{signal});
  const url = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(url,line);
  const get = (path,headers)=>fetch(url+path,{signal,headers});
  const config = await (await get('/config')).json();
  assert.deepEqual(config.apps.map(app=>app.name),['TAF Studio']);
  assert.doesNotMatch(JSON.stringify(config),/taf web studio |studioDirectory/);
  const feed = '/events?app=0&cols=100&rows=27';
  assert.equal((await get(feed,{origin:'https://preview.invalid'})).status,403);
  assert.equal((await get(feed+'&directory=other&write=true')).status,400);
  assert.equal((await get('/src/app.js')).status,404);
  const response = await get(feed);
  assert.equal(response.status,200);
  const events = createInterface({input:Readable.fromWeb(response.body)})[Symbol.asyncIterator]();
  async function next(type) {
    for (;;) {
      const {value,done} = await events.next();
      assert.equal(done,false);
      if (!value.startsWith('data: ')) continue;
      const message = JSON.parse(value.slice(6));
      assert.equal(message.type,type,message.message);
      return message;
    }
  }
  const {id,generation} = await next('ready');
  const send = async (...keys)=>{
    const response = await fetch(url+'/input',{method:'POST',signal,headers:{'content-type':'application/json'},
      body:JSON.stringify({id,generation,type:'keys',keys:keys.map(k=>k.length===1?{name:'char',ch:k}:{name:k})})});
    assert.equal(response.status,204);
  };
  const view = async pattern=>{
    for (;;) {
      const text = (await next('frame')).ch.join('');
      if (pattern.test(text)) return text;
    }
  };
  await view(/Read only +\/ +src\/app\.js/);
  await send('enter');
  await view(/Esc Back/);
  await send('x','f2','escape','6');
  const tools = await view(/Validate manifest/);
  assert.doesNotMatch(tools,/B +Build|T +Run tests|K +Qualify \+ package/);
  assert.equal(readFileSync(entry,'utf8'),original);
  assert.equal(existsSync(join(dir,'started')),false);
  await send('2');
  await view(/Harbour light ready/);
  assert.equal(existsSync(join(dir,'started')),true);
  await send('l');
  await view(/LIVE/);
  await send('left');
  await view(/Harbour light left/);
});

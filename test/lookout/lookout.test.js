import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as tcp } from 'node:net';
import { once } from 'node:events';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { TerminalSession } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { prepareConfig, starter } from '../../examples/lookout/config.js';
import { available } from '../../examples/lookout/history.js';
import { probe } from '../../examples/lookout/probes.js';
import { openHub, validReply } from '../../examples/lookout/hub.js';
import { lookout } from '../../examples/lookout/app.js';
import { serveSsh } from '../../examples/lookout/run.js';

const live = {skip:!available && 'needs node:sqlite', timeout:40000};
async function until(ready, what) {
  for (let i = 0; i < 400; i++) { if (await ready()) return; await wait(25); }
  assert.fail('Timed out waiting for ' + what);
}
async function site(t) {
  const state = {code:200, delay:0, hits:0, body:'All good here'};
  const server = createServer((_, response) => { state.hits++; setTimeout(() => { response.statusCode = state.code; response.end(state.body); },state.delay); });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return Object.assign(state,{url:'http://127.0.0.1:' + server.address().port});
}
const owners = new Map();
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(),'lookout-test-'));
  const hubs = [];
  owners.set(dir,hubs);
  // Tests can reopen the same database with a new worker. Close all
  // owners before removing this directory, including on Windows.
  t.after(async () => {
    owners.delete(dir);
    for (const hub of hubs.reverse()) await hub.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:5});
  });
  return dir;
}
async function hubOn(dir, checks) {
  const hub = await openHub({dir,config:{failures:2,checks},tickMs:20,watchMs:40});
  owners.get(dir).push(hub);
  return hub;
}
const part = (hub, id) => hub.parts.find(p => p.id === id);
async function update(hub, id, release) {
  const p = part(hub,id);
  await p.stage(release,p.inspect().revision);
  return p.apply(p.inspect().revision);
}
function screen(hub, options = {}) {
  const {cols = 92, rows = 28, ...services} = options;
  const t = new MemoryTransport({cells:true,cols,rows,capacity:4000}), session = new TerminalSession(t);
  let last;
  const done = runApp(session,lookout,{hub,name:'rob',operator:true,...services});
  done.catch(() => {});
  return {t, session, done, async keys(...keys) { for (const k of keys) { t.send([...k].length === 1 ? {name:'char',ch:k} : {name:k}); await wait(25); } },
    async text() { await wait(60); last = t.take().at(-1) ?? last; return Array.from({length:last.rows},(_, y) => last.ch.slice(y*last.cols,(y+1)*last.cols).join('')).join('\n'); }};
}

test('configuration is rebuilt field by field and explains what is wrong', () => {
  assert.equal(prepareConfig(starter).checks.length,3);
  const one = extra => prepareConfig({checks:[{name:'A',...extra}]});
  assert.throws(() => one({}),/exactly one/);
  assert.throws(() => one({web:'file:///etc/passwd'}),/http/);
  assert.throws(() => one({web:'https://me:secret@example.com'}),/without a password/);
  assert.throws(() => one({port:'localhost'}),/host:port/);
  assert.throws(() => one({port:'localhost:1',every:1}),/every/);
  assert.throws(() => prepareConfig({checks:[{name:'A',disk:'.'},{name:'A',disk:'.'}]}),/Two checks/);
  assert.throws(() => one({name:'\u001b[2J',disk:'.'}),/needs a name/);
  assert.deepEqual([one({port:'[::1]:22'}).checks[0].host,one({cert:'example.com'}).checks[0].port],['::1',443]);
  assert.equal(one({disk:'.',command:'rm -rf /'}).checks[0].command,undefined);
});

test('probes report up, slow, down, wrong content, refused and silent', async t => {
  const s = await site(t), web = extra => probe(prepareConfig({checks:[{name:'A',web:s.url,timeout:1,...extra}]}).checks[0]);
  assert.equal((await web()).status,'up');
  assert.equal((await web({contains:'good'})).status,'up');
  assert.deepEqual((await web({contains:'missing'})).detail,'Expected text is missing');
  s.code = 503;
  assert.deepEqual((({status,detail}) => [status,detail])(await web()),['down','HTTP 503']);
  Object.assign(s,{code:200,delay:120});
  assert.equal((await web({slow:50})).status,'warn');
  s.delay = 3000;
  assert.match((await web()).detail,/No answer in 1 s/);
  const server = tcp(socket => socket.end()).listen(0,'127.0.0.1');
  await once(server,'listening');
  const {port} = server.address(), dial = () => probe({id:'p',kind:'port',host:'127.0.0.1',port,timeout:1,slow:900});
  assert.equal((await dial()).status,'up');
  await new Promise(done => server.close(done));
  assert.equal((await dial()).detail,'Connection refused');
  assert.equal((await probe({id:'d',kind:'disk',target:'.',free:0})).status,'up');
});

test('replies are matched to their questions', () => {
  const ask = {checks:[{id:'a'},{id:'b'}]}, ok = id => ({id,status:'up',ms:1,detail:'x'});
  assert.ok(validReply([ok('a'),ok('b')],ask));
  for (const bad of [null,[ok('a')],[ok('b'),ok('a')],[ok('a'),{...ok('b'),ms:-1}],[ok('a'),{...ok('b'),status:'fine'}],[ok('a'),{...ok('b'),detail:'\u001b[2J'}]])
    assert.ok(!validReply(bad,ask));
});

test('two failures open one incident, and recovery closes it with its notes', live, async t => {
  const s = await site(t), hub = await hubOn(folder(t),[{name:'Site',web:s.url,every:3600}]);
  let bells = 0;
  hub.watch(() => bells++);
  await until(() => hub.state('Site').status === 'up','the first result');
  s.code = 500;
  hub.checkNow('Site');
  await until(() => hub.state('Site').status === 'down','a failure');
  assert.equal(hub.state('Site').incident,null);
  await until(() => hub.state('Site').due < Infinity,'the next run');
  assert.ok(hub.state('Site').due <= Date.now()+15000,'a first failure is confirmed soon');
  hub.checkNow('Site');
  await until(() => hub.state('Site').incident,'an incident');
  const {id} = hub.state('Site').incident;
  assert.equal(bells,1);
  assert.ok(hub.acknowledge(id,'sam\u001b[2J'));
  assert.ok(!hub.acknowledge(id,'rob'));
  assert.equal(hub.incident(id).ack,'sam2J');
  hub.note(id,'sam','Restarted it','Deploy');
  s.code = 200;
  hub.checkNow('Site');
  await until(() => !hub.state('Site').incident,'recovery');
  assert.ok(hub.incident(id).ended);
  assert.equal(hub.incidents().length,1);
  assert.equal(hub.notes(id)[0].text,'Restarted it');
});

test('a killed checker is replaced and never blames the services it watches', live, async t => {
  const s = await site(t), hub = await hubOn(folder(t),[{name:'Site',web:s.url,every:2}]);
  await until(() => hub.state('Site').status === 'up','the first result');
  for (let i = 0; i < 2; i++) {
    const {pid} = part(hub,'checker').inspect(), before = hub.ran;
    s.delay = 200;
    hub.checkNow('Site');
    await wait(80);
    process.kill(pid,'SIGKILL');
    await until(() => hub.ran > before && part(hub,'checker').inspect().pid !== pid,'a replacement checker');
  }
  assert.equal(hub.incidents().length,0);
  assert.ok(hub.state('Site').history.every(r => r.status === 'up'));
});

test('a new checker takes over, a broken one is refused, and rollback restores the first', live, async t => {
  const s = await site(t), hub = await hubOn(folder(t),[{name:'Site',web:s.url,every:2}]), checker = part(hub,'checker');
  await until(() => hub.ran,'the first result');
  const {pid} = checker.inspect();
  await assert.rejects(checker.stage('broken',checker.inspect().revision),/test run/);
  assert.equal(checker.inspect().pid,pid);
  const stale = checker.inspect().revision;
  await checker.stage('1.1',stale);
  assert.throws(() => checker.apply(stale),/Stale/);
  checker.apply(checker.inspect().revision);
  assert.notEqual(checker.inspect().pid,pid);
  // 1.1 asks a failing site twice before it reports anything.
  s.code = 500;
  const hits = s.hits;
  hub.checkNow('Site');
  await until(() => hub.state('Site').status === 'down','the retried failure');
  assert.ok(s.hits-hits >= 2);
  await checker.rollback(checker.inspect().revision);
  assert.equal(checker.inspect().current[0],'Release 1.0');
});

test('history changes writer without losing a record, and a failed one reopens the last', live, async t => {
  const s = await site(t), dir = folder(t), hub = await hubOn(dir,[{name:'Site',web:s.url,every:2}]), history = part(hub,'history');
  await until(() => hub.ran >= 1,'a result');
  assert.equal(hub.state('Site').long,null);
  assert.equal((await update(hub,'history','1.1')).health,'healthy');
  assert.equal(hub.state('Site').long,1,'earlier results are summarized');
  await assert.rejects(update(hub,'history','broken'),/recovered/);
  assert.deepEqual([history.inspect().current[0],history.inspect().health],['Release 1.1','recovered']);
  history.discard(history.inspect().revision);
  let ran = hub.ran;
  hub.checkNow('Site');
  await until(() => hub.ran > ran,'a result after recovery');
  history.rollback(history.inspect().revision);
  ran = hub.ran;
  s.code = 500;
  hub.checkNow('Site');
  await until(() => hub.ran > ran,'a result on 1.0');
  await update(hub,'history','1.1');
  assert.ok(hub.state('Site').long < 1,'a failure recorded on 1.0 reaches the 1.1 summary');
  assert.equal(hub.problem,'');
  const total = hub.ran;
  await hub.close();
  const again = await hubOn(dir,[]);
  assert.equal(part(again,'history').inspect().current[0],'Release 1.1');
  assert.ok(again.state('Site').history.length >= total);
});

test('open boards switch in place while a half-written note stays put', live, async t => {
  const s = await site(t), hub = await hubOn(folder(t),[{name:'First',disk:'.',free:0},{name:'Site',web:s.url,every:2,group:'Web'}]);
  s.code = 500;
  await until(() => { hub.checkNow('Site'); return hub.state('Site').incident; },'an incident');
  const board = screen(hub), writer = screen(hub,{name:'sam',operator:false});
  t.after(() => { board.session.close(); writer.session.close(); });
  await board.keys('down'); await writer.keys('down','enter','H','a','l','f');
  assert.match(await writer.text(),/Half[^]*Form 1\.0/);
  await update(hub,'board','1.1');
  await update(hub,'form','1.1');
  await until(async () => /Needs attention/.test(await board.text()),'the new board');
  assert.match(await board.text(),/─ Site ─/,'the same check is still picked');
  assert.match(await writer.text(),/Half[^]*Form 1\.0/);
  await writer.keys('tab','enter');
  await until(async () => /Needs attention/.test(await writer.text()),'the writer to reach the new board');
  assert.equal(hub.notes(hub.state('Site').incident.id)[0].text,'Half');
  await writer.keys('enter');
  assert.match(await writer.text(),/Cause[^]*Form 1\.1/);
  await writer.keys('escape','u','enter');
  assert.match(await writer.text(),/View only/);
  assert.equal(hub.dropped,0);
  await board.keys('q');
  await board.done;
});

test('good edits to lookout.json apply, bad ones are explained and ignored', live, async t => {
  const dir = folder(t), hub = await hubOn(dir,[{name:'Disk',disk:'.',free:0}]);
  const write = async text => {
    const next = join(dir,'next');
    writeFileSync(next,text);
    for (let attempt = 0; ; attempt++) {
      try { return renameSync(next,join(dir,'lookout.json')); }
      catch (error) {
        // The Windows watcher can briefly hold the destination open.
        if (process.platform !== 'win32' || !['EPERM','EBUSY'].includes(error.code) || attempt >= 8) throw error;
        await wait(25 * (attempt + 1));
      }
    }
  };
  await write('{"checks":[');
  await until(() => /not valid JSON/.test(hub.problem),'the explanation');
  assert.equal(hub.checks.length,1);
  await write(JSON.stringify({checks:[{name:'Disk',disk:'.',free:0},{name:'Two',disk:'.',free:0}]}));
  await until(() => hub.checks.length === 2 && !hub.problem,'the edit');
  await assert.rejects(openHub({dir}),/already running/);
});

test('every screen draws at awkward sizes', live, async t => {
  const hub = await hubOn(folder(t),[{name:'Disk',disk:'.',free:0}]);
  for (const [cols,rows] of [[20,6],[40,12],[80,25],[160,50],[1,1]]) for (const release of ['1.0','1.1']) {
    if (part(hub,'board').inspect().current[0] !== 'Release ' + release) await update(hub,'board',release);
    const s = screen(hub,{cols,rows});
    for (const keys of [['enter','escape'],['i','escape'],['u','enter','escape','escape'],['?','escape']]) await s.keys(...keys);
    await s.keys('q');
    await s.done;
  }
});

test('SSH needs the passphrase, and viewers cannot update', live, async t => {
  const ssh2 = (await import('ssh2')).default, dir = folder(t), hub = await hubOn(dir,[{name:'Disk',disk:'.',free:0}]);
  await assert.rejects(serveSsh(hub,{dir,port:0,password:'short'}),/12 or more/);
  const server = await serveSsh(hub,{dir,port:0,password:'correct horse battery'}), {port} = server.address();
  t.after(() => server.close());
  const dial = password => { const client = new ssh2.Client(); t.after(() => client.end()); client.connect({host:'127.0.0.1',port,username:'sam',password}); return client; };
  const [error] = await once(dial('wrong horse battery'),'error');
  assert.match(error.message,/authentication/);
  const client = dial('correct horse battery');
  await once(client,'ready');
  const stream = await new Promise((ok, no) => client.shell({term:'xterm-256color',cols:80,rows:25},(e, s) => e ? no(e) : ok(s)));
  let out = '';
  stream.on('data',d => { out += d; });
  await until(() => out.includes('Lookout'),'the board');
  stream.write('u'); await wait(100); stream.write('\r');
  await until(() => out.includes('View'),'the refusal');
  stream.end();
});



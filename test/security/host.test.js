import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import {createSecurityHost,signSnapshot,openPermissionAudit} from '@lowtolerance/taf/security';
import {createRegistry,writeSnapshot} from '@lowtolerance/taf/registry';
import {createPackageStore} from '@lowtolerance/taf/packages';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

const caller = {tenant:'club',user:'guest'};
const id = 'studio.reader', lib = 'studio.lib', source = 'club.stable', version = '1.0.0';
function setup(t,{legacy=false,authorize=()=>true,resources,limits}={}) {
  const dir = mkdtempSync(join(tmpdir(),'taf host '));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const file = join(dir,'club.json'), trust = join(dir,'trust.json'), audit = join(dir,'audit.jsonl');
  const store = join(dir,'store');
  const {privateKey,publicKey} = generateKeyPairSync('ed25519');
  const publisher = 'club.studio';
  const policy = {schema:1,publishers:[{id:publisher,sources:[source],namespaces:['studio'],
    keys:[publicKey.export({format:'pem',type:'spki'})]}]};
  const savePolicy = delta=>writeFileSync(trust,JSON.stringify({...policy,...delta}));
  savePolicy();
  const bindings = new Map(), archives = ['lib.tgz','app.tgz'];
  for (const [app,name] of [[lib,archives[0]],[id,archives[1]]]) {
    const m = {schema:1,id:app,label:app,entry:'main',version,taf:'^1.3.0',requires:['data'],
      optional:['network'],dependencies:app===id ? {[lib]:version} : {}};
    writeFileSync(join(dir,name),archive(entry('pkg/taf.json',JSON.stringify(m)),entry('pkg/main.js','throw Error()')));
  }
  const repo = writeSnapshot(file,{id:source,visibility:'private',publisher,archives});
  const sig = signSnapshot(file,privateKey,{expiresAt:Date.now()+300000});
  writeFileSync(file+'.sig.json',JSON.stringify(sig));
  const registry = {sources:[file],pins:{[source]:repo.sha256},trust,store,audit,actor:'operator'};
  const installer = createRegistry(registry), local = createPackageStore(store);
  function approve(app) {
    const change = {id:app,version,source,grants:['network','data']};
    const review = installer.plan(change);
    assert.ok(review.ready,review.blockers.join(','));
    installer.apply(change,review.reviewId);
  }
  for (const r of repo.snapshot.releases) {
    const app = r.manifest.id;
    bindings.set(app,{entry:'main',version,sha256:r.sha256,app:async ui=>ui.services.data.read()});
    if (legacy) local.install(join(dir,r.file),{sha256:r.sha256,grants:['network','data']});
    else approve(app);
  }
  const host = createSecurityHost({registry,bindings,authorize,resources,limits});
  t.after(()=>host.close());
  const events = ()=>openPermissionAudit(audit).read().map(e=>e.event);
  return {events,host,local,approve,bindings,savePolicy,sig,audit,registry};
}

function terminal(t) {
  const transport = new MemoryTransport({cols:40,rows:14,cells:true});
  const session = new TerminalSession(transport);
  t.after(()=>session.close());
  return {session,transport};
}

test('an unsigned installation or an unapproved dependency cannot become a live grant',async t=>{
  const {host,approve,bindings,local,events} = setup(t,{legacy:true});
  const catalog = host.catalog(caller);
  assert.deepEqual(catalog.discover(),[]);
  await assert.rejects(catalog.launch(id,()=>assert.fail()),/denied/);
  approve(lib);
  assert.deepEqual(catalog.discover().map(r=>r.id),[lib]);
  approve(id);
  await assert.rejects(catalog.launch(id,()=>assert.fail()),/denied/);
  assert.equal(catalog.discover().length,2);
  assert.equal(catalog.describe(id).sha256,bindings.get(id).sha256);
  const {session} = terminal(t);
  assert.equal((await catalog.launch(id,(app,s)=>runApp(session,app,s))).revision,0);
  const original = bindings.get(lib);
  bindings.set(lib,{...original,sha256:'0'.repeat(64)});
  assert.deepEqual(catalog.discover(),[]);
  bindings.set(lib,original);
  const [r] = local.list();
  assert.equal(r.manifest.id,lib);
  local.remove(id);
  assert.deepEqual(catalog.discover().map(r=>r.id),[lib]);
  assert.ok(events().some(e=>e.action==='launch' && e.outcome==='denied'));
});

test('scoped settings survive re-entry and never cross callers, tenants or applications',async t=>{
  const {host,events} = setup(t);
  const {session} = terminal(t);
  let escaped;
  async function run(who,app,action) {
    return host.catalog(who).launch(app,(_fn,services)=>runApp(session,ui=>action(ui.services),services));
  }
  await run(caller,id,services=>{
    assert.deepEqual(Object.keys(services),['data']);
    escaped = services.data;
    escaped.update(1,()=>({value:'never-audit-this'}));
  });
  assert.throws(()=>escaped.read(),/denied/);
  const read = s=>s.data.read().data;
  assert.equal((await run(caller,id,read)).value,'never-audit-this');
  for (const [actor,app] of [[{...caller,user:'somebody'},id],[{...caller,tenant:'two'},id],[caller,lib]])
    assert.equal(await run(actor,app,read),null);
  assert.equal(host.active,0);
  assert.doesNotMatch(JSON.stringify(events()),/never-audit-this/);
  assert.ok(events().some(e=>e.reason==='REVOKED'));
});

test('revocation cancels a blocked child, releases input, restores the parent and rejects retained services',async t=>{
  const {host,bindings,events} = setup(t);
  const {session,transport} = terminal(t);
  const catalog = host.catalog(caller);
  let handle;
  bindings.get(id).app = async ui=>{
    handle = ui.services.data;
    ui.screen.clear();
    await ui.key();
  };
  await runApp(session,async ui=>{
    ui.screen.put(0,0,'parent');
    const pending = catalog.launch(id,ui.push);
    assert.equal(host.active,1);
    assert.equal(session.reading,true);
    host.revoke({...caller,app:lib});
    await assert.rejects(pending);
    assert.match(ui.screen.ch.join(''),/^parent/);
    assert.equal(session.reading,false);
    assert.throws(()=>handle.read(),/denied/);
    transport.send({name:'enter'});
    assert.equal((await ui.key()).name,'enter');
  });
  assert.equal(host.active,0);
  assert.ok(events().some(e=>e.reason==='HOST_REVOKED'));
});

test('recheck live policy, grants and operation before side effects and before releasing an async reply',async t=>{
  let allow = true, finish, launched = 0;
  const authorize = d=>d.action!=='service' || (allow && d.operation!=='write');
  const resources = {operations:['read','write'].map(operation=>({service:'network',operation,
    handle(){ launched++; return new Promise(resolve=>{finish=resolve;}); }}))};
  const {host,events} = setup(t,{authorize,resources});
  await host.catalog(caller).launch(id,async (_fn,{network,data})=>{
    await assert.rejects(network.call('write',{}),/denied/);
    const pending = network.call('read',{});
    assert.equal(launched,1);
    allow = false;
    finish('hidden-response');
    await assert.rejects(pending,/denied/);
    allow = true;
    assert.throws(()=>data.update(1,()=>{ allow=false; return 'hidden-value'; }),/denied/);
    allow = true;
    assert.equal(data.read().revision,0);
  });
  assert.equal(events().filter(e=>e.reason==='SERVICE_DENIED').length,3);
  assert.doesNotMatch(JSON.stringify(events()),/hidden/);
});

test('runtime authorization fails closed on policy faults and lost dependency permissions',async t=>{
  let state = 'allow';
  const {host} = setup(t,{authorize:d=>{
    if (state==='error') throw Error('operator secret');
    if (state==='async') return Promise.reject(Error('private'));
    return state!=='deny' || d.app!==lib;
  }});
  const catalog = host.catalog(caller);
  await assert.rejects(catalog.launch(id,(_app,{data})=>{
    state='deny';
    data.read();
  }),/denied/);
  for (state of ['deny','error','async']) {
    assert.deepEqual(catalog.discover(),[]);
    await assert.rejects(catalog.launch(id,()=>assert.fail()),/denied/);
  }
  assert.equal(host.active,0);
});

test('signature withdrawal or store change cancels idle sessions before further input',async t=>{
  for (const mode of ['trust','store']) {
    const {host,savePolicy,sig,local,bindings} = setup(t);
    const {session} = terminal(t);
    bindings.get(id).app = ui=>ui.key();
    const run = host.catalog(caller).launch(id,(app,s)=>runApp(session,app,s));
    assert.equal(session.reading,true);
    if (mode==='trust') {
      savePolicy({revoked:[sig.keyId]});
      assert.throws(()=>host.refresh(),/revoked/);
    } else {
      local.remove(id);
      host.refresh();
    }
    await assert.rejects(run);
    assert.equal(session.reading,false);
    assert.equal(host.active,0);
  }
});

test('capacity is charged until work ends, even after revocation, then reused',async t=>{
  const {host,events} = setup(t,{limits:{maxActive:2,maxPerCaller:1,maxPerApp:1}});
  const a = host.catalog(caller), b = host.catalog({...caller,user:'other'});
  let done;
  const pending = a.launch(id,()=>new Promise(resolve=>{done=resolve;}));
  await assert.rejects(a.launch(lib,()=>assert.fail()),/denied/);
  await assert.rejects(b.launch(id,()=>assert.fail()),/denied/);
  host.revoke(caller);
  await assert.rejects(a.launch(id,()=>assert.fail()),/denied/);
  assert.equal(host.active,1);
  done();
  await assert.rejects(pending);
  await a.launch(id,()=>1);
  assert.equal(host.active,0);
  assert.equal(events().filter(e=>e.reason==='INVOCATION_LIMIT').length,3);
});

test('a result returned after the deadline is rejected before the timer runs',async t=>{
  const {host,events} = setup(t,{limits:{maxDurationMs:60000}});
  const now = Date.now();
  t.mock.method(Date,'now',()=>now);
  await assert.rejects(host.catalog(caller).launch(id,()=>{
    Date.now.mock.mockImplementation(()=>now+60000);
    return 'late';
  }),/expired/);
  assert.equal(host.active,0);
  assert.equal(events().at(-1).outcome,'failed');
});

test('deadline, caller disconnect and shutdown withdraw authority and release transport reads',async t=>{
  for (const mode of ['deadline','disconnect','close']) {
    const ctl = new AbortController();
    const {host,bindings} = setup(t,{limits:{maxDurationMs:mode==='deadline' ? 60 : 30000}});
    const {session} = terminal(t);
    bindings.get(id).app = ui=>ui.key();
    const run = host.catalog({...caller,signal:ctl.signal}).launch(id,(app,s)=>runApp(session,app,s));
    if (mode==='disconnect') ctl.abort();
    if (mode==='close') host.close();
    await assert.rejects(run);
    assert.equal(host.active,0);
    assert.equal(session.reading,false);
  }
});

test('an unreadable audit stops an operation before the handler receives data',async t=>{
  let called = false;
  const {host,audit} = setup(t,{resources:{operations:[
    {service:'network',operation:'read',handle(){ called=true; return 'private'; }},
  ]}});
  await assert.rejects(host.catalog(caller).launch(id,async (_fn,{network})=>{
    const bytes = readFileSync(audit);
    bytes[2] ^= 1;
    writeFileSync(audit,bytes);
    await network.call('read',{});
  }));
  assert.equal(called,false);
  assert.equal(host.active,0);
});

test('session disconnect withdraws access even if the wrapper host omitted a caller signal',async t=>{
  const {host,bindings} = setup(t);
  const {session} = terminal(t);
  let handle, release;
  bindings.get(id).app = ui=>{
    handle = ui.services.data;
    return new Promise(resolve=>{release=resolve;});
  };
  const run = host.catalog(caller).launch(id,(app,s)=>runApp(session,app,s));
  session.close();
  assert.throws(()=>handle.read(),/denied/);
  assert.equal(host.active,1);
  release();
  await assert.rejects(run);
  assert.equal(host.active,0);
});

test('separate runtime logs can rotate between hosts without losing signed admission',async t=>{
  const {registry,bindings,audit,events} = setup(t);
  const approvals = events();
  for (const num of [1,2]) {
    const activity = audit+'.'+num;
    const host = createSecurityHost({registry,bindings,activity,authorize:()=>true});
    try { await host.catalog(caller).launch(id,(_fn,{data})=>data.read()); }
    finally { host.close(); }
    assert.deepEqual(openPermissionAudit(activity).read().map(r=>r.event.action),['launch','service','close']);
  }
  assert.deepEqual(events(),approvals);
});

test('the host polls a withdrawn signing key while the caller is waiting for input',async t=>{
  const {host,bindings,savePolicy,sig} = setup(t,{limits:{refreshMs:20,maxDurationMs:5000}});
  const {session} = terminal(t);
  bindings.get(id).app = ui=>ui.key();
  const run = host.catalog(caller).launch(id,(app,s)=>runApp(session,app,s));
  assert.equal(session.reading,true);
  savePolicy({revoked:[sig.keyId]});
  await assert.rejects(run);
  assert.equal(host.active,0);
  assert.equal(session.reading,false);
});

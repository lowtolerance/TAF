// Synthetic security-host workload. No network, application imports, operator
// configuration or existing stores. Key material lives only in this process.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {getEventListeners} from 'node:events';
import {mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setImmediate as turn} from 'node:timers/promises';
import {createRegistry,writeSnapshot} from '@lowtolerance/taf/registry';
import {createSecurityHost,openPermissionAudit,signSnapshot} from '@lowtolerance/taf/security';
import {createSettings,memorySettings} from '@lowtolerance/taf/settings';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {archive,entry} from './fixtures/tar.mjs';

const count = 200;
const id = 'bench.notes', version = '1.0.0', source = 'bench.local', publisher = 'bench.studio';
const grants = ['data','profile'];
const ms = value=>Math.round(value*100)/100;
function distribution(times) {
  assert.equal(times.length,count);
  times.sort((a,b)=>a-b);
  const pct = n=>ms(times[Math.ceil(n*count/100)-1]);
  return {samples:count,p50:pct(50),p95:pct(95),max:pct(100)};
}

function install(root) {
  const snapshot = join(root,'index.json'), trust = join(root,'trust.json');
  const descriptor = {schema:1,id,entry:'notes',label:'Notes',version,taf:'^1.3.0',requires:grants};
  writeFileSync(join(root,'notes.tgz'),archive(entry('app/taf.json',JSON.stringify(descriptor)),
    entry('app/payload.txt','The host supplies the only executable binding.')));
  const {sha256} = writeSnapshot(snapshot,{id:source,publisher,visibility:'private',archives:['notes.tgz']});
  const {publicKey,privateKey} = generateKeyPairSync('ed25519');
  const key = publicKey.export({type:'spki',format:'pem'});
  writeFileSync(trust,JSON.stringify({schema:1,publishers:[
    {id:publisher,sources:[source],namespaces:['bench'],keys:[key]},
  ]}));
  writeFileSync(snapshot+'.sig.json',JSON.stringify(signSnapshot(snapshot,privateKey,{expiresAt:Date.now()+600000})));
  const registry = {sources:[snapshot],pins:{[source]:sha256},trust,
    audit:join(root,'decisions.jsonl'),store:join(root,'store'),actor:'test-operator'};
  const packages = createRegistry(registry);
  const request = {id,version,source,grants};
  const review = packages.plan(request);
  assert.ok(review.ready && review.origin.proof);
  assert.deepEqual(review.candidate.grants,grants);
  const {candidate} = packages.apply(request,review.reviewId);
  return {registry,sha256:candidate.sha256};
}

async function measure(root) {
  const {registry,sha256} = install(root);
  const calls = [], launch = [], storage = [], scopes = [];
  const owners = new WeakMap(), adapter = memorySettings();
  // Time from starting catalog.launch to first entry into the trusted child.
  // Each child must occupy its own input reader until the entire group arrives.
  async function child(ui) {
    const c = owners.get(ui.services.data);
    launch.push(performance.now()-c.start);
    const identity = await ui.services.profile.call('identity',null);
    assert.deepEqual(identity,c.principal);
    const before = performance.now();
    const revision = ui.services.data.update(1,()=>identity,{expectedRevision:0});
    const saved = ui.services.data.read();
    storage.push(performance.now()-before);
    assert.equal(revision,1);
    assert.deepEqual(saved,{schema:1,revision:1,data:c.principal});
    assert.equal((await ui.key()).name,'enter');
  }

  const host = createSecurityHost({registry,
    bindings:new Map([[id,{app:child,version,entry:'notes',sha256}]]),
    authorize:q=>q.app===id && (q.action==='launch' || grants.includes(q.service)),
    limits:{maxActive:count,maxPerApp:count,maxPerCaller:1},
    resources:{adapter,operations:[{service:'profile',operation:'identity',handle(scope) {
      scopes.push(scope);
      return {tenant:scope.tenant,user:scope.user};
    }}]},
  });
  let failure;
  try {
    for (let i=0;i<count;i++) {
      const tr = new MemoryTransport({cells:true});
      const session = new TerminalSession(tr,{diagnostics:true});
      // Reuse every user ID in two different tenants.
      const principal = {tenant:'club'+i%2,user:'user'+Math.floor(i/2)};
      const catalog = host.catalog({...principal,signal:session.signal});
      calls.push({tr,session,principal,catalog,revoke:i%10===0});
    }
    const start = performance.now();
    for (const c of calls) {
      c.done = runApp(c.session,async ui=>{
        c.start = performance.now();
        try {
          await c.catalog.launch(id,(app,services)=>{
            c.handle = services.data;
            owners.set(c.handle,c);
            return ui.push(app,services);
          });
          assert.ok(!c.revoke);
        } catch (error) {
          if (!c.revoke || error.name!=='AbortError') throw error;
        }
        assert.ok(!ui.signal.aborted);
      });
      c.done.catch(error=>{failure ??= error;});
    }
    for (let i=0;!calls.every(c=>c.session.reading);i++) {
      if (failure) throw failure;
      assert.ok(i<100,'A caller failed to reach the input gate');
      await turn();
    }
    assert.equal(host.active,count);
    assert.equal(scopes.length,count);
    assert.equal(new Set(scopes.map(s=>s.generation)).size,count);
    for (const c of calls) {
      if (c.revoke) host.revoke({...c.principal,app:id});
      else c.tr.send({name:'enter'});
    }
    await Promise.all(calls.map(c=>c.done));
    const elapsedMs = ms(performance.now()-start);
    assert.equal(host.active,0);
    const settings = createSettings({adapter});
    // Independent storage, lifecycle and retained-handle checks outside timing.
    for (const {session,handle,principal} of calls) {
      assert.deepEqual(settings.open({...principal,app:id,kind:'data'}).read(),
        {schema:1,revision:1,data:principal});
      assert.equal(session.reading,false);
      assert.equal(session.queue.length,0);
      assert.equal(session.diagnostics.overflows,0);
      assert.equal(getEventListeners(session.signal,'abort').length,0);
      assert.throws(()=>handle.read(),/denied|expired/i);
    }
    for (const {signal} of scopes) {
      assert.ok(signal.aborted);
      assert.equal(getEventListeners(signal,'abort').length,0);
    }
    const records = openPermissionAudit(registry.audit).read();
    const events = (action,outcome)=>records.filter(r=>r.event.action===action && r.event.outcome===outcome).length;
    const revoked = calls.filter(c=>c.revoke).length;
    assert.equal(events('launch','allowed'),count);
    assert.equal(events('revoke','committed'),revoked);
    assert.equal(events('close','committed'),count-revoked);
    assert.equal(events('close','failed'),revoked);
    assert.equal(events('service','denied'),count);
    return {node:process.version,platform:process.platform,callers:count,revoked,elapsedMs,
      launchToChildMs:distribution(launch),dataUpdateAndReadMs:distribution(storage),
      retainedHandlesDenied:count,auditEntries:records.length,auditBytes:statSync(registry.audit).size};
  } finally {
    host.close();
    for (const c of calls) c.session.close();
    await Promise.allSettled(calls.map(c=>c.done));
    for (const c of calls) assert.deepEqual(c.tr.eventNames(),[]);
  }
}

const root = mkdtempSync(join(tmpdir(),'taf-security-'));
try {
  console.log(JSON.stringify(await measure(root)));
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:5});
}

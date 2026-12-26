import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createPackageStore,PackageError} from '@lowtolerance/taf/packages';
import {createRegistry,writeSnapshot} from '@lowtolerance/taf/registry';
import {openPermissionAudit,signSnapshot,verifySnapshot} from '@lowtolerance/taf/security';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

const app = {source:'club.apps',id:'example.notes',version:'1.0.0'};
const upgrade = {...app,version:'2.0.0',grants:['audio']};
const lib = {source:'team.deps',id:'lib.common',version:'1.0.0'};
const leaf = {...lib,id:'lib.storage'};
const pem = keys=>keys.publicKey.export({type:'spki',format:'pem'});
const write = (file,data)=>writeFileSync(file,JSON.stringify(data)+'\n');

function fixture(t,dependencies=false) {
  const root = mkdtempSync(join(tmpdir(),'taf security ü '));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  const path = name=>join(root,name);
  const store = path('local store'), trust = path('trusted.json'), audit = path('events.jsonl');
  const sources = [], pins = {}, policy = {schema:1,publishers:[]};
  const policyFile = value=>write(trust,value);
  function pack(name,{id,version},extra={}) {
    const m = {schema:1,taf:'^1.3.0',label:'Example',entry:'app',id,version,...extra};
    writeFileSync(path(name),archive(entry('pkg/taf.json',JSON.stringify(m)),
      entry('pkg/app.js','throw Error("PRIVATE-SENTINEL")')));
    return name;
  }
  function publish(source,publisher,namespace,archives) {
    const file = path(source+'.json'), sidecar = file+'.sig.json';
    const keys = generateKeyPairSync('ed25519');
    const {sha256,snapshot} = writeSnapshot(file,{id:source,publisher,visibility:'private',archives});
    const resign = (signer=keys,expiresAt=Date.now()+3600000)=>{
      const proof = signSnapshot(file,signer.privateKey,{expiresAt});
      write(sidecar,proof);
      return proof;
    };
    const rule = {id:publisher,keys:[pem(keys)],sources:[source],namespaces:[namespace]};
    policy.publishers.push(rule);
    pins[source] = sha256;
    sources.push(file);
    return {file,sidecar,snapshot,rule,resign,signature:resign()};
  }
  const primary = publish(app.source,'club.studio','example',[
    pack('notes.tgz',app,dependencies ? {dependencies:{[lib.id]:lib.version}} : {}),
    pack('upgrade.tgz',upgrade,{requires:['audio']}),
  ]);
  const library = dependencies && publish(lib.source,'team.studio','lib',[
    pack('lib.tgz',lib,{dependencies:{[leaf.id]:leaf.version}}),
    pack('leaf.tgz',leaf,{optional:['data']}),
  ]);
  policyFile(policy);
  const basic = {store,sources,pins};
  const config = {...basic,trust,audit,actor:'operator'};
  const registry = createRegistry(config);
  const events = ()=>openPermissionAudit(audit).read().map(r=>r.event);
  const local = createPackageStore(store);
  return {config,basic,registry,events,local,path,primary,library,policy,policyFile};
}

function approve(registry,request) {
  const plan = registry.plan(request);
  assert.ok(plan.ready,plan.blockers.join(', '));
  assert.deepEqual(registry.apply(request,plan.reviewId),plan);
  return plan;
}

test('signed plans record the reviewed publisher, store, grants, denial and final decision',t=>{
  const {registry,events,primary,policy,config,local} = fixture(t);
  const proof = verifySnapshot(primary.file,primary.signature,policy);
  const listing = registry.discover();
  assert.deepEqual(listing.sources[0].proof,proof);
  assert.equal(existsSync(config.audit),false);
  const first = approve(registry,app);
  const denied = registry.plan({...upgrade,grants:[]});
  assert.deepEqual(denied.blockers,['MISSING_GRANT']);
  assert.throws(()=>registry.apply({...upgrade,grants:[]},denied.reviewId),/Blocked/);
  assert.equal(local.list()[0].sha256,first.candidate.sha256);
  const next = approve(registry,upgrade);
  const log = events();
  assert.deepEqual(log.map(e=>[e.action,e.outcome]),[
    ['review','allowed'],['apply','allowed'],['apply','committed'],
    ['review','denied'],['apply','denied'],
    ['review','allowed'],['apply','allowed'],['apply','committed'],
  ]);
  assert.equal(log[3].reason,'MISSING_GRANT');
  assert.equal(log[4].reason,'BLOCKED');
  const receipt = log.at(-1);
  assert.match(receipt.storeId,/^[a-f0-9]{64}$/);
  assert.equal(receipt.storeId,log[0].storeId);
  assert.deepEqual(receipt,{action:'apply',outcome:'committed',actor:config.actor,storeId:receipt.storeId,
    publisher:primary.rule.id,source:app.source,keyId:proof.keyId,trustId:proof.trustId,
    snapshot:primary.signature.sha256,app:app.id,version:upgrade.version,sha256:next.candidate.sha256,
    reviewId:next.reviewId,previousGrants:[],grants:['audio']});
  const old = {...app,policy:{denyDowngrade:true}};
  const downgrade = registry.plan(old);
  assert.ok(downgrade.blockers.includes('DOWNGRADE_DENIED'));
  assert.throws(()=>registry.apply(old,downgrade.reviewId),/Blocked/);
  assert.deepEqual(local.list()[0].grants,['audio']);
  assert.deepEqual(registry.resolve({...app,version:upgrade.version}).steps,[]);
  assert.doesNotMatch(JSON.stringify(log),/PRIVATE-SENTINEL|BEGIN PUBLIC|taf security/);
});

test('operator, audit path and trust changes invalidate pending approvals independently',t=>{
  const {registry,config,events,path,policy,policyFile,local} = fixture(t);
  const review = registry.plan(app);
  const stale = options=>assert.throws(()=>createRegistry({...config,...options}).apply(app,review.reviewId),/changed/);
  stale({actor:'second'});
  assert.equal(events().at(-1).actor,'second');
  const audit = path('other.jsonl');
  stale({audit});
  assert.equal(openPermissionAudit(audit).read().at(-1).event.outcome,'denied');
  policyFile({...policy,publishers:[...policy.publishers,{id:'other.studio',namespaces:['games'],
    sources:['other.games'],keys:[pem(generateKeyPairSync('ed25519'))]}]});
  assert.throws(()=>registry.apply(app,review.reviewId),/changed/);
  assert.equal(events().at(-1).reason,'STALE_REVIEW');
  assert.deepEqual(local.list(),[]);
  const refreshed = approve(registry,app);
  assert.notEqual(review.origin.proof.trustId,refreshed.origin.proof.trustId);
  assert.equal(review.origin.proof.keyId,refreshed.origin.proof.keyId);
  assert.equal(review.candidate.sha256,refreshed.candidate.sha256);
});

test('signing key rotation requires fresh review and honors key and archive revocations',t=>{
  const {registry,primary,policy,policyFile,config,events} = fixture(t);
  const first = approve(registry,app);
  const replacement = generateKeyPairSync('ed25519');
  primary.rule.keys.push(pem(replacement));
  policyFile(policy);
  const old = registry.plan(upgrade);
  policy.revoked = [first.origin.proof.keyId];
  policyFile(policy);
  assert.throws(()=>registry.apply(upgrade,old.reviewId),/revoked/);
  assert.equal(events().at(-1).reason,'VERIFICATION_FAILED');
  const key = primary.resign(replacement).keyId;
  assert.throws(()=>registry.apply(upgrade,old.reviewId),/changed/);
  assert.deepEqual(registry.resolve(app).steps.map(s=>s.id),[app.id]);
  assert.equal(approve(registry,app).origin.proof.keyId,key);
  const plan = registry.plan(upgrade);
  const revoked = createRegistry({...config,revoked:[plan.candidate.sha256]});
  assert.deepEqual(revoked.discover({updatesOnly:true}).releases,[]);
  assert.throws(()=>revoked.apply(upgrade,plan.reviewId),/revoked/);
  assert.equal(events().at(-1).outcome,'denied');
  primary.resign(replacement,1);
  assert.throws(()=>registry.apply(upgrade,plan.reviewId),/expired/);
  assert.equal(events().at(-1).reason,'VERIFICATION_FAILED');
});

test('signed reviews enforce namespace and source ownership and never silently fall back to a pin',t=>{
  const {registry,primary,config,basic,events,policy,policyFile} = fixture(t);
  const browse = createRegistry({...basic,trust:config.trust});
  assert.ok(browse.discover().sources[0].proof);
  assert.throws(()=>browse.plan(app),PackageError);
  for (const partial of [{actor:'actor'},{audit:config.audit},{trust:config.trust,actor:'actor'},
    {trust:config.trust,audit:config.audit}]) assert.throws(()=>createRegistry({...basic,...partial}),PackageError);
  const review = registry.plan(app);
  for (const change of [{namespaces:['exam']},{sources:['club.other']}]) {
    policyFile({...policy,publishers:[{...primary.rule,...change}]});
    assert.throws(()=>registry.discover(),PackageError);
    assert.throws(()=>registry.apply(app,review.reviewId),PackageError);
    assert.equal(events().at(-1).reason,'VERIFICATION_FAILED');
  }
  policyFile(policy);
  rmSync(primary.sidecar);
  assert.throws(()=>registry.plan(app),/signature/);
  const unpinned = createRegistry({...config,pins:{}});
  const listing = unpinned.discover();
  assert.ok(!listing.sources[0].proof && !listing.releases[0].eligible);
  assert.throws(()=>unpinned.plan(app),/pin/);
  assert.equal(existsSync(config.store),false);
  const legacy = createRegistry(basic);
  assert.throws(()=>legacy.apply(app,review.reviewId),/changed/);
  assert.equal(approve(legacy,app).origin.proof,undefined);
  write(primary.sidecar,primary.signature);
  assert.deepEqual(registry.resolve(app).steps.map(s=>s.id),[app.id]);
});

test('signed dependency resolution re-reviews previously approved bytes after missing receipts or grant changes',t=>{
  const {registry,basic,library,events,local,config} = fixture(t,true);
  const legacy = createRegistry(basic);
  approve(legacy,leaf);
  approve(legacy,lib);
  const order = ()=>registry.resolve(app).steps.map(s=>s.id);
  assert.deepEqual(order(),[leaf.id,lib.id,app.id]);
  assert.ok(registry.plan(app).blockers.includes('UNAPPROVED_DEPENDENCY'));
  assert.ok(registry.plan(lib).blockers.includes('UNAPPROVED_DEPENDENCY'));
  const first = approve(registry,leaf);
  assert.deepEqual(order(),[lib.id,app.id]);
  approve(registry,lib);
  const pending = registry.plan(app);
  assert.ok(pending.ready);
  const missing = createRegistry({...config,sources:[config.sources[0]],pins:{[app.source]:config.pins[app.source]}});
  assert.deepEqual(missing.resolve(app).steps,[]);
  assert.ok(missing.resolve(app).blockers.some(b=>b.code==='MISSING_PIN'));
  assert.ok(missing.plan(app).blockers.includes('UNAPPROVED_DEPENDENCY'));
  const revoked = createRegistry({...config,revoked:[first.candidate.sha256]});
  assert.equal(revoked.resolve(app).blockers[0].code,'REVOKED');
  assert.ok(revoked.plan(app).blockers.includes('REVOKED_DEPENDENCY'));
  approve(legacy,{...leaf,grants:['data']});
  assert.deepEqual(order(),[leaf.id,app.id]);
  assert.ok(registry.plan(app).blockers.includes('UNAPPROVED_DEPENDENCY'));
  assert.throws(()=>registry.apply(app,pending.reviewId),PackageError);
  approve(registry,{...leaf,grants:['data']});
  approve(registry,app);
  assert.deepEqual(order(),[]);
  assert.equal(local.list().length,3);
  rmSync(library.sidecar);
  assert.throws(()=>registry.plan(app),/signature/);
  assert.equal(events().at(-1).reason,'VERIFICATION_FAILED');
});

test('malformed trust and detached proof files fail closed without disclosing content',t=>{
  const {registry,config,policy,primary,events} = fixture(t);
  const review = registry.plan(app);
  let denials = 0;
  for (const [file,data,limit] of [[config.trust,policy,512*1024],[primary.sidecar,primary.signature,4096]]) {
    const json = JSON.stringify(data);
    for (const bad of [json.replace('"schema":','"\\u0073chema":1,"schema":'),
      '{"PRIVATE-SENTINEL":',Buffer.from([0xff]),json+' '.repeat(limit)]) {
      writeFileSync(file,bad);
      assert.throws(()=>registry.apply(app,review.reviewId),error=>error instanceof PackageError &&
        !/PRIVATE-SENTINEL|BEGIN PUBLIC|taf security/.test(error.message));
      denials++;
    }
    write(file,data);
  }
  assert.equal(events().filter(e=>e.outcome==='denied' && e.reason==='VERIFICATION_FAILED').length,denials);
  assert.equal(existsSync(config.store),false);
  writeFileSync(config.audit,'PRIVATE-SENTINEL');
  assert.throws(()=>registry.apply(app,review.reviewId),PackageError);
  assert.equal(existsSync(config.store),false);
});

test('a rejected store commit leaves a failed intent and requires reconciliation before admission',t=>{
  const {registry,config,events} = fixture(t);
  approve(registry,app);
  const request = registry.plan(upgrade);
  const file = join(config.store,'taf-store.json'), before = readFileSync(file);
  const lock = join(config.store,'.taf-writer');
  writeFileSync(lock,'in use');
  assert.throws(()=>registry.apply(upgrade,request.reviewId),/locked/);
  assert.deepEqual(readFileSync(file),before);
  assert.deepEqual(events().slice(-2).map(e=>[e.action,e.outcome,e.reason]),[
    ['apply','allowed',undefined],['apply','failed','STORE_REJECTED'],
  ]);
  rmSync(lock);
  assert.deepEqual(registry.resolve(app).steps.map(s=>s.id),[app.id]);
  approve(registry,app);
  assert.deepEqual(registry.resolve(app).steps,[]);
});

test('a lost approval log or missing review ID cannot authorize a signed apply',t=>{
  const {registry,config} = fixture(t);
  const review = registry.plan(app);
  rmSync(config.audit);
  const restarted = createRegistry(config);
  assert.throws(()=>restarted.apply(app,review.reviewId),/recorded review/);
  assert.throws(()=>restarted.apply(app),PackageError);
  assert.deepEqual(openPermissionAudit(config.audit).read().map(e=>e.event.reason),
    ['MISSING_REVIEW','VERIFICATION_FAILED']);
  assert.equal(existsSync(config.store),false);
  approve(restarted,app);
});

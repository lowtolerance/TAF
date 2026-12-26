import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import fs,{existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createPackageStore} from '@lowtolerance/taf/packages';
import {writeSnapshot} from '@lowtolerance/taf/registry';
import {registryCommand} from '../../src/dev/registry.js';
import {openPermissionAudit} from '../../src/security/audit.js';
import {signSnapshot} from '../../src/security/publishers.js';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

const cli = fileURLToPath(new URL('../../src/dev/cli.js',import.meta.url));
const publisher = 'studio.crew', source = 'studio.preview', actor = 'private-sentinel';
const secret = /private-sentinel|BEGIN PUBLIC KEY|[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f]/;

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'taf operator ü '));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const file = join(dir,'index.json'), store = join(dir,'local store');
  const audit = join(dir,'events.jsonl'), trust = join(dir,'policy.json');
  const manifest = {schema:1,id:'club.notes',version:'1.0.0',entry:'notes',label:'Notes',taf:'^1.3.0',requires:['data']};
  writeFileSync(join(dir,'app.tgz'),archive(entry('pkg/taf.json',JSON.stringify(manifest)),
    entry('pkg/app.js','throw Error("private-sentinel")')));
  const {sha256} = writeSnapshot(file,{id:source,publisher,visibility:'private',archives:['app.tgz']});
  const {publicKey,privateKey} = generateKeyPairSync('ed25519');
  const key = publicKey.export({type:'spki',format:'pem'});
  const signature = signSnapshot(file,privateKey,{expiresAt:Date.now()+600000});
  writeFileSync(file+'.sig.json',JSON.stringify(signature));
  const policy = {schema:1,publishers:[{id:publisher,namespaces:['club'],sources:[source],keys:[key]}]};
  writeFileSync(trust,JSON.stringify(policy));
  const sources = ['--source',file,'--pin',source+'='+sha256];
  const selection = [manifest.id+'@1.0.0','--from',source,...sources,'--trust',trust];
  const signed = [...selection,'--store',store,'--audit',audit,'--actor',actor];
  const request = [...signed,'--grant','data'];
  return {dir,file,audit,trust,store,policy,signature,sources,selection,signed,request};
}

function json(ok,...args) {
  const result = registryCommand([...args,'--json']);
  assert.doesNotMatch(result.text,secret);
  const data = JSON.parse(result.text);
  assert.equal(result.ok,ok,result.text);
  assert.equal(data.ok,ok);
  assert.equal(data.schema,1);
  return data;
}

function shell(status,...args) {
  const result = spawnSync(process.execPath,[cli,'registry',...args],{encoding:'utf8',timeout:20000});
  assert.ifError(result.error);
  assert.equal(result.status,status,result.stderr+result.stdout);
  assert.equal(result.stderr,'');
  assert.doesNotMatch(result.stdout,secret);
  return result.stdout;
}

test('signed CLI separates publisher checks, store review, stale operator and audited commit',t=>{
  const {sources,audit,trust,store,selection,signed,request,signature} = fixture(t);
  const list = [...sources,'--trust',trust];
  const proof = json(true,'list',...list).sources[0].proof;
  assert.equal(proof.keyId,signature.keyId);
  assert.equal(proof.expiresAt,signature.expiresAt);
  const text = shell(0,'list',...list);
  assert.match(text,/verified publisher studio.crew/);
  for (const field of ['keyId','trustId','expiresAt']) assert.ok(text.includes(String(proof[field])));
  assert.equal(json(true,'resolve',...selection).steps.length,1);
  assert.equal(existsSync(audit),false);
  const blocked = json(false,'plan',...signed);
  assert.deepEqual(blocked.plan.blockers,['MISSING_GRANT']);
  const report = shell(0,'plan',...request);
  assert.match(report,/permission audit/);
  assert.doesNotMatch(report,/No changes made/);
  assert.equal(existsSync(store),false);
  const read = ()=>openPermissionAudit(audit).read();
  const review = read().at(-1).event;
  assert.equal(review.actor,actor);
  assert.equal(review.outcome,'allowed');
  assert.ok(report.includes(review.reviewId));
  const apply = [...request,'--approve',review.reviewId];
  const stale = json(false,'apply',...apply.map(v=>v===actor ? 'other' : v));
  assert.match(stale.error.message,/changed/);
  assert.equal(existsSync(store),false);
  const result = JSON.parse(shell(0,'apply',...apply,'--json'));
  assert.ok(result.applied);
  assert.deepEqual(result.plan.origin.proof,proof);
  assert.deepEqual(json(true,'resolve',...signed).steps,[]);
  const entries = read();
  assert.equal(entries.at(-1).event.outcome,'committed');
  const head = entries.at(-1).hash;
  const summary = JSON.parse(shell(0,'audit',audit,'--json')).audit;
  assert.deepEqual(summary,{count:5,head,outcomes:{allowed:2,denied:2,failed:0,committed:1}});
  const human = shell(0,'audit',audit);
  assert.ok(human.includes(head));
  assert.match(human,/checkpoint/);
  assert.doesNotMatch(human,/club\.notes|studio\.crew/);
});

test('withdrawn keys, malformed signatures and a damaged log prevent signed writes',t=>{
  const {file,request,signature,policy,audit,trust,store} = fixture(t);
  const {plan} = json(true,'plan',...request);
  const apply = ['apply',...request,'--approve',plan.reviewId];
  writeFileSync(trust,JSON.stringify({...policy,revoked:[signature.keyId]}));
  assert.match(json(false,...apply).error.message,/revoked/);
  writeFileSync(trust,JSON.stringify(policy));
  writeFileSync(file+'.sig.json','{"signature":"private-sentinel","signature":false}');
  assert.equal(json(false,...apply).error.code,'TAF_REGISTRY');
  writeFileSync(file+'.sig.json',JSON.stringify(signature));
  assert.deepEqual(openPermissionAudit(audit).read().map(r=>r.event.outcome),['allowed','denied','denied']);
  const damaged = readFileSync(audit,'utf8').replace('allowed','denied');
  writeFileSync(audit,damaged);
  assert.match(json(false,'audit',audit).error.message,/damaged/);
  assert.match(json(false,...apply).error.message,/damaged/);
  assert.equal(readFileSync(audit,'utf8'),damaged);
  assert.equal(existsSync(store),false);
});

test('a failed final audit append reports the committed store mutation explicitly',t=>{
  const {request,audit,store} = fixture(t);
  const {plan} = json(true,'plan',...request);
  const open = fs.openSync;
  let appends = 0;
  // Fail the second append after the intent has been fsynced and the store
  // has changed. This test process alone owns the patched builtin.
  try {
    fs.openSync = (file,flags,...rest)=>{
      if (file===audit && (flags & fs.constants.O_APPEND) && ++appends===2)
        throw Error('private-sentinel');
      return open(file,flags,...rest);
    };
    syncBuiltinESMExports();
    const result = json(false,'apply',...request,'--approve',plan.reviewId);
    assert.equal(result.error.code,'TAF_AUDIT_COMMIT');
    assert.equal(result.applied,true);
    assert.match(result.error.message,/reconcile/);
  } finally {
    fs.openSync = open;
    syncBuiltinESMExports();
  }
  assert.equal(createPackageStore(store).list().length,1);
  assert.equal(openPermissionAudit(audit).read().at(-1).event.outcome,'allowed');
});

test('security options reject missing, duplicate or unsafe fields without revealing inputs',t=>{
  const {sources,selection,audit,store,signed,trust} = fixture(t);
  assert.equal(json(false,'audit',audit).error.code,'TAF_REGISTRY');
  for (const args of [
    ['audit'],['audit',audit,'extra'],['audit','https://private-sentinel/log'],['audit',audit,'--store',store],
    ['list',...sources,'--actor',actor],['list',...sources,'--trust',trust,'--trust',trust],
    ['plan',...selection,'--store',store],['plan',...signed,'--audit',audit],
    ['resolve',...selection,'--store',store],['resolve',...selection,'--actor',actor,'--audit',audit],
    ['plan',...signed.map(v=>v===actor ? actor+'\x1b[2J' : v)],
    ['plan',...selection.slice(0,-2),'--store',store,'--actor',actor,'--audit',audit],
    ['plan',...signed,'--trust',trust],['plan',...signed.map(v=>v===trust ? '//private-sentinel/path' : v)],
  ]) assert.equal(json(false,...args).error.code,'TAF_OPTIONS');
  assert.equal(existsSync(store),false);
  assert.equal(existsSync(audit),false);
});

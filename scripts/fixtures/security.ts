// Public API only, isolated in the packed consumer's disposable directory.
// An ephemeral publisher signs the known Reader fixture from this checkout.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {createRegistry,writeSnapshot} from '@lowtolerance/taf/registry';
import {createSecurityHost,openPermissionAudit,signSnapshot,verifySnapshot,
  type PublisherTrust,type SecurityHostOptions,type BoundApplication} from '@lowtolerance/taf/security';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

const source = 'test.board',publisher = 'example.studio',file = 'signed.json';
const trust = 'operators.json',audit = 'permissions.jsonl',store = 'signed store';
const {privateKey,publicKey} = generateKeyPairSync('ed25519');
const policy:PublisherTrust = {schema:1,publishers:[{id:publisher,
  namespaces:['example'],sources:[source],keys:[publicKey.export({type:'spki',format:'pem'}).toString()]}]};
const repo = writeSnapshot(file,{id:source,publisher,visibility:'private',archives:[process.argv[2]]});
const signature = signSnapshot(file,privateKey,{expiresAt:Date.now()+600000});
writeFileSync(trust,JSON.stringify(policy));
writeFileSync(file+'.sig.json',JSON.stringify(signature));
const proof = verifySnapshot(file,signature,policy);
const options = {store,trust,audit,actor:'operator',sources:[file],pins:{[source]:repo.sha256}};
const registry = createRegistry(options);
const {manifest:{id,version,entry},sha256} = repo.snapshot.releases[0];
const request = {id,version,source,sha256};
const review = registry.plan(request);
assert.deepEqual(review.origin.proof,proof);
assert.equal(registry.apply(request,review.reviewId).ready,true);

const app:BoundApplication = async ui=>{
  assert.deepEqual(Object.keys(ui.services),[]);
  return ui.key();
};
const config:SecurityHostOptions = {
  registry:options,bindings:new Map([[id,{app,entry,version,sha256}]]),
  authorize:rule=>rule.action==='launch' && rule.user==='permitted',
};
const host = createSecurityHost(config);
const session = new TerminalSession(new MemoryTransport({cells:true}));
try {
  const tenant = 'studio';
  assert.deepEqual(host.catalog({tenant,user:'other'}).discover(),[]);
  const catalog = host.catalog({tenant,user:'permitted'});
  assert.equal(catalog.describe(id)?.sha256,sha256);
  const pending = catalog.launch(id,(child,services)=>runApp(session,child,services));
  assert.equal(session.reading,true);
  writeFileSync(trust,JSON.stringify({...policy,revoked:[signature.keyId]}));
  assert.throws(()=>host.refresh(),/revoked/);
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(session.reading,false);
  assert.equal(host.active,0);
  const events = openPermissionAudit(audit).read();
  assert.ok(events.some(({event:e})=>e.action==='revoke' && e.reason==='VERIFICATION_FAILED'));
  assert.ok(events.every(({seq},i)=>seq===i+1));
  console.log('Installed W7 verified signed admission, caller denial, key withdrawal, cancelled input and audit.');
} finally {
  session.close();
  host.close();
}

// Disposable operator and publisher. The archives contain only fixture data.
// Every executable binding comes from the test, never from a package.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRegistry,writeSnapshot} from '@lowtolerance/taf/registry';
import {createSecurityHost,openPermissionAudit,signSnapshot} from '@lowtolerance/taf/security';
import {archive,entry} from './tar.mjs';

export function intentHost({apps,authorize=()=>true,intents,limits,resources}) {
  const root = mkdtempSync(join(tmpdir(),'taf intents '));
  let host;
  function close() {
    try { host?.close(); }
    finally { rmSync(root,{recursive:true,force:true,maxRetries:5}); }
  }
  try {
    const file = join(root,'apps.json'), trust = join(root,'trust.json');
    const source = 'fixture.apps', publisher = 'fixture.studio', version = '1.0.0';
    const namespaces = new Set();
    const archives = Object.entries(apps).map(([id,{actions=[],grants=['intents']}],i)=>{
      namespaces.add(id.split('.')[0]);
      const descriptor = {schema:1,id,entry:'main',label:id.slice(0,32),version,taf:'^1.3.0',
        requires:grants,actions};
      const name = 'app-'+i+'.tgz';
      writeFileSync(join(root,name),archive(entry('app/taf.json',JSON.stringify(descriptor)),
        entry('app/fixture.txt','Signed test data')));
      return name;
    });
    const {snapshot,sha256} = writeSnapshot(file,{id:source,publisher,visibility:'private',archives});
    const {privateKey,publicKey} = generateKeyPairSync('ed25519');
    const proof = signSnapshot(file,privateKey,{expiresAt:Date.now()+600000});
    writeFileSync(file+'.sig.json',JSON.stringify(proof));
    const rule = {id:publisher,namespaces:[...namespaces],sources:[source],
      keys:[publicKey.export({format:'pem',type:'spki'})]};
    const writeTrust = revoked=>writeFileSync(trust,JSON.stringify({schema:1,publishers:[rule],revoked}));
    writeTrust([]);
    const registry = {sources:[file],pins:{[source]:sha256},trust,store:join(root,'store'),
      actor:'operator',audit:join(root,'decisions.jsonl')};
    const installer = createRegistry(registry), bindings = new Map();
    for (const {manifest:{id,entry,requires},sha256} of snapshot.releases) {
      const request = {source,id,version,sha256,grants:requires};
      const review = installer.plan(request);
      assert.ok(review.ready && review.origin.proof,review.blockers.join(','));
      installer.apply(request,review.reviewId);
      bindings.set(id,{entry,version,sha256,app:apps[id].app});
    }
    const activity = join(root,'activity.jsonl');
    host = createSecurityHost({registry,activity,bindings,authorize,intents,limits,resources});
    const events = ()=>openPermissionAudit(activity).read().map(r=>r.event);
    return {host,events,bindings,registry,activity,withdraw:()=>writeTrust([proof.keyId]),close};
  } catch (error) {
    close();
    throw error;
  }
}

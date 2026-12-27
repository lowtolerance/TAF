// Disposable operator host. Keep this object in authenticated host code.
// Only the host's successful qualifyProject job supplies report and bytes.
// Never accept qualification reports, actor IDs or bindings from Studio.
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {isPromise} from 'node:util/types';
import {createPackageStore} from '@lowtolerance/taf/packages';
import {createRegistry,writeSnapshot} from '@lowtolerance/taf/registry';
import {createSecurityHost,signSnapshot} from '@lowtolerance/taf/security';

const source='studio.private', publisher='studio.operator', target='1.4.0';
const principal=value=>typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(value);
const digest=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
const write=(file,data)=>writeFileSync(file,data,{mode:0o600,flag:'wx'});
const remove=dir=>rmSync(dir,{recursive:true,force:true,maxRetries:5});
const denied=()=>Error('Studio review denied.');

function qualified(report,bytes,app) {
  const {manifest,bundle,checks,captures}=report ?? {};
  if (report?.schema!==1 || report.target!==target || manifest?.id!==app ||
      !isDeepStrictEqual(checks,['options','manifest','build','tests','ansi','web','package']) ||
      !Array.isArray(captures) || captures.length!==2 ||
      !['ansi','web'].every((profile,i)=>captures[i]?.profile===profile && digest(captures[i].frameSha256)) ||
      !digest(bundle?.sha256) || !(bytes instanceof Uint8Array) ||
      bytes.byteLength!==bundle.size || bytes.byteLength>1024*1024) throw denied();
  return bundle.sha256;
}

// One author, exact app ID and independent operator per test store. No
// runtime services, dependency installation or outside registry sources.
export function createStudioReview({tenant,user,app,reviewer,authorize}) {
  if (![tenant,user,reviewer].every(principal) || reviewer===user || typeof authorize!=='function' ||
      typeof app!=='string' || app.length>128 || !/^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(app))
    throw denied();

  const releases=new Map();
  let keys=generateKeyPairSync('ed25519'), running, closing;
  const root=mkdtempSync(join(realpathSync(tmpdir()),'taf-studio-review-'));
  const trust=join(root,'trust.json'), store=join(root,'store'), audit=join(root,'decisions.jsonl');
  const packages=createPackageStore(store,{target});
  try {
    write(trust,JSON.stringify({schema:1,publishers:[{id:publisher,sources:[source],namespaces:[app],
      keys:[keys.publicKey.export({type:'spki',format:'pem'})]}]}));
  } catch (error) { remove(root); throw error; }

  function allowed(actor,action,sha256) {
    if (!keys) return false;
    try {
      const answer=authorize(Object.freeze({tenant,user:actor,app,action,sha256}));
      if (isPromise(answer)) answer.catch(()=>{});
      return answer===true && !!keys;
    } catch { return false; }
  }
  function operator(action,sha256) {
    if (!allowed(reviewer,action,sha256)) throw denied();
  }
  function select(action,sha256) {
    operator(action,sha256);
    const release=releases.get(sha256);
    if (!release || !allowed(user,'submit',sha256)) throw denied();
    return release;
  }
  function submit(report,bytes,signal) {
    signal?.throwIfAborted();
    const sha256=qualified(report,bytes,app);
    if (!allowed(user,'submit',sha256)) throw denied();
    signal?.throwIfAborted();
    const {version}=report.manifest;
    if (releases.size>=8 || [...releases.values()].some(r=>r.ticket.version===version))
      throw Error('Review queue full or version already submitted.');
    const dir=mkdtempSync(join(root,'release-'));
    try {
      // Neither a path nor an archive filename from the project is used.
      const file=join(dir,'release.tgz'), snapshot=join(dir,'index.json');
      write(file,bytes);
      const checked=packages.review(file,{sha256});
      if (!isDeepStrictEqual(checked.manifest,report.manifest) || checked.files!==report.bundle.files)
        throw denied();
      const index=writeSnapshot(snapshot,{id:source,publisher,visibility:'private',archives:['release.tgz']});
      if (index.snapshot.releases[0].sha256!==sha256) throw denied();
      write(snapshot+'.sig.json',JSON.stringify(signSnapshot(snapshot,keys.privateKey,{expiresAt:Date.now()+3600000})));
      const registry={sources:[snapshot],pins:{[source]:index.sha256},trust,store,audit,target,actor:reviewer};
      const ticket=Object.freeze({id:app,version,sha256});
      releases.set(sha256,{ticket,registry,request:{...ticket,source,grants:[]}});
      return ticket;
    } catch (error) { remove(dir); throw error; }
  }

  return Object.freeze({
    submit,
    submissions() { operator('list'); return [...releases.values()].map(r=>r.ticket); },
    list() { operator('list'); return packages.list(); },
    plan(sha256) {
      const {registry,request}=select('plan',sha256);
      return createRegistry(registry).plan(request);
    },
    // A rollback is a new signed plan and approval for an older digest.
    approve(sha256,reviewId) {
      const {registry,request}=select('approve',sha256);
      if (running) throw denied();
      return createRegistry(registry).apply(request,reviewId);
    },
    // Only a separately supplied trusted function may run. Recheck the
    // receipt, digest, entry, version and caller when launching it.
    async launch(caller,binding,push) {
      const release=releases.get(binding?.sha256);
      if (running || !keys || caller?.tenant!==tenant || !release || typeof push!=='function') throw denied();
      const host=createSecurityHost({registry:release.registry,bindings:new Map([[app,{...binding}]]),
        authorize:q=>q.action==='launch' && q.tenant===tenant && q.app===app && allowed(q.user,'launch',q.sha256)});
      const done=Promise.withResolvers();
      running={host,finished:done.promise};
      try { return await host.catalog(caller).launch(app,push); }
      finally {
        host.close();
        running=undefined;
        done.resolve();
      }
    },
    close() {
      if (!closing) {
        // Withdraw authority now. Keep the audit directory until the
        // interrupted launch finishes its own cleanup and final receipt.
        keys=undefined;
        releases.clear();
        closing=Promise.resolve(running?.finished).then(()=>remove(root));
        running?.host.close();
      }
      return closing;
    },
  });
}

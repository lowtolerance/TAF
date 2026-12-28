// Node-only operator API. Runtime discovery of authorized, launchable apps
// remains the job of the caller's PackageStore.catalog().
import {checkDirectory,localPath} from './paths.js';
import {isProxy} from 'node:util/types';
import {check,digest,PackageError} from '../packages/files.js';
import {createPackageStore} from '../packages/store.js';
import {supportedTarget,compareVersions,compatible} from '../services/versions.js';
import {signedOptions,proofFor,approved,writeDecision} from './signed.js';
import {readSnapshot,sibling} from './snapshot.js';
import {indexOffers,resolveDependencies,sameDescriptor} from './resolve.js';

export {readSnapshot,writeSnapshot} from './snapshot.js';

const dotted = s => typeof s==='string' && s.length<=128 && /^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(s);
const compare = (a,b)=>a===b ? 0 : a<b ? -1 : 1;
const key = m=>m.id+'@'+m.version;
const invalid = 'Expected plain registry options with known fields';
function record(input,keys) {
  check(input && typeof input==='object' && !isProxy(input) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(input)),invalid);
  const result = Object.create(null);
  for (const name of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input,name);
    check(typeof name==='string' && (!keys || keys.includes(name)) && field.enumerable &&
      Object.hasOwn(field,'value'),invalid);
    result[name] = field.value;
  }
  return result;
}

function unique(input,limit,normalize,message) {
  check(!isProxy(input) && Array.isArray(input) && input.length<=limit &&
    Reflect.ownKeys(input).length===input.length+1,message);
  const values = new Set();
  for (let i=0;i<input.length;i++) {
    const field = Object.getOwnPropertyDescriptor(input,i);
    check(field?.enumerable && Object.hasOwn(field,'value'),message);
    const value = normalize(field.value);
    check(!values.has(value),message);
    values.add(value);
  }
  return [...values].sort();
}

function hash(value) {
  check(typeof value==='string' && /^[a-f0-9]{64}$/i.test(value),'Expected a 64-digit SHA-256 digest');
  return value.toLowerCase();
}

// Capture operator configuration as data, independently of snapshot content.
function configuration(options) {
  const settings = record(options,['sources','pins','revoked','target','store','trust','audit','actor']);
  const {sources,pins={},revoked=[],target='1.3.0',store} = settings;
  check(supportedTarget(target),'Unsupported package compatibility target');
  const paths = unique(sources,8,path=>{
    const file = localPath(path);
    check(!/[\\/]$/.test(path),'Expected a local snapshot file');
    return file;
  },'Supply one to eight distinct snapshot paths');
  check(paths.length,'Supply at least one snapshot');
  const trusted = new Map();
  for (const [id,value] of Object.entries(record(pins))) {
    check(dotted(id) && trusted.size<paths.length,'Expected one matching source per snapshot pin');
    trusted.set(id,hash(value));
  }
  const denied = unique(revoked,4096,hash,'Supply at most 4096 distinct revoked archive digests');
  const directory = store===undefined ? undefined : localPath(store);
  return {paths,trusted,target,directory,revoked:new Set(denied),...signedOptions(settings,directory,target),
    store:directory && createPackageStore(directory,{target})};
}

// Read again on every operation. Neither search filters nor source order may
// conceal a conflict between two trusted snapshots. An unpinned source can
// be browsed but cannot supply a dependency or vote on an identity.
function scan({paths,trusted,target,revoked,directory,loadTrust}) {
  const policy = loadTrust?.();
  if (directory) checkDirectory(directory,true);
  const origins = new Map(), records = [];
  for (const path of paths) {
    const {snapshot,sha256} = readSnapshot(path);
    const {id,publisher,visibility,releases} = snapshot;
    check(!origins.has(id),'Duplicate repository ID. Select one snapshot per source');
    const pinned = trusted.has(id);
    check(!pinned || trusted.get(id)===sha256,'Snapshot digest changed. Verify the source before updating its pin');
    const proof = policy && pinned ? proofFor(path,{snapshot,sha256},policy) : undefined;
    const origin = Object.freeze({id,publisher,visibility,sha256,pinned,...proof && {proof}});
    origins.set(id,origin);
    for (const release of releases) records.push({...release,path,source:id,pinned,
      compatible:compatible(release.manifest.taf,target),revoked:revoked.has(release.sha256)});
  }
  for (const id of trusted.keys()) check(origins.has(id),'No matching snapshot for a pinned repository');
  const sources = Object.freeze([...origins.values()].sort((a,b)=>compare(a.id,b.id)));
  const pinned = records.filter(item=>item.pinned);
  return {origins,sources,records,pinned,...indexOffers(pinned,revoked)};
}

function discover(config,query) {
  const {id,search='',compatibleOnly=false,updatesOnly=false} =
    record(query,['id','search','compatibleOnly','updatesOnly']);
  check(id===undefined || dotted(id),'Expected a dotted application ID');
  check(typeof search==='string' && /^[ -~]{0,128}$/.test(search),'Expected at most 128 printable ASCII search characters');
  check(typeof compatibleOnly==='boolean' && typeof updatesOnly==='boolean',invalid);
  check(!updatesOnly || config.store,'Update discovery requires a package store');
  const term = search.trim().toLowerCase();
  const {sources,records,origins,ambiguous} = scan(config);
  const active = new Map(config.store?.list().map(({manifest:m,sha256})=>
    [m.id,Object.freeze({version:m.version,sha256})]));
  const releases = [];
  for (const {manifest:m,source,sha256,size,pinned,compatible,revoked} of records) {
    if ((id && m.id!==id) || (compatibleOnly && !compatible)) continue;
    if (term && ![m.id,m.label,source,origins.get(source).publisher].some(s=>s.toLowerCase().includes(term))) continue;
    const installed = active.get(m.id);
    const conflict = ambiguous.has(key(m));
    const eligible = pinned && compatible && !revoked && !conflict;
    const update = !!installed && eligible && compareVersions(m.version,installed.version)>0;
    if (updatesOnly && !update) continue;
    releases.push(Object.freeze({source,manifest:m,sha256,size,pinned,compatible,revoked,
      ambiguous:conflict,eligible,update,...installed && {installed}}));
  }
  releases.sort((a,b)=>compare(a.manifest.id,b.manifest.id) ||
    compareVersions(b.manifest.version,a.manifest.version) || compare(a.source,b.source));
  return Object.freeze({sources,releases:Object.freeze(releases)});
}

function select(state,request) {
  const {id,version,source} = request;
  const offer = state.records.find(r=>r.source===source && r.manifest.id===id && r.manifest.version===version);
  check(offer,'Select an exact application ID, version and repository from the catalog');
  check(request.sha256===undefined || hash(request.sha256)===offer.sha256,
    'Resolved archive digest changed. Resolve dependencies again');
  check(offer.pinned,'Verify and pin this repository before selecting a release');
  check(!offer.revoked,'This archive has been revoked');
  check(offer.compatible,'Release is incompatible with the selected TAF target');
  check(!state.ambiguous.has(key(offer.manifest)),'Ambiguous release. Resolve conflicting pinned snapshots first');
  return offer;
}

function prepare(config,input) {
  check(config.store,'Package review requires a store directory');
  const request = record(input,['source','id','version','sha256','grants','policy']);
  const state = scan(config);
  const offer = select(state,request);
  const origin = state.origins.get(offer.source);
  const change = {action:'install',file:sibling(offer.path,offer.file),sha256:offer.sha256,
    grants:request.grants,policy:request.policy};
  const plan = config.store.plan(change);
  check(sameDescriptor(plan.candidate,offer),
    'Snapshot metadata does not match the verified archive');

  const blockers = new Set(plan.blockers);
  const admitted = approved(config,state);
  for (const pin of plan.resolved) {
    if (admitted && !admitted(pin)) blockers.add('UNAPPROVED_DEPENDENCY');
    if (config.revoked.has(pin.sha256)) blockers.add('REVOKED_DEPENDENCY');
    const advertised = state.offers.get(key(pin));
    if (state.ambiguous.has(key(pin)) || (advertised &&
        (advertised.sha256!==pin.sha256 || !sameDescriptor(pin,advertised))))
      blockers.add('DEPENDENCY_SOURCE_CONFLICT');
  }
  // Bind the store decision to this origin and the full trust policy. The
  // store checks the same bytes, graph, grants and index under its writer lock.
  const reviewId = digest(JSON.stringify(['taf-registry-review-v1',plan.reviewId,origin.id,
    state.sources.filter(s=>s.pinned),[...config.revoked],...(config.audit ? [config.actor,digest(config.auditPath)] : [])]));
  const result = Object.freeze({...plan,origin,reviewId,ready:!blockers.size,
    blockers:Object.freeze([...blockers].sort())});
  return {result,change,storeReviewId:plan.reviewId};
}

function decide(config,input,action,approval) {
  let prepared;
  try {
    if (action==='apply') approval = hash(approval);
    prepared = prepare(config,input);
  }
  catch (error) {
    if (config.audit) {
      const app = input && typeof input==='object' && !isProxy(input) &&
        Object.getOwnPropertyDescriptor(input,'id')?.value;
      if (dotted(app)) config.audit.record({action,outcome:'denied',actor:config.actor,
        storeId:config.storeId,app,reason:'VERIFICATION_FAILED'});
    }
    throw error;
  }
  const {result,change,storeReviewId} = prepared;
  const record = (outcome,reason)=>writeDecision(config,result,action,outcome,reason);
  if (action==='review') {
    if (result.ready) record('allowed');
    else record('denied',result.blockers[0]);
    return result;
  }
  if (approval!==result.reviewId || !result.ready) {
    record('denied',result.ready ? 'STALE_REVIEW' : 'BLOCKED');
    throw new PackageError(result.ready ? 'Registry plan changed. Review the release again' :
      'Blocked registry plan. Resolve all blockers and review again');
  }
  // On the signed path the operator must also have recorded this exact
  // review in the selected log. A missing or rotated log needs a new review.
  if (config.audit) {
    const last = config.audit.read().findLast(({event:e})=>e.actor===config.actor &&
      e.storeId===config.storeId && e.reviewId===approval && e.outcome==='allowed');
    if (last?.event.action!=='review') {
      record('denied','MISSING_REVIEW');
      throw new PackageError('No matching recorded review. Review the release again');
    }
  }
  record('allowed');
  try {
    if (result.origin.proof) check(Date.now()<result.origin.proof.expiresAt,'Publisher signature expired');
    config.store.apply(change,storeReviewId);
  } catch (error) {
    record('failed','STORE_REJECTED');
    throw error;
  }
  try { record('committed'); }
  catch { throw Object.assign(new PackageError('Store changed but audit commit failed. Suspend launches and reconcile before retrying'),
    {code:'TAF_AUDIT_COMMIT'}); }
  return result;
}

export function createRegistry(options) {
  const config = configuration(options);
  return Object.freeze({
    discover:(query={})=>discover(config,query),
    resolve(input) {
      const selection = record(input,['source','id','version','sha256']);
      const state = scan(config);
      const installed = config.store?.list() ?? [];
      const admitted = installed.length ? approved(config,state) : undefined;
      return resolveDependencies(select(state,selection),state.pinned,installed,config.revoked,admitted);
    },
    plan:request=>decide(config,request,'review'),
    apply:(request,reviewId)=>decide(config,request,'apply',reviewId),
  });
}

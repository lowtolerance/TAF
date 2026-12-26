import {addAbortListener} from 'node:events';
import {isPromise} from 'node:util/types';
import {createRegistry} from '../registry/index.js';
import {checkDirectory,localPath} from '../registry/paths.js';
import {createPackageStore} from '../packages/store.js';
import {check,PackageError} from '../packages/files.js';
import {applicationScopes} from '../runtime/scope.js';
import {openPermissionAudit} from './audit.js';
import {admissions,storeId} from './admission.js';
import {createResources} from './resources.js';

const principal = s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(s);
const appId = s=>typeof s==='string' && s.length<=128 && /^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(s);
const denied = ()=>new PackageError('Application access denied or expired');
const policyKeys = ['maxActive','maxPerCaller','maxPerApp','maxDurationMs','refreshMs'];

function budgets(input={}) {
  check(input && Object.getPrototypeOf(input)===Object.prototype &&
    Reflect.ownKeys(input).every(k=>policyKeys.includes(k)),'Invalid invocation limits');
  const result = {maxActive:256,maxPerCaller:4,maxPerApp:64,maxDurationMs:900000,refreshMs:5000,...input};
  for (const [key,value] of Object.entries(result)) {
    const max = key==='maxDurationMs' ? 86400000 : key==='refreshMs' ? 60000 : 65536;
    check(Number.isSafeInteger(value) && value>0 && value<=max,'Invalid invocation limit');
  }
  return result;
}

// Only authenticated host code constructs this object. Applications receive
// neither the authorization callback nor the store, registry or audit handles.
export function createSecurityHost({registry,bindings,authorize,limits,resources,activity}={}) {
  check(registry && typeof registry.trust==='string' && typeof registry.audit==='string' &&
    typeof registry.store==='string' && bindings instanceof Map && typeof authorize==='function',
    'Signed registry, audit, host bindings and authorization are required');
  const {store,audit:log,actor,...options} = registry;
  const directory = localPath(store), target = options.target ?? '1.3.0';
  const storeKey = storeId(directory,target);
  const decisions = openPermissionAudit(log);
  // Operators may keep short-lived runtime logs separate from the durable
  // package receipts required to admit applications across restarts.
  const audit = activity===undefined ? decisions : openPermissionAudit(activity);
  const catalog = createRegistry(options);
  const packages = createPackageStore(directory,{target});
  const broker = createResources(resources);
  const budget = budgets(limits);
  const active = new Set();
  let closed = false, generation = 0, poll;

  function permits(fields) {
    try {
      const answer = authorize(Object.freeze(fields));
      if (isPromise(answer)) answer.catch(()=>{});
      return answer===true;
    } catch { return false; }
  }

  // Require a current signature and a matching durable operator receipt for
  // every dependency, even if its bytes were already in a legacy store.
  function inventory() {
    check(!closed,'Security host is closed');
    checkDirectory(directory,true);
    const listing = catalog.discover();
    const approved = admissions(listing.sources,listing.releases,decisions,storeKey);
    const records = new Map();
    for (const report of packages.list()) {
      const {id:app,version,entry} = report.manifest;
      const binding = bindings.get(app);
      const admission = approved(report);
      if (!admission || !binding || binding.version!==version || binding.entry!==entry ||
          binding.sha256!==report.sha256 || typeof binding.app!=='function') continue;
      const {origin,receipt} = admission;
      records.set(app,{report,origin,receipt,binding:{...binding}});
    }
    return records;
  }

  function permissions(caller,record) {
    if (!record || closed || caller.signal?.aborted || Date.now()>=record.origin.proof.expiresAt) return;
    const {tenant,user} = caller;
    const {report:{manifest:{id:app,version},sha256,grants},origin:{publisher}} = record;
    const who = {tenant,user,app,version,sha256,publisher};
    if (!permits({...who,action:'launch'})) return;
    const services = new Map();
    for (const service of grants) {
      if (broker.supports(service) && permits({...who,action:'grant',service})) services.set(service,true);
    }
    return {who,services};
  }

  function selection(caller,records) {
    const entries = new Map([...records].map(([id,r])=>[id,r.binding]));
    return packages.catalog(entries,id=>permissions(caller,records.get(id))?.services);
  }

  function current(lease,records) {
    for (const [id,prior] of lease.graph) {
      const r = records.get(id);
      if (!r || r.receipt.reviewId!==prior.receipt.reviewId || r.binding.app!==prior.binding.app ||
          r.origin.proof.keyId!==prior.origin.proof.keyId) return false;
      const allowed = permissions(lease.caller,r);
      if (!allowed || r.report.manifest.requires.some(s=>!allowed.services.has(s)) ||
          (id===lease.event.app && lease.event.grants.some(s=>!allowed.services.has(s)))) return false;
    }
    return true;
  }

  // Abort first, even if logging fails. Keep the slot reserved until the
  // host callback settles so a non-cooperative app cannot recycle capacity.
  function stop(lease,reason) {
    if (lease.controller.signal.aborted) return;
    clearTimeout(lease.timer);
    lease.onAbort?.[Symbol.dispose]();
    lease.controller.abort();
    try { audit.record({...lease.event,action:'revoke',outcome:'committed',reason}); }
    catch { lease.auditFailed = true; }
  }

  function refresh() {
    let records;
    try { records = inventory(); }
    catch (error) {
      for (const lease of active) stop(lease,'VERIFICATION_FAILED');
      throw error;
    }
    for (const lease of active)
      if (!lease.controller.signal.aborted && !current(lease,records)) stop(lease,'AUTHORIZATION_CHANGED');
    return records;
  }

  function open(caller,records,id,grants) {
    const {tenant,user} = caller;
    const graph = new Map();
    let expiry = Date.now()+budget.maxDurationMs;
    function visit(app) {
      if (graph.has(app)) return;
      const r = records.get(app);
      check(r,'Missing approved dependency');
      graph.set(app,r);
      expiry = Math.min(expiry,r.origin.proof.expiresAt);
      for (const dep of Object.keys(r.report.manifest.dependencies)) visit(dep);
    }
    visit(id);
    const {report,origin,receipt} = graph.get(id);
    const event = {app:id,actor:user,tenant,version:report.manifest.version,sha256:report.sha256,
      publisher:origin.publisher,keyId:origin.proof.keyId,source:origin.id,reviewId:receipt.reviewId,
      storeId:storeKey,grants:Object.keys(grants).sort()};
    const controller = new AbortController();
    const lease = {event,graph,controller,caller};
    const list = [...active];
    if (active.size>=budget.maxActive || list.filter(x=>x.event.app===id).length>=budget.maxPerApp ||
        list.filter(x=>x.event.actor===user && x.event.tenant===tenant).length>=budget.maxPerCaller)
      throw new PackageError('Invocation limit exceeded');
    if (!current(lease,graph) || expiry<=Date.now()) throw denied();
    const scope = {app:id,user,tenant,generation:++generation,signal:controller.signal};
    const who = {app:id,user,tenant,version:event.version,sha256:event.sha256,publisher:event.publisher};
    function refuse(service,operation,reason) {
      try { audit.record({...event,action:'service',service,operation,outcome:'denied',reason}); }
      catch { stop(lease,'AUDIT_FAILED'); }
      throw denied();
    }
    function guard(service,operation,phase) {
      if (controller.signal.aborted || Date.now()>=expiry || !current(lease,graph)) {
        stop(lease,'AUTHORIZATION_CHANGED');
        refuse(service,operation,'REVOKED');
      }
      if (!permits({...who,action:'service',service,operation})) refuse(service,operation,'SERVICE_DENIED');
      if (!phase) {
        try { audit.record({...event,action:'service',service,operation,outcome:'allowed'}); }
        catch { stop(lease,'AUDIT_FAILED'); throw denied(); }
      }
    }
    const services = broker.open(scope,event.grants,guard,refuse);
    audit.record({...event,action:'launch',outcome:'allowed'});
    if (Date.now()>=expiry || caller.signal?.aborted || closed) throw denied();
    active.add(lease);
    lease.timer = setTimeout(()=>stop(lease,'EXPIRED'),Math.max(1,expiry-Date.now()));
    lease.onAbort = caller.signal && addAbortListener(caller.signal,()=>stop(lease,'CALLER_GONE'));
    if (!poll) {
      poll = setInterval(()=>{ try { refresh(); } catch { /* refresh has already withdrawn access */ } },budget.refreshMs);
      poll.unref();
    }
    return {services,expiry,signal:controller.signal,disconnect:()=>stop(lease,'CALLER_GONE'),finish(ok) {
      controller.abort();
      clearTimeout(lease.timer);
      lease.onAbort?.[Symbol.dispose]();
      active.delete(lease);
      if (!active.size) { clearInterval(poll); poll = undefined; }
      audit.record({...event,action:'close',outcome:ok ? 'committed' : 'failed'});
      check(!lease.auditFailed,'Permission audit unavailable during revocation');
    }};
  }

  function forCaller({tenant,user,signal}) {
    check(principal(tenant) && principal(user) && (signal===undefined || signal instanceof AbortSignal),
      'Expected an authenticated caller');
    const caller = {tenant,user,signal};
    let seen;
    function snapshot(reload=false) {
      // Only this caller is entering. The periodic sweep and explicit
      // refresh handle active invocations without a quadratic launch loop.
      const records = inventory();
      const selected = selection(caller,records);
      if (reload || !seen) seen = new Map([...records].map(([id,r])=>[id,r.receipt.reviewId]));
      return {records,selected};
    }
    return Object.freeze({
      discover:()=>snapshot(true).selected.discover(),
      describe(id) {
        const {records,selected} = snapshot();
        if (seen.get(id)===records.get(id)?.receipt.reviewId) return selected.describe(id);
      },
      async launch(id,push) {
        check(appId(id) && typeof push==='function','Expected an application ID and launch callback');
        let lease, ok = false;
        try {
          const {records,selected} = snapshot();
          check(seen.get(id)===records.get(id)?.receipt.reviewId,'Catalog changed. Refresh before launching');
          const value = await selected.launch(id,(fn,grants)=>{
            lease = open(caller,records,id,grants);
            let started = false;
            const child = async ui=>{
              check(!started,'Invocation already started');
              started = true;
              lease.signal.throwIfAborted();
              check(Date.now()<lease.expiry,'Invocation expired');
              ui.signal.throwIfAborted();
              const connection = addAbortListener(ui.signal,lease.disconnect);
              try { return await fn(ui); }
              finally { connection[Symbol.dispose](); }
            };
            applicationScopes.set(child,lease.signal);
            return push(child,lease.services);
          });
          lease.signal.throwIfAborted();
          // A synchronous callback can return before the deadline timer gets a turn.
          check(Date.now()<lease.expiry,'Invocation expired');
          ok = true;
          return value;
        } catch (error) {
          if (lease) throw error;
          audit.record({action:'launch',outcome:'denied',actor:user,tenant,app:id,storeId:storeKey,
            reason:error?.message==='Invocation limit exceeded' ? 'INVOCATION_LIMIT' : 'ACCESS_DENIED'});
          throw denied();
        } finally { lease?.finish(ok); }
      },
    });
  }

  return Object.freeze({
    catalog:forCaller,
    get active() { return active.size; },
    refresh() { refresh(); },
    revoke({tenant,user,app}) {
      check(principal(tenant) && principal(user) && (app===undefined || appId(app)),'Invalid revocation scope');
      for (const lease of active)
        if (lease.caller.tenant===tenant && lease.caller.user===user && (!app || lease.graph.has(app)))
          stop(lease,'HOST_REVOKED');
    },
    close() {
      closed = true;
      clearInterval(poll);
      for (const lease of active) stop(lease,'HOST_CLOSED');
    },
  });
}

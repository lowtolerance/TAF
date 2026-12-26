import {createCatalog,parseManifest} from '../services/manifest.js';
import {readArchive} from './archive.js';
import {check,PackageError,storage,verified} from './files.js';

export {PackageError};

function expected(value) {
  check(typeof value === 'string' && /^[a-fA-F0-9]{64}$/.test(value),'Expected a SHA-256 digest (64 hex digits)');
  return value.toLowerCase();
}

function permissionReport(manifest, grants) {
  const declared = new Set([...manifest.requires,...manifest.optional]);
  check(Array.isArray(grants) && grants.length<=declared.size, 'Invalid service grants');
  grants = [...grants];
  check(grants.every(name=>declared.has(name)) && new Set(grants).size===grants.length,
    'Duplicate or undeclared service grant');
  return {
    grants:Object.freeze(grants.sort()),
    missing:Object.freeze(manifest.requires.filter(name=>!grants.includes(name))),
  };
}

function unpack(bytes,sha256,target,grants) {
  let files, json, manifest;
  try { files = readArchive(bytes); }
  catch { throw new PackageError('Invalid or unsupported local .tgz archive'); }
  try {
    json = new TextDecoder('utf-8',{fatal:true}).decode(files.get('taf.json'));
    manifest = parseManifest(json,{target});
  } catch (error) {
    // Neither JSON.parse errors nor input bytes are safe terminal diagnostics.
    if (error instanceof TypeError && !error.code)
      throw new PackageError('Invalid taf.json. '+error.message);
    throw new PackageError('Expected a valid UTF-8 taf.json manifest');
  }
  const report = Object.freeze({manifest,sha256,...permissionReport(manifest,grants),
    files:files.size,size:bytes.length});
  return {json,report,files};
}

function recordMatches(record,manifest) {
  check(record.id===manifest.id && record.version===manifest.version,'Archive does not match the installed record');
}

function decode(text,target) {
  if (text===undefined) return [];
  const message = 'Invalid package store index';
  let data;
  try { data = JSON.parse(text); } catch { throw new PackageError(message); }
  check(JSON.stringify(data)+'\n'===text,message);
  check(data?.format===1 && Array.isArray(data.releases) && data.releases.length<=4096,message);
  check(data.target===target,'Package store belongs to a different TAF target');
  const hashes = new Set(), versions = new Set(), active = new Set();
  for (const r of data.releases) {
    check(r && typeof r.id==='string' && typeof r.version==='string' && expected(r.sha256)===r.sha256,message);
    const key = JSON.stringify([r.id,r.version]);
    check(!versions.has(key) && !hashes.has(r.sha256),message);
    versions.add(key);
    hashes.add(r.sha256);
    if (Object.hasOwn(r,'grants')) {
      check(Array.isArray(r.grants) && !active.has(r.id),message);
      active.add(r.id);
    }
  }
  return data.releases;
}

function dependencyGraph(items, target, entries = new Map(), policy) {
  try { return createCatalog(items.map(item=>item.json),entries,policy,{target}); }
  catch { throw new PackageError('Invalid catalog. Check exact dependency pins, cycles and the 256 app limit'); }
}

// Normalize unexpected filesystem and parser diagnostics at the public boundary.
// A host callback (including a launched application) keeps its own exceptions.
function local(work) {
  try { return work(); }
  catch (error) {
    if (error instanceof PackageError) throw error;
    throw new PackageError('Unable to access local package files');
  }
}

export function createPackageStore(directory,{target='1.3.0'}={}) {
  check(target==='1.3.0' || target==='1.4.0', 'Unsupported package compatibility target');
  const disk = storage(directory);
  const records = () => decode(disk.read(),target);
  const active = (all,id) => all.find(r=>r.id===id && r.grants);
  function load(record, grants=record.grants ?? []) {
    const item = unpack(disk.archive(record.sha256),record.sha256,target,grants);
    recordMatches(record,item.report.manifest);
    return item;
  }
  // Keep compressed bytes and expanded payloads out of the catalog cache.
  function graph(all,candidate) {
    const items = [];
    for (const r of all) {
      if (!r.grants) continue;
      check(items.length<256,'Package catalog limit exceeded');
      const {json,report} = r.sha256===candidate?.report.sha256 ? candidate : load(r);
      check(!report.missing.length,'Missing required service grants');
      items.push({json,report});
    }
    return items;
  }
  function plan(action,source,{sha256,grants=[],dryRun=false}={}) {
    check(typeof dryRun==='boolean','Expected a boolean dryRun option');
    const preview = dryRun || action==='review';
    // Do not reopen the source after validation. Stage the same bytes we reviewed.
    const hash = action==='remove' ? undefined : expected(sha256);
    const bytes = action==='install' || action==='review' ? verified(source,hash) : undefined;
    function apply() {
      const all = records();
      let candidate;
      if (bytes) {
        candidate = unpack(bytes,hash,target,grants);
      } else {
        const record = action==='remove' ? active(all,source)
          : all.find(r=>r.id===source && !r.grants && r.sha256===hash);
        check(record,action==='remove' ? 'Package is not installed' : 'No matching inactive release for rollback');
        candidate = load(record,action==='remove' ? record.grants : grants);
      }
      const {manifest} = candidate.report;
      const {id,version} = manifest;
      const prior = active(all,id);
      const report = prior ? Object.freeze({...candidate.report,previous:prior.sha256}) : candidate.report;
      if (action==='review') return report;
      check(!report.missing.length,'Missing required service grants');
      const pinned = all.find(r=>r.id===id && r.version===version);
      check(!pinned || pinned.sha256===report.sha256,'Version is already pinned to different archive bytes');
      if (prior) delete prior.grants;
      // Retired versions keep their byte pins, never a reusable authorization.
      if (action!=='remove') {
        if (pinned) all.splice(all.indexOf(pinned),1);
        all.push({id,version,sha256:hash,grants:report.grants});
      }
      check(all.length<=4096,'Package release history limit exceeded');
      dependencyGraph(graph(all,candidate),target);
      const text = JSON.stringify({format:1,target,releases:all})+'\n';
      disk.commit(text,bytes && {bytes,sha256:hash},preview);
      return report;
    }
    return preview ? apply() : disk.write(apply);
  }
  function snapshot() {
    const text = disk.read();
    const items = graph(decode(text,target));
    dependencyGraph(items,target);
    return {text,items};
  }

  function catalog(entries,authorize = () => undefined) {
    // The application is an existing operator binding. A package can never
    // nominate a filesystem path, cause import(), or authorize a service.
    let seen;
    function live(refresh=false) {
      if (refresh || !seen) seen = local(snapshot);
      else check(local(()=>disk.read())===seen.text,'Package catalog changed. Refresh before launching');
      const {text,items} = seen;
      const byId = new Map(items.map(({report})=>[report.manifest.id,report]));
      const bindings = new Map();
      for (const [id,report] of byId) {
        const entry = entries.get(id);
        if (entry?.sha256===report.sha256) bindings.set(id,entry);
      }
      const authorized = id => {
        const services = authorize(id);
        if (!(services instanceof Map)) return;
        return new Map(byId.get(id).grants.filter(key=>services.has(key)).map(key=>[key,services.get(key)]));
      };
      const current = dependencyGraph(items,target,bindings,authorized);
      return {current,byId,text};
    }
    return Object.freeze({
      discover() { return live(true).current.discover(); },
      describe(id) {
        const {current,byId} = live();
        if (!current.discover().some(app=>app.id===id)) return;
        return byId.get(id);
      },
      launch(id,push) {
        const {current,byId,text} = live();
        return current.launch(id,(app,services)=>{
          // Recheck the selected bytes and all transitive pins before push.
          const checked = new Set();
          function verify(key) {
            if (checked.has(key)) return;
            checked.add(key);
            const report = byId.get(key);
            disk.archive(report.sha256);
            for (const dep of Object.keys(report.manifest.dependencies)) verify(dep);
          }
          local(()=>{
            verify(id);
            check(disk.read()===text,'Package catalog changed. Refresh before launching');
          });
          return push(app,services);
        });
      },
    });
  }

  return Object.freeze({
    review:(file,options)=>local(()=>plan('review',file,options)),
    install:(file,options)=>local(()=>plan('install',file,options)),
    remove:(id,options)=>local(()=>plan('remove',id,options)),
    rollback:(id,options)=>local(()=>plan('rollback',id,options)),
    list:()=>local(()=>snapshot().items.map(item=>item.report)),
    history:id=>local(()=>records().filter(r=>r.id===id && !r.grants).reverse().map(r=>load(r).report)),
    readFile:(id,sha256,name)=>local(()=>{
      const record = active(records(),id);
      check(record && record.sha256===expected(sha256),'Package is missing or no longer active');
      const file = load(record).files.get(name);
      check(file,'Missing package file');
      return Buffer.from(file);
    }),
    catalog,
  });
}

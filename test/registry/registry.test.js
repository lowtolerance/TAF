import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPackageStore,PackageError} from '@lowtolerance/taf/packages';
import {createRegistry,readSnapshot,writeSnapshot} from '@lowtolerance/taf/registry';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

const id = 'example.notes', source = 'lab.private', version = '1.9.0';
const select = {id,version,source}, zero = '0'.repeat(64);
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'taf registry sdk ')), store = join(root,'store');
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  function pack(file,fields={},code='one') {
    const m = {schema:1,id,entry:'notes',label:'Take Notes',taf:'^1.3.0',version,...fields};
    writeFileSync(join(root,file),archive(entry('pkg/taf.json',JSON.stringify(m)),entry('pkg/app.js',code)));
    return file;
  }
  function make(name,archives) {
    const file = join(root,name+'.json');
    const {sha256,snapshot} = writeSnapshot(file,{id:name,archives,publisher:'example.club',
      visibility:name===source ? 'private' : 'public'});
    return {file,sha256,snapshot};
  }
  function config(...repos) {
    return {sources:repos.map(r=>r.file),pins:Object.fromEntries(repos.map(r=>[r.snapshot.id,r.sha256])),store};
  }
  function edit(repo,change) {
    const snapshot = structuredClone(repo.snapshot);
    change(snapshot);
    writeFileSync(repo.file,JSON.stringify(snapshot));
    return {...readSnapshot(repo.file),file:repo.file};
  }
  return {root,store,pack,make,config,edit};
}

test('merge and filter offline sources by target, ID, publisher and numeric version without reading archives',t=>{
  const {root,store,pack,make,config} = fixture(t);
  const a = make(source,[pack('old.tgz'),pack('new.tgz',{version:'1.10.0'}),
    pack('preview.tgz',{version:'2.0.0',taf:'^1.4.0'})]);
  const b = make('lab.public',[pack('b.tgz',{id:'other.app',label:'Reader',taf:'1.3.0'})]);
  const registry = createRegistry(config(b,a));
  const rows = registry.discover();
  assert.deepEqual(rows,createRegistry(config(a,b)).discover());
  assert.deepEqual(rows.sources.map(r=>r.visibility),['private','public']);
  assert.deepEqual(rows.releases.map(r=>r.manifest.version),['2.0.0','1.10.0','1.9.0','1.9.0']);
  assert.equal(registry.discover({search:'CLUB'}).releases.length,4);
  assert.equal(registry.discover({search:'take n',compatibleOnly:true}).releases.length,2);
  assert.equal(registry.discover({id}).releases.length,3);
  assert.equal(registry.discover({updatesOnly:true}).releases.length,0);
  const preview = createRegistry({...config(a,b),target:'1.4.0'});
  assert.deepEqual(preview.discover({compatibleOnly:true}).releases.map(r=>r.manifest.id),[id,id,id]);
  assert.throws(()=>registry.plan({...select,version:'2.0.0'}),/incompatible/);
  assert.throws(()=>rows.releases[0].manifest.label='No');
  assert.throws(()=>rows.sources.pop());
  rmSync(join(root,'old.tgz'));
  assert.deepEqual(registry.discover(),rows);
  assert.throws(()=>registry.plan(select),PackageError);
  assert.equal(existsSync(store),false);
});

test('untrusted records never supply dependencies, updates or votes on pinned identities',t=>{
  const {store,pack,make,config} = fixture(t);
  const a = make(source,[pack('good.tgz')]);
  const b = make('lab.other',[pack('bad.tgz',{},'other'),pack('later.tgz',{version:'1.10.0'})]);
  const options = config(a,b);
  delete options.pins['lab.other'];
  const registry = createRegistry(options);
  assert.equal(registry.discover().releases.filter(x=>x.eligible).length,1);
  const other = {...select,source:'lab.other'};
  assert.throws(()=>registry.resolve(other),/pin this/);
  assert.throws(()=>registry.plan(other),/pin this/);
  const plan = registry.plan(select);
  assert.equal(existsSync(store),false);
  registry.apply(select,plan.reviewId);
  assert.deepEqual(registry.discover({updatesOnly:true}).releases,[]);
  const both = createRegistry(config(a,b));
  assert.equal(both.discover().releases.filter(x=>x.ambiguous).length,2);
  assert.throws(()=>both.plan(select),/Ambiguous/);
  assert.throws(()=>both.resolve(other),/Ambiguous/);
  assert.equal(both.discover({updatesOnly:true}).releases[0].manifest.version,'1.10.0');
  const clean = createRegistry({...config(a,b),revoked:[b.snapshot.releases.at(-1).sha256]});
  assert.ok(clean.plan(select).ready);
  assert.throws(()=>clean.plan(other),/revoked/);
});

test('mirror choice, store, pinned sources, revocations and policy are part of a single review',t=>{
  const {store,pack,make,config,edit} = fixture(t);
  const a = make(source,[pack('notes.tgz',{optional:['audio']})]);
  const b = make('lab.mirror',['notes.tgz']);
  const options = config(a,b);
  const registry = createRegistry(options);
  const request = {...select,grants:['audio'],policy:{allowServices:['audio']}};
  const plan = registry.plan(request);
  assert.ok(plan.ready);
  assert.equal(plan.origin.sha256,a.sha256);
  assert.deepEqual(plan,createRegistry(config(b,a)).plan(request));
  assert.doesNotMatch(JSON.stringify(plan),/taf registry sdk/);
  assert.throws(()=>registry.apply(request),PackageError);
  for (const change of [{source:'lab.mirror'},{grants:[]},{policy:{}}])
    assert.throws(()=>registry.apply({...request,...change},plan.reviewId),/changed/);
  for (const override of [config(a),{revoked:[zero]},{store:store+'-other'}])
    assert.throws(()=>createRegistry({...options,...override}).apply(request,plan.reviewId),/changed/);
  const moved = edit(a,s=>{s.publisher='other.club';});
  assert.throws(()=>registry.apply(request,plan.reviewId),/digest changed/);
  assert.throws(()=>createRegistry(config(moved,b)).apply(request,plan.reviewId),/changed/);
  assert.equal(existsSync(store),false);
});

test('match archive bytes, exact manifest and size even for a pinned snapshot',t=>{
  const {store,make,pack,config,edit} = fixture(t);
  const a = make(source,[pack('notes.tgz')]);
  const registry = createRegistry(config(a));
  const plan = registry.plan(select);
  for (const delta of [{size:1},{manifest:{...a.snapshot.releases[0].manifest,requires:['audio']}}]) {
    const forged = edit(a,s=>Object.assign(s.releases[0],delta));
    assert.throws(()=>createRegistry(config(forged)).plan(select),/metadata/);
  }
  writeFileSync(a.file,JSON.stringify(a.snapshot)+'\n');
  pack('notes.tgz',{},'replaced');
  assert.throws(()=>registry.apply(select,plan.reviewId),/SHA-256 mismatch/);
  assert.equal(existsSync(store),false);
});

test('cross-repository pins, transitive revocation and approval races use verified installed bytes',t=>{
  const {store,pack,make,config,edit} = fixture(t);
  const a = make(source,[pack('notes.tgz',{dependencies:{'lab.lib':version}})]);
  const b = make('lab.public',[pack('lib.tgz',{id:'lab.lib',dependencies:{'lab.core':version}}),
    pack('core.tgz',{id:'lab.core'}),pack('other.tgz',{id:'lab.other'})]);
  const local = createPackageStore(store);
  const registry = createRegistry(config(a,b));
  const {steps} = registry.resolve(select);
  assert.deepEqual(steps.map(r=>r.id),['lab.core','lab.lib',id]);
  assert.deepEqual(registry.plan(select).blockers,['DEPENDENCY_CONFLICT']);
  assert.equal(existsSync(store),false);
  assert.throws(()=>registry.plan({...steps[0],sha256:zero}),/digest changed/);
  assert.throws(()=>registry.resolve({...steps[0],sha256:zero}),/digest changed/);
  for (const request of steps.slice(0,2)) {
    const p = registry.plan(request);
    assert.deepEqual(registry.apply(request,p.reviewId),p);
  }
  const review = registry.plan(select);
  assert.deepEqual(review.resolved.map(d=>d.sha256),[steps[1].sha256,steps[0].sha256]);
  const denied = createRegistry({...config(a),revoked:[steps[0].sha256]});
  assert.equal(denied.resolve(select).blockers[0].code,'REVOKED');
  const blocked = denied.plan(select);
  assert.deepEqual(blocked.blockers,['REVOKED_DEPENDENCY']);
  assert.throws(()=>denied.apply(select,blocked.reviewId),/Blocked/);
  const forged = edit(b,s=>{s.releases[0].manifest.label='Impostor';});
  const misleading = createRegistry(config(a,forged));
  assert.deepEqual(misleading.plan(select).blockers,['DEPENDENCY_SOURCE_CONFLICT']);
  assert.equal(misleading.resolve(select).blockers[0].code,'AMBIGUOUS_PIN');
  writeFileSync(b.file,JSON.stringify(b.snapshot)+'\n');
  const other = {id:'lab.other',source:'lab.public',version};
  registry.apply(other,registry.plan(other).reviewId);
  assert.throws(()=>registry.apply(select,review.reviewId),/changed/);
  assert.equal(local.list().length,3);
  const next = registry.plan(select);
  registry.apply(select,next.reviewId);
  assert.deepEqual(registry.resolve(select).steps,[]);
  assert.equal(local.list().length,4);
});

test('reject unsafe or ambiguous configuration, protect operator data from mutation',t=>{
  const {make,pack,config,store} = fixture(t);
  const a = make(source,[pack('a.tgz')]);
  let touched = false;
  const invalid = {get sources(){touched=true;}};
  const traps = [];
  Object.defineProperty(traps,'0',{get(){touched=true;},enumerable:true});
  for (const options of [invalid,{sources:traps},{sources:[]},{sources:Array(9).fill(a.file)},
    {sources:[a.file,a.file]},{sources:['https://host/repo']},{sources:['//host/file']},
    {...config(a),target:'1.5.0'},{...config(a),revoke:[zero]},{...config(a),revoked:[zero,zero]},
    {...config(a),pins:{[source]:'no'}},{...config(a),pins:new Proxy({},{})}])
    assert.throws(()=>createRegistry(options),PackageError);
  assert.throws(()=>createRegistry({...config(a),pins:{'lab.unknown':zero}}).discover(),/matching/);
  const options = config(a);
  const registry = createRegistry(options);
  options.sources.splice(0);
  options.pins[source] = zero;
  assert.ok(registry.plan(select).ready);
  for (const query of [{search:'bad\x1b'},{compatibleOnly:1},{updates:true},{id:'bad'}])
    assert.throws(()=>registry.discover(query),PackageError);
  assert.throws(()=>registry.plan({...select,get grants(){touched=true;}}),PackageError);
  assert.throws(()=>registry.plan({...select,extra:true}),PackageError);
  assert.throws(()=>registry.resolve({...select,version:'1'}),PackageError);
  assert.equal(touched,false);
  assert.equal(existsSync(store),false);
});

test('a linked store ancestor cannot redirect an approved first installation',t=>{
  const {root,pack,make,config} = fixture(t);
  const a = make(source,[pack('a.tgz')]);
  const parent = join(root,'operator'), original = join(root,'old');
  mkdirSync(parent);
  const registry = createRegistry({...config(a),store:join(parent,'store')});
  const review = registry.plan(select);
  renameSync(parent,original);
  symlinkSync(original,parent,process.platform==='win32' ? 'junction' : 'dir');
  assert.throws(()=>registry.apply(select,review.reviewId),/unlinked/);
  assert.equal(existsSync(join(original,'store')),false);
});

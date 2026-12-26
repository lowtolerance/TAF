import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPackageStore, PackageError} from '@lowtolerance/taf/packages';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

const id = 'example.notes';
const hash = bytes=>createHash('sha256').update(bytes).digest('hex');

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'taf review ü ')), root = join(dir,'store');
  const store = createPackageStore(root);
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  function pack(changes={},body='one',extra=[]) {
    const manifest = {schema:1,id,entry:'notes',label:'Notes',taf:'^1.3.0',version:'1.0.0',...changes};
    const bytes = archive(entry('pkg/taf.json',JSON.stringify(manifest)),entry('pkg/app.js',body),...extra);
    const sha256 = hash(bytes), file = join(dir,sha256+'.tgz');
    writeFileSync(file,bytes);
    return {action:'install',file,sha256};
  }
  function contents() {
    return readdirSync(root).sort().map(name=>[name,hash(readFileSync(join(root,name)))]);
  }
  function approve(request) {
    const review = store.plan(request);
    assert.ok(review.ready,review.blockers.join(' '));
    const receipt = store.apply(request,review.reviewId);
    assert.deepEqual(receipt,review);
    return receipt;
  }
  return {dir,root,store,pack,contents,approve};
}

test('plan never writes or runs a package, even on failed first approval',t=>{
  const {store,root,dir,pack} = fixture(t);
  const marker = join(dir,'executed');
  const source = "require('node:fs').writeFileSync("+JSON.stringify(marker)+",'ran')";
  const request = pack({requires:['data'],optional:['audio']},source,[
    entry('pkg/package.json',JSON.stringify({scripts:{install:'node app.js'}})),
  ]);
  const denied = store.plan(request);
  assert.equal(denied.ready,false);
  assert.deepEqual(denied.blockers,['MISSING_GRANT']);
  assert.deepEqual(denied.warnings,['NPM_SCRIPTS']);
  assert.throws(()=>store.apply(request,denied.reviewId),/Blocked/);
  request.grants = ['data'];
  const review = store.plan(request);
  assert.doesNotMatch(JSON.stringify(review),/executed|require\(|node app.js|taf review/);
  assert.ok(review.ready);
  assert.equal(review.candidate.manifest.id,id);
  assert.equal(review.inventory.entries[0].sha256,hash(source));
  assert.equal(review.inventory.entries[0].change,'added');
  assert.throws(()=>review.inventory.entries[0].path='elsewhere');
  assert.throws(()=>review.permissions[0].granted=true);
  assert.throws(()=>store.apply(request,denied.reviewId),/changed/);
  assert.throws(()=>store.apply(request),PackageError);
  assert.equal(existsSync(root),false);
  store.apply(request,review.reviewId);
  assert.equal(existsSync(marker),false);
  assert.deepEqual(store.list()[0].grants,['data']);
});

test('approvals bind the request, target, store, normalized policy and full prior catalog',t=>{
  const {store,root,dir,pack,contents,approve} = fixture(t);
  const request = {...pack({optional:['data','audio']}),grants:['data','audio'],
    policy:{maxBytes:6000,allowServices:['audio','data']}};
  const plan = store.plan(request);
  const equivalent = {...request,sha256:request.sha256.toUpperCase(),grants:['audio','data'],
    policy:{allowServices:['data','audio'],maxBytes:6000}};
  assert.deepEqual(store.plan(equivalent),plan);
  assert.throws(()=>createPackageStore(join(dir,'other')).apply(request,plan.reviewId),/changed/);
  assert.throws(()=>createPackageStore(root,{target:'1.4.0'}).apply(request,plan.reviewId),/changed/);
  for (const edit of [{grants:[]},{policy:{}},{policy:{maxBytes:6001,allowServices:['data','audio']}}])
    assert.throws(()=>store.apply({...request,...edit},plan.reviewId),/changed/);
  assert.equal(existsSync(root),false);
  const other = pack({id:'example.other',optional:['audio']});
  approve(other);
  const next = store.plan(request);
  assert.notEqual(plan.reviewId,next.reviewId);
  approve({...other,grants:['audio']});
  const before = contents();
  assert.throws(()=>store.apply(request,next.reviewId),/changed/);
  assert.deepEqual(contents(),before);
  approve(request);
  const same = store.plan({...request,grants:[]});
  assert.equal(same.direction,'same');
  assert.ok(same.permissions.every(p=>p.wasGranted && !p.granted));
  assert.ok(same.inventory.entries.every(e=>e.change==='unchanged'));
  store.apply({...request,grants:[]},same.reviewId);
  assert.deepEqual(store.list().find(r=>r.manifest.id===id).grants,[]);
});

test('upgrade, removal and restore check the last storage schema without carrying approvals',t=>{
  const {store,pack,approve,contents} = fixture(t);
  const a = pack({version:'1.9.0',storageSchema:1,requires:['data'],optional:['audio'],
    lifecycle:{policy:'resume',checkpointSchema:1}},'first',[entry('pkg/media.txt','old')]);
  const b = pack({version:'1.10.0',storageSchema:2,requires:['data','audio'],
    lifecycle:{policy:'drain'}},'second',[entry('pkg/notes.txt','new')]);
  approve({...a,grants:['data','audio']});
  const upgrade = store.plan({...b,grants:['data']});
  assert.equal(upgrade.direction,'upgrade');
  assert.deepEqual(upgrade.candidate.missing,['audio']);
  assert.equal(upgrade.permissions[0].before,'optional');
  assert.equal(upgrade.permissions[0].wasGranted,true);
  assert.equal(upgrade.permissions[0].granted,false);
  assert.deepEqual(upgrade.inventory.removed,['media.txt']);
  assert.deepEqual(upgrade.inventory.entries.map(e=>e.change),['changed','added','changed']);
  assert.ok(upgrade.warnings.includes('CHECKPOINT_CHANGE'));
  assert.deepEqual(upgrade.blockers,['MISSING_GRANT']);
  approve({...b,grants:['data','audio']});
  const rollback = {action:'rollback',id,sha256:a.sha256,grants:['data']};
  const policy = {denyDowngrade:true,denyStorageChange:true};
  const remove = {action:'remove',id};
  for (const inactive of [false,true]) {
    const before = contents();
    const plan = store.plan({...rollback,policy});
    assert.deepEqual(plan.blockers,['DOWNGRADE_DENIED','STORAGE_CHANGE_DENIED']);
    assert.throws(()=>store.apply({...rollback,policy},plan.reviewId),/Blocked/);
    assert.deepEqual(contents(),before);
    if (inactive) {
      assert.equal(plan.current,undefined);
      assert.equal(plan.retained.sha256,b.sha256);
      assert.deepEqual(plan.retained.grants,[]);
      assert.ok(plan.permissions.every(p=>!p.wasGranted));
      assert.deepEqual(store.plan({...a,policy,grants:['data']}).blockers,plan.blockers);
      assert.throws(()=>store.apply({...a,grants:['data']},store.plan(rollback).reviewId),/changed/);
    } else {
      const retired = approve(remove);
      assert.equal(retired.candidate,undefined);
      assert.deepEqual(retired.inventory.removed,['app.js','notes.txt','taf.json']);
      assert.equal(store.list().length,0);
    }
  }
  approve(rollback);
  assert.deepEqual(store.list()[0].grants,['data']);
  assert.equal(store.history(id)[0].sha256,b.sha256);
});

test('direct and reverse exact pins, byte collisions and cycles block publication',t=>{
  const {pack,store,approve,contents} = fixture(t);
  const lib = pack({id:'example.lib'});
  const client = pack({dependencies:{'example.lib':'1.0.0'}});
  assert.deepEqual(store.plan(client).conflicts,[{id,dependency:'example.lib',expected:'1.0.0'}]);
  approve(lib);
  approve(client);
  const before = contents();
  for (const [req,code] of [
    [pack({id:'example.lib',version:'2.0.0'}),'DEPENDENCY_CONFLICT'],
    [{action:'remove',id:'example.lib'},'DEPENDENCY_CONFLICT'],
    [pack({id:'example.lib'},'different'),'VERSION_PINNED'],
  ]) {
    const plan = store.plan(req);
    assert.deepEqual(plan.blockers,[code]);
    if (code==='DEPENDENCY_CONFLICT') {
      assert.equal(plan.conflicts[0].id,id);
      assert.equal(plan.conflicts[0].actual,req.action==='remove' ? undefined : '2.0.0');
    }
    assert.throws(()=>store.apply(req,plan.reviewId),/Blocked/);
    assert.deepEqual(contents(),before);
  }
  // Replacing the library without a version bump could satisfy the pins
  // numerically while introducing a cycle. Both checks must survive.
  const cyclic = pack({id:'example.lib',dependencies:{[id]:'1.0.0'}});
  assert.deepEqual(store.plan(cyclic).blockers,['CATALOG_CYCLE','VERSION_PINNED']);
  assert.deepEqual(contents(),before);
});

test('changed bytes, incompatible targets, corrupt retained objects and writer contention fail closed',t=>{
  const {store,root,pack,approve,contents} = fixture(t);
  const a = pack(), b = pack({version:'2.0.0'});
  approve(a);
  assert.throws(()=>store.plan(pack({taf:'^1.4.0'})),/Incompatible/);
  const ready = store.plan(b);
  const lock = join(root,'.taf-writer');
  writeFileSync(lock,'occupied');
  assert.deepEqual(store.plan(b),ready);
  assert.throws(()=>store.apply(b,ready.reviewId),/locked/);
  rmSync(lock);
  const before = contents();
  const original = readFileSync(b.file);
  writeFileSync(b.file,'changed');
  assert.throws(()=>store.apply(b,ready.reviewId),/mismatch/);
  assert.deepEqual(contents(),before);
  writeFileSync(b.file,original);
  approve(b);
  const back = {action:'rollback',id,sha256:a.sha256};
  const prior = store.plan(back);
  writeFileSync(join(root,a.sha256+'.tgz'),'damaged');
  assert.throws(()=>store.apply(back,prior.reviewId),/mismatch/);
  assert.equal(store.list()[0].sha256,b.sha256);
});

test('invalid request shapes and accessors cannot silently remove constraints',t=>{
  const {store,pack,root} = fixture(t);
  const request = pack();
  let reads = 0;
  const indirect = [];
  Object.defineProperty(indirect,0,{get(){reads++;return 'data';}});
  for (const input of [null,[],{...request,action:'replace'},{...request,polciy:{}},
    {...request,id},{...request,grants:indirect},{...request,get policy(){ reads++; return {}; }},
    {action:'remove',id,sha256:request.sha256},{action:'rollback',id:'../x',sha256:request.sha256}])
    assert.throws(()=>store.plan(input),PackageError);
  assert.equal(reads,0);
  assert.equal(existsSync(root),false);
});

test('an inconsistent inactive digest cannot be reused to write a duplicate store record',t=>{
  const {pack,store,root,approve,contents} = fixture(t);
  const release = pack();
  approve(release);
  approve({action:'remove',id});
  const file = join(root,'taf-store.json');
  const index = JSON.parse(readFileSync(file));
  index.releases[0].id = 'example.other';
  writeFileSync(file,JSON.stringify(index)+'\n');
  const before = contents();
  assert.throws(()=>store.plan(release),/does not match/);
  assert.throws(()=>store.install(release.file,{sha256:release.sha256}),/does not match/);
  assert.deepEqual(contents(),before);
});

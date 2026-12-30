import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createPackageStore, PackageError} from '@lowtolerance/taf/packages';
import {createSettings} from '@lowtolerance/taf/settings';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'taf packages ü '));
  const root = join(dir,'trusted store');
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const store = createPackageStore(root);
  function pack(props={},payload='one') {
    const m = {schema:1,id:'test.notes',label:'Notes',entry:'notes',taf:'^1.3.0',version:'0.1.0',...props};
    const raw = typeof props==='string' ? props : JSON.stringify(m);
    const bytes = archive(entry('app/taf.json',raw),entry('app/data/title.txt',payload));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const file = join(dir,sha256+'.tgz');
    writeFileSync(file,bytes);
    const {id,version,entry:symbol} = m;
    return {file,bytes,id,sha256,object:join(root,sha256+'.tgz'),
      binding:{sha256,version,entry:symbol,app:()=>payload},
      install:(grants=[],dryRun=false)=>store.install(file,{sha256,grants,dryRun})};
  }
  return {store,dir,root,pack,index:join(root,'taf-store.json')};
}

test('reviews preserve the original descriptor bytes and require an exact digest before intake', t=>{
  const {store,pack,root} = fixture(t);
  const a = pack({label:'Quotes " : {} []',requires:['data'],optional:['audio']});
  assert.throws(()=>store.review(a.file,{}),PackageError);
  assert.throws(()=>store.review(a.file,{sha256:'0'.repeat(64)}),/mismatch/);
  const review = store.review(a.file,{sha256:a.sha256.toUpperCase()});
  assert.deepEqual(review.missing,['data']);
  assert.throws(()=>review.manifest.optional.push('files'));
  a.install(['data'],true);
  assert.equal(existsSync(root),false);
  a.install(['data']);
  assert.deepEqual(readFileSync(a.object),a.bytes);
  const data = store.readFile(a.id,a.sha256,'data/title.txt');
  data[0] = 0;
  assert.equal(store.readFile(a.id,a.sha256,'data/title.txt').toString(),'one');
  assert.throws(()=>store.readFile(a.id,a.sha256,'../data/title.txt'),/Missing/);
  assert.throws(()=>store.readFile(a.id,'0'.repeat(64),'taf.json'),/active/);
  assert.throws(()=>a.install(Array(1)),PackageError);
  assert.throws(()=>a.install(['audio','audio']),PackageError);
  assert.throws(()=>a.install(['data','undeclared']),PackageError);
  assert.deepEqual(store.list()[0].grants,['data']);
});

test('review, install and rollback treat npm hooks and module entries as inert data',t=>{
  const {dir,store} = fixture(t);
  const file = join(dir,'scripts.tgz'), marker = join(dir,'unexpected-execution');
  const script = 'node app.cjs';
  const scripts = Object.fromEntries(
    ['prepare','prepack','postpack','preinstall','install','postinstall'].map(name=>[name,script]));
  const id = 'test.hooks';
  const bytes = archive(
    entry('app/taf.json',JSON.stringify({schema:1,id,label:'Hooks',entry:'hooks',taf:'^1.3.0',version:'0.1.0'})),
    entry('app/package.json',JSON.stringify({name:'hooks',version:'0.1.0',main:'app.cjs',scripts})),
    entry('app/app.cjs',`require('node:fs').writeFileSync(${JSON.stringify(marker)},'ran')`));
  writeFileSync(file,bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  store.review(file,{sha256});
  store.install(file,{sha256});
  store.remove(id);
  store.rollback(id,{sha256});
  assert.deepEqual(JSON.parse(store.readFile(id,sha256,'package.json')).scripts,scripts);
  assert.deepEqual(store.catalog(new Map(),()=>new Map()).discover(),[]);
  assert.equal(existsSync(marker),false);
});

test('malformed, ambiguous or incompatible descriptors cannot hide service requests', t=>{
  const {store,pack} = fixture(t);
  const raw = '{"schema":1,"id":"test.one","version":"1.0.0","entry":"one","label":"One","taf":"1.3.0",';
  for (const invalid of [
    raw+'"requires":["data"],"requ\\u0069res":[]}',
    raw+'"dependencies":{"test.other":"1.0.0","test.other":"2.0.0"}}',
    raw+'"accessibility":{"plain":false,"plain":true}}',
    raw+'"missing":"\\u001b[2Jerase"}','not JSON {\x1b[2J',
    {entry:'./run.js'},{taf:'^1.4.0'},{dependencies:{'test.other':'^1.2.3'}},
  ]) {
    const a = pack(invalid);
    assert.throws(()=>store.review(a.file,{sha256:a.sha256}),e=>e instanceof PackageError && !/erase|\x1b/.test(e.message));
  }
});

test('catalog intersects package grants with live host policy and exact transitive bindings', t=>{
  const {store,pack} = fixture(t);
  const lib = pack({id:'example.lib',requires:['private']});
  const mid = pack({id:'example.mid',dependencies:{[lib.id]:'0.1.0'}});
  const app = pack({dependencies:{[mid.id]:'0.1.0'},requires:['settings'],optional:['audio']});
  lib.install(['private']);
  mid.install();
  app.install(['settings']);
  const bindings = new Map([app,mid,lib].map(r=>[r.id,r.binding]));
  const grants = new Map([['private',10],['audio',20],['settings',30]]);
  const catalog = store.catalog(bindings,()=>grants);
  assert.deepEqual(store.catalog(bindings).discover(),[]);
  assert.equal(catalog.discover().length,3);
  const push = (fn,services) => {
    assert.equal(fn,app.binding.app);
    assert.equal(Object.getPrototypeOf(services),null);
    assert.ok(Object.isFrozen(services));
    return {...services};
  };
  assert.deepEqual(catalog.launch(app.id,push),{settings:30});
  grants.delete('private');
  assert.throws(()=>catalog.launch(app.id,assert.fail),/unavailable/);
  assert.equal(catalog.describe(app.id),undefined);
  grants.set('private',10);
  for (const patch of [{sha256:app.sha256},{version:'0.0.1'},{entry:'another'}]) {
    bindings.set(lib.id,{...lib.binding,...patch});
    assert.throws(()=>catalog.launch(app.id,assert.fail),/unavailable/);
  }
  bindings.set(lib.id,lib.binding);
  app.install(['settings','audio']);
  assert.throws(()=>catalog.launch(app.id,assert.fail),/Refresh/);
  catalog.discover();
  assert.deepEqual(catalog.launch(app.id,push),{audio:20,settings:30});
  app.install(['settings']);
  catalog.discover();
  assert.deepEqual(catalog.launch(app.id,push),{settings:30});
  writeFileSync(lib.object,'damaged dependency');
  assert.throws(()=>catalog.launch(app.id,assert.fail),/mismatch/);
  assert.throws(()=>catalog.discover(),/mismatch/);
});

test('a refresh during a host policy check cannot authorize a stale launch',t=>{
  const {store,pack} = fixture(t);
  const app = pack({optional:['data']});
  app.install(['data']);
  let revoke = false;
  const catalog = store.catalog(new Map([[app.id,app.binding]]),()=>{
    if (revoke) {
      revoke = false;
      app.install([]);
      catalog.discover();
    }
    return new Map([['data',42]]);
  });
  catalog.discover();
  revoke = true;
  assert.throws(()=>catalog.launch(app.id,assert.fail),/Refresh/);
});

test('pinned versions, failed changes, rollback, removal and reinstall preserve caller settings', t=>{
  const {pack,store,index,root} = fixture(t);
  const a = pack({optional:['settings']});
  const b = pack({version:'0.2.0',optional:['settings']},'two');
  const app = pack({id:'test.client',dependencies:{[a.id]:'0.1.0'}});
  const prefs = createSettings();
  const open = user=>prefs.open({tenant:'a',app:a.id,user});
  open('lee').update(1,()=>({color:'teal'}));
  assert.throws(()=>app.install(),/dependency/);
  a.install(['settings']);
  app.install();
  const before = readFileSync(index);
  assert.throws(()=>store.remove(a.id),/dependency/);
  assert.throws(()=>b.install(),/dependency/);
  assert.throws(()=>pack({optional:['settings']},'other').install(),/pinned/);
  assert.deepEqual(readFileSync(index),before);
  assert.equal(existsSync(b.object),false);
  store.remove(app.id);
  b.install();
  assert.deepEqual(store.history(a.id)[0].grants,[]);
  assert.throws(()=>store.rollback(a.id,{sha256:app.sha256}),/inactive/);
  const opts = {sha256:a.sha256};
  assert.equal(store.rollback(a.id,{...opts,dryRun:true}).previous,b.sha256);
  assert.equal(store.list()[0].sha256,b.sha256);
  store.rollback(a.id,opts);
  assert.deepEqual(store.list()[0].grants,[]);
  store.remove(a.id);
  assert.deepEqual(createPackageStore(root).list(),[]);
  assert.throws(()=>pack({},'changed').install(),/pinned/);
  a.install();
  assert.equal(open('lee').read().data.color,'teal');
  assert.equal(open('pat').read().data,null);
});

test('broken pins, corrupt inactive bytes and invalid store metadata fail closed', t=>{
  const {pack,store,index} = fixture(t);
  const a = pack(), b = pack({id:'test.lib',dependencies:{[a.id]:a.binding.version}});
  a.install();
  b.install();
  const next = pack({version:'0.2.0',dependencies:{[b.id]:'0.1.0'}});
  assert.throws(()=>next.install(),/dependency/);
  store.remove(b.id);
  writeFileSync(b.object,'damaged');
  for (const dryRun of [true,false]) {
    assert.throws(()=>b.install([],dryRun),/mismatch/);
    assert.throws(()=>store.rollback(b.id,{sha256:b.sha256,dryRun}),/mismatch/);
  }
  assert.equal(store.list()[0].sha256,a.sha256);
  const valid = JSON.parse(readFileSync(index));
  for (const invalid of ['{', {...valid,releases:[{id:'test.notes',sha256:'../x'}]},
    {...valid,releases:[...valid.releases,...valid.releases]}]) {
    writeFileSync(index,JSON.stringify(invalid)+'\n');
    assert.throws(()=>store.list(),PackageError);
  }
});

test('orphan stages, interrupted activation and competing writers never expose partial installs',t=>{
  const {pack,store,index,root} = fixture(t);
  const a = pack(), b = pack({version:'0.2.0'});
  a.install();
  const before = readFileSync(index);
  const lock = join(root,'.taf-writer');
  writeFileSync(lock,'in progress');
  writeFileSync(join(root,'.stage-interrupted'),'{');
  writeFileSync(b.object,b.bytes);
  assert.throws(()=>b.install(),/locked/);
  assert.equal(readFileSync(lock,'utf8'),'in progress');
  assert.deepEqual(store.history(a.id),[]);
  assert.equal(store.list()[0].sha256,a.sha256);
  assert.deepEqual(readFileSync(index),before);
  rmSync(lock);
  b.install();
  assert.equal(store.list()[0].sha256,b.sha256);
  assert.equal(readdirSync(root).filter(name=>name.startsWith('.stage-')).length,1);
});

test('store refuses links to other directories or cached files',t=>{
  const {dir,root,pack,store} = fixture(t);
  const elsewhere = join(dir,'elsewhere');
  mkdirSync(elsewhere);
  symlinkSync(elsewhere,root,process.platform==='win32'?'junction':'dir');
  const app = pack();
  assert.throws(()=>app.install(),PackageError);
  assert.deepEqual(readdirSync(elsewhere),[]);
  rmSync(root);
  mkdirSync(root);
  symlinkSync(elsewhere,app.object,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>app.install(),PackageError);
  assert.equal(existsSync(join(root,'.taf-writer')),false);
  assert.equal(existsSync(join(root,'taf-store.json')),false);
  assert.deepEqual(store.list(),[]);
});

test('a complete but cyclic set of pinned releases cannot become discoverable', t=>{
  const {pack,store,index,root} = fixture(t);
  const a = pack({dependencies:{'test.other':'0.1.0'}});
  const b = pack({id:'test.other',dependencies:{'test.notes':'0.1.0'}});
  mkdirSync(root);
  const releases = [a,b].map(({id,sha256,bytes,object})=>{
    writeFileSync(object,bytes);
    return {id,version:'0.1.0',sha256,grants:[]};
  });
  writeFileSync(index,JSON.stringify({format:1,target:'1.3.0',releases})+'\n');
  assert.throws(()=>store.list(),/cycles/);
  assert.throws(()=>store.catalog(new Map(),()=>new Map()).discover(),/cycles/);
});

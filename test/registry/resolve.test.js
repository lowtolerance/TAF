import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCatalog,parseManifest} from '@lowtolerance/taf/manifest';
import {indexOffers,resolveDependencies} from '../../src/registry/resolve.js';

function release(name,deps={},version=1,source='lab.public') {
  const dependencies = Object.fromEntries(Object.entries(deps).map(([id,n])=>['demo.'+id,n+'.0.0']));
  const json = JSON.stringify({schema:1,id:'demo.'+name,version:version+'.0.0',
    entry:name,label:name,taf:'^1.3.0',dependencies});
  return Object.freeze({source,manifest:parseManifest(json),sha256:createHash('sha256').update(json).digest('hex')});
}
const names = report=>report.steps.map(s=>s.id);

function blocked(report,code,id,requiredBy) {
  assert.deepEqual(report.steps,[]);
  assert.ok(report.blockers.some(b=>b.code===code && b.id===id && b.requiredBy===requiredBy));
  assert.throws(()=>report.blockers[0].code='OTHER');
}

test('resolve exact pins once in stable order, with an explicit root source and deterministic mirrors',()=>{
  const root = release('root',{right:1,left:1},1,'selected.source');
  const left = release('left',{shared:2}), right = release('right',{shared:2});
  const shared = release('shared',{},2);
  const mirror = {...shared,source:'lab.private'};
  const offers = [left,right,shared,mirror,release('shared',{},3),{...root,source:'another.source'}];
  const report = resolveDependencies(root,offers,[]);
  assert.deepEqual(report,resolveDependencies(root,offers.reverse(),[]));
  assert.deepEqual(report.blockers,[]);
  assert.deepEqual(names(report),['demo.shared','demo.left','demo.right','demo.root']);
  assert.deepEqual(report.steps[0],{id:'demo.shared',version:'2.0.0',source:mirror.source,sha256:shared.sha256});
  assert.equal(report.steps.at(-1).source,'selected.source');
  assert.throws(()=>report.steps[0].source='other.source');
  assert.throws(()=>report.steps.pop());
  assert.throws(()=>report.blockers.push({}));
  assert.throws(()=>report.steps=[]);
  assert.deepEqual(names(resolveDependencies(root,[left,right],[shared])),['demo.left','demo.right','demo.root']);
  assert.deepEqual(resolveDependencies(root,[],[root,left,right,shared]),{steps:[],blockers:[]});
});

test('resolution never returns partial steps for missing, conflicting or cyclic paths',()=>{
  const root = release('root',{left:1,right:1}), left = release('left',{shared:1});
  const shared = release('shared');
  blocked(resolveDependencies(root,[left,shared],[]),'MISSING_PIN','demo.right','demo.root');
  const right = release('right',{shared:2});
  blocked(resolveDependencies(root,[left,shared,right],[]),'VERSION_CONFLICT','demo.shared','demo.right');
  const cyclic = release('right',{root:1});
  blocked(resolveDependencies(root,[cyclic],[left,shared]),'DEPENDENCY_CYCLE','demo.root','demo.right');
});

test('active immutable versions, contradictory mirrors and transitive revocations block resolution',()=>{
  const root = release('root',{lib:1}), lib = release('lib',{base:1}), base = release('base');
  const fork = {...base,sha256:'f'.repeat(64),source:'other.lab'};
  const falseLabel = {...base,manifest:{...base.manifest,label:'changed'}};
  blocked(resolveDependencies(root,[fork],[lib,base]),'VERSION_PINNED','demo.base','demo.lib');
  for (const conflict of [fork,falseLabel])
    blocked(resolveDependencies(root,[base,conflict],[lib,base]),'AMBIGUOUS_PIN','demo.base','demo.lib');
  blocked(resolveDependencies(root,[falseLabel],[lib,base]),'AMBIGUOUS_PIN','demo.base','demo.lib');
  blocked(resolveDependencies(root,[],[lib,base],new Set([base.sha256])),'REVOKED','demo.base','demo.lib');
  blocked(resolveDependencies(root,[],[],new Set([root.sha256])),'REVOKED','demo.root');
  assert.deepEqual(names(resolveDependencies(root,[base,fork],[lib,base],new Set([fork.sha256]))),['demo.root']);
});

test('index conflicting sources before target filtering, distinguish incompatible and revoked-only pins',()=>{
  const root = release('root',{lib:1}), lib = {...release('lib'),size:230};
  const mirror = {...lib,source:'other.lab',size:231};
  const incompatible = {...lib,compatible:false};
  assert.deepEqual([...indexOffers([lib,mirror]).ambiguous],['demo.lib@1.0.0']);
  blocked(resolveDependencies(root,[incompatible],[]),'INCOMPATIBLE','demo.lib','demo.root');
  blocked(resolveDependencies(root,[lib],[],new Set([lib.sha256])),'REVOKED','demo.lib','demo.root');
  blocked(resolveDependencies(root,[mirror,incompatible],[]),'AMBIGUOUS_PIN','demo.lib','demo.root');
});

test('reject a change requiring simultaneous upgrades or breaking an unrelated active dependent',()=>{
  const old = release('lib'), reader = release('reader',{lib:1});
  const lib = release('lib',{},2), next = release('reader',{lib:2},2);
  blocked(resolveDependencies(lib,[],[reader,old]),'REVERSE_PIN','demo.lib','demo.reader');
  blocked(resolveDependencies(next,[lib],[old,reader]),'REVERSE_PIN','demo.lib','demo.reader');
});

test('move a dependent off the previous version first if every intermediate catalog is valid',()=>{
  const installed = [release('lib'),release('reader',{lib:1})];
  const root = release('root',{lib:2,reader:2});
  const offers = [release('lib',{},2),release('reader',{},2),root];
  const report = resolveDependencies(root,offers,installed);
  assert.deepEqual(names(report),['demo.reader','demo.lib','demo.root']);
  const active = new Map(installed.map(({manifest:m})=>[m.id,m]));
  for (const {id,sha256} of report.steps) {
    active.set(id,offers.find(r=>r.sha256===sha256).manifest);
    createCatalog([...active.values()].map(m=>JSON.stringify(m)),new Map());
  }
});

test('cap traversal and final store size while allowing replacements in a full store',()=>{
  const chain = Array.from({length:256},(_,i)=>release('n'+i,i ? {['n'+(i-1)]:1} : {}));
  const full = resolveDependencies(chain.at(-1),chain,[]);
  assert.equal(full.steps.length,256);
  const extra = release('extra',{n255:1});
  blocked(resolveDependencies(extra,chain,[]),'CATALOG_LIMIT','demo.n0','demo.n1');
  blocked(resolveDependencies(extra,[],chain),'CATALOG_LIMIT','demo.extra');
  assert.deepEqual(names(resolveDependencies(release('n255',{},2),[],chain)),['demo.n255']);
});

test('match every legal three-package upgrade order against the existing catalog validator',()=>{
  const ids = ['a','b','c'];
  function valid(items) {
    try { createCatalog(items.map(r=>JSON.stringify(r.manifest)),new Map()); }
    catch { return false; }
    return true;
  }
  // The six possible directed edges give 64 graphs, of which 25 are acyclic.
  function graphs(version) {
    return Array.from({length:64},(_,mask)=>ids.map((id,i)=>{
      const deps = ids.filter(other=>other!==id).filter((_,j)=>mask & (1<<(2*i+j)));
      return release(id,Object.fromEntries(deps.map(dep=>[dep,version])),version);
    })).filter(valid);
  }
  const root = release('root',{a:2,b:2,c:2});
  const before = graphs(1), after = graphs(2);
  assert.equal(before.length*after.length,625);
  for (const installed of before) for (const offers of after) {
    const safe = ['012','021','102','120','201','210'].filter(order=>{
      const active = [...installed];
      return [...order].every(i=>{
        active[i] = offers[i];
        return valid(active);
      });
    });
    const result = resolveDependencies(root,offers,installed);
    assert.equal(result.blockers.length===0,safe.length>0);
    if (safe.length) {
      const order = result.steps.slice(0,-1).map(s=>offers.findIndex(r=>r.sha256===s.sha256)).join('');
      assert.ok(safe.includes(order));
      assert.equal(result.steps.at(-1).id,'demo.root');
    } else assert.deepEqual(result.steps,[]);
  }
});

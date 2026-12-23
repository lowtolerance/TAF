import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalog,parseManifest} from '@lowtolerance/taf/manifest';
const app = {schema:1,id:'example.main',entry:'main',label:'Main',version:'1.2.3',taf:'^1.2.4'};
const dep = {...app,id:'example.lib',entry:'lib',requires:['settings']};
const json = extra=>JSON.stringify({...app,...extra});
const dependencies = {[dep.id]:dep.version};
test('validate immutable capability and migration metadata before binding code',()=>{
  const m=parseManifest(json({events:['board.open.v1'],locales:['en-US'],panels:['main'],
    lifecycle:{policy:'resume',checkpointSchema:1},accessibility:{plain:true}}));
  assert.throws(()=>m.lifecycle.policy='drain');
  assert.throws(()=>m.events.push('x'));
  assert.equal(parseManifest(json({taf:'^1.3.1'})).taf,'^1.3.1');
  assert.throws(()=>parseManifest(json({taf:'^1.3.1'}),{target:'1.3.0'}));
  for (const patch of [{taf:'^1.3.2'},{taf:'^2.0.0'},{dependencies:[]},{events:['bad']},
      {lifecycle:{policy:'resume'}},{storageSchema:-1},{accessibility:{plain:1}}])
    assert.throws(()=>parseManifest(json(patch)));
});
test('check transitive grants on every launch and never pass dependency privileges',()=>{
  const entries=new Map([app,dep].map(m=>[m.id,{...m,app:()=>1}]));
  const grants=new Map([['settings',42]]);
  const manifests=[json({dependencies}),json(dep)];
  const catalog=createCatalog(manifests,entries,id=>id===dep.id ? grants : new Map());
  assert.equal(catalog.discover().length,2);
  catalog.launch(app.id,(_,s)=>assert.equal(s.settings,undefined));
  grants.clear();
  assert.throws(()=>catalog.launch(app.id,assert.fail),/unavailable/);
  assert.throws(()=>createCatalog(manifests.slice(0,1),entries),/dependency/);
  assert.throws(()=>createCatalog([manifests[0],json({...dep,dependencies:{[app.id]:app.version}})],entries),/Circular/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalog,parseManifest} from './index.js';

const m = {schema:1,id:'demo.notes',label:'Notes',version:'1.0.0',taf:'^1.3.0',
  entry:'notes',requires:['settings'],optional:['audio']};
const json = JSON.stringify(m);
test('reject incompatible, ambiguous and executable descriptors',()=>{
  for (const patch of [{entry:'../notes'},{entry:'node x'},{id:'notes'},{schema:2},
    {label:'\x1b[2J'},{taf:'*'},{optional:['settings']},{path:'x'},{version:'latest'}])
    assert.throws(()=>parseManifest(JSON.stringify({...m,...patch})));
  assert.throws(()=>parseManifest(' '.repeat(8193)));
  assert.throws(()=>createCatalog([json,json],new Map()));
});
test('recheck grants and pinned bindings at launch and expose only declared services',()=>{
  const app = ()=>42;
  const bindings = new Map([[m.id,{...m,app}]]);
  const grants = new Map([['secret',1]]);
  const catalog = createCatalog([json],bindings,()=>grants);
  assert.deepEqual(catalog.discover(),[]);
  grants.set('settings',2);
  assert.deepEqual(catalog.discover(),[{id:m.id,label:m.label}]);
  assert.equal(catalog.launch(m.id,(fn,s)=>{
    assert.deepEqual({...s},{settings:2});
    return fn();
  }),42);
  grants.clear();
  assert.throws(()=>catalog.launch(m.id,assert.fail),/unavailable/);
  grants.set('settings',2);
  bindings.get(m.id).version='2.0.0';
  assert.throws(()=>catalog.launch(m.id,assert.fail),/unavailable/);
  assert.deepEqual(createCatalog([json],bindings).discover(),[]);
});

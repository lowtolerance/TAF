import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseManifest} from '@lowtolerance/taf/manifest';
import {PackageError} from '@lowtolerance/taf/packages';
import {evaluatePolicy} from '../../src/packages/policy.js';

const inventory = {bytes:512,entries:[{},{}]};
function release(patch={},grants=[]) {
  const manifest = parseManifest(JSON.stringify({
    schema:1,id:'test.notes',label:'Notes',entry:'notes',version:'1.0.0',taf:'^1.3.0',...patch,
  }));
  return {manifest,grants,missing:manifest.requires.filter(name=>!grants.includes(name))};
}

test('service declarations, actual approvals and direct dependency pins are compared independently',()=>{
  const current = release({
    version:'1.9.0',requires:['storage','profile'],optional:['audio','locale'],
    dependencies:{'test.base':'1.0.0','test.old':'2.0.0','test.static':'3.0.0'},
  },['profile','storage']);
  const candidate = release({
    version:'1.10.0',requires:['audio','storage'],optional:['network','locale'],
    dependencies:{'test.static':'3.0.0','test.new':'0.1.0','test.base':'2.0.0'},
  },['storage','audio']);
  const result = evaluatePolicy(candidate,current,inventory,{allowServices:['audio','storage']});
  assert.equal(result.direction,'upgrade');
  assert.deepEqual(result.permissions,[
    {service:'audio',before:'optional',after:'required',wasGranted:false,granted:true},
    {service:'locale',before:'optional',after:'optional',wasGranted:false,granted:false},
    {service:'network',before:'absent',after:'optional',wasGranted:false,granted:false},
    {service:'profile',before:'required',after:'absent',wasGranted:true,granted:false},
    {service:'storage',before:'required',after:'required',wasGranted:true,granted:true},
  ]);
  assert.deepEqual(result.dependencies,[
    {id:'test.base',before:'1.0.0',after:'2.0.0'},
    {id:'test.new',after:'0.1.0'},
    {id:'test.old',before:'2.0.0'},
    {id:'test.static',before:'3.0.0',after:'3.0.0'},
  ]);
  assert.deepEqual(result.warnings,['GRANT_INCREASE','REQUIRED_INCREASE']);
  assert.deepEqual(result.blockers,[]);
  assert.deepEqual(evaluatePolicy(current,candidate,inventory).blockers,[]);
  for (const value of [result,result.permissions,...result.permissions,result.dependencies,
    ...result.dependencies,result.warnings,result.blockers,result.policy,result.policy.allowServices])
    assert.ok(Object.isFrozen(value));
});

test('replacement flags cover storage, checkpoint, lifecycle, entry, downgrade and loss of plain mode',()=>{
  const current = release({version:'2.0.0',storageSchema:2,lifecycle:{policy:'resume',checkpointSchema:1},
    accessibility:{plain:true}});
  const prior = release({version:'1.9999999.9',entry:'old',lifecycle:{policy:'drain'}});
  const policy = {denyStorageChange:true,requirePlain:true,denyDowngrade:true};
  const result = evaluatePolicy(prior,current,inventory,policy);
  assert.equal(result.direction,'downgrade');
  assert.deepEqual(result.warnings,['CHECKPOINT_CHANGE','DOWNGRADE','ENTRY_CHANGE',
    'LIFECYCLE_CHANGE','PLAIN_REGRESSION','STORAGE_CHANGE']);
  assert.deepEqual(result.blockers,['DOWNGRADE_DENIED','PLAIN_REQUIRED','STORAGE_CHANGE_DENIED']);
  const restored = evaluatePolicy(current,prior,inventory,policy);
  assert.deepEqual(restored.blockers,['STORAGE_CHANGE_DENIED']);
  const bumped = release({...current.manifest,lifecycle:{policy:'resume',checkpointSchema:2},storageSchema:3});
  assert.deepEqual(evaluatePolicy(bumped,current,inventory).warnings,['CHECKPOINT_CHANGE','STORAGE_CHANGE']);
  assert.deepEqual(evaluatePolicy(current,current,inventory,policy).warnings,[]);
  assert.equal(evaluatePolicy(current,current,inventory).direction,'same');
  assert.equal(evaluatePolicy(release({version:'1.0.10'}),release({version:'1.0.9'}),inventory).direction,'upgrade');
});

test('new, changed-grant and removal plans never reuse an active permission',()=>{
  const app = release({requires:['settings'],optional:['audio'],storageSchema:4},['settings','audio']);
  const policy = {allowServices:[],denyStorageChange:true,requirePlain:true,maxBytes:0,maxFiles:0};
  const first = evaluatePolicy(app,undefined,inventory,policy);
  assert.equal(first.direction,'new');
  assert.deepEqual(first.warnings,['GRANT_INCREASE']);
  assert.deepEqual(first.blockers,['MAX_BYTES','MAX_FILES','PLAIN_REQUIRED','SERVICE_DENIED']);
  const fresh = evaluatePolicy(release(app.manifest),app,inventory,{allowServices:[],maxBytes:512,maxFiles:2});
  assert.deepEqual(fresh.blockers,['MISSING_GRANT']);
  assert.ok(fresh.permissions.every(p=>p.wasGranted && !p.granted));
  const removal = evaluatePolicy(undefined,app,undefined,policy);
  assert.equal(removal.direction,'remove');
  assert.ok(removal.permissions.every(p=>p.wasGranted && !p.granted && p.after==='absent'));
  assert.deepEqual(removal.blockers,[]);
  assert.deepEqual(removal.warnings,[]);
});

test('the same policy has one serialized order and never retains caller arrays',()=>{
  const input = {maxFiles:2,allowServices:['settings','audio'],requirePlain:false};
  const app = release();
  const result = evaluatePolicy(app,undefined,inventory,input);
  const copy = Object.assign(Object.create(null),{requirePlain:false,allowServices:['audio','settings'],maxFiles:2});
  assert.equal(JSON.stringify(result),JSON.stringify(evaluatePolicy(app,undefined,inventory,copy)));
  input.maxFiles = 0;
  input.allowServices.push('network');
  assert.deepEqual(result.policy,{allowServices:['audio','settings'],maxFiles:2,requirePlain:false});
});

test('strict policy validation rejects ambiguous or executable fields without echoing data',()=>{
  let calls = 0;
  const get = ()=>{calls++;return true;};
  const accessor = Object.defineProperty({},'requirePlain',{enumerable:true,get});
  const list = Object.defineProperty([],'0',{enumerable:true,get});
  const invalid = [
    null,false,'policy',[],new Date(),{privateName:true},{[Symbol()]:1},accessor,
    Object.create({allowServices:[]}),Object.defineProperty({},'maxFiles',{value:0}),
    new Proxy({},{getPrototypeOf:get}),{allowServices:new Proxy([],{get})},
    {allowServices:list},{allowServices:['x','x']},{allowServices:['Bad']},{allowServices:[1]},
    {allowServices:Array(3)},{allowServices:Array.from({length:257},(_,i)=>'s'+i)},
    {allowServices:'x'},{allowServices:['privateName\x1b[2J']},{allowServices:['']},
    {denyDowngrade:1},{requirePlain:'true'},{denyStorageChange:null},{maxFiles:-1},{maxFiles:0.5},
    {maxBytes:NaN},{maxBytes:Infinity},{maxBytes:Number.MAX_SAFE_INTEGER+1},{maxBytes:'42'},
  ];
  for (const policy of invalid)
    assert.throws(()=>evaluatePolicy(release(),undefined,inventory,policy),
      e=>e instanceof PackageError && !/privateName|\x1b/.test(e.message));
  assert.equal(calls,0);
});

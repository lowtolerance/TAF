import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';
import {readArchive} from '../../src/packages/archive.js';
import {inventory} from '../../src/packages/inventory.js';

const tar = (...items)=>readArchive(archive(entry('app/taf.json','{}'),...items));
const file = (name,body)=>entry('app/'+name,body);

test('inventory is deterministic, immutable and independent of archive storage',()=>{
  const binary = Buffer.from([0,255,13,10]);
  const items = [file('bin/asset',binary),file('A','a'),file('empty',''),entry('app/bin/','','5')];
  const files = tar(...items);
  const report = inventory(files);
  assert.deepEqual(report,inventory(tar(...items.reverse())));
  assert.deepEqual(report.entries.map(e=>[e.path,e.size,e.change]),[
    ['A',1,'added'],['bin/asset',4,'added'],['empty',0,'added'],['taf.json',2,'added'],
  ]);
  assert.equal(report.bytes,7);
  assert.deepEqual(report.removed,[]);
  assert.deepEqual(report.warnings,[]);
  files.get('bin/asset').fill(1);
  assert.equal(report.entries[1].sha256,createHash('sha256').update(binary).digest('hex'));
  for (const value of [report,report.entries,...report.entries,report.removed,report.warnings])
    assert.ok(Object.isFrozen(value));
});

test('diffs use exact paths and hashes, including same-size content edits and case renames',()=>{
  const prior = inventory(tar(file('z'),file('A'),file('Cue','One'),file('book','One')));
  const next = inventory(tar(file('cue','One'),file('book','Two')),prior);
  assert.deepEqual(next.entries.map(e=>[e.path,e.change]),[
    ['book','changed'],['cue','added'],['taf.json','unchanged'],
  ]);
  assert.deepEqual(next.removed,['A','Cue','z']);
  assert.deepEqual(inventory(new Map(),next),{
    bytes:0,entries:[],removed:['book','cue','taf.json'],warnings:[],
  });
  assert.ok(prior.entries.every(e=>e.change==='added'));
});

test('risk markers include nested packages, mixed case and hidden paths, omitting all script data',()=>{
  const report = inventory(tar(
    file('package.json','{"scripts":{},"main":"private-entry.js"}'),
    file('NODE_MODULES/lib/PACKAGE.JSON',JSON.stringify({scripts:{install:'private-script\x1b[2J'}})),
    file('NODE_MODULES/lib/.git/config','private-value'),
    file('assets/.env','private-secret'),
    file('NODE_MODULES/lib/native.NODE','private-binary'),
    file('bad/package.json','{"scripts":"private-invalid"}'),
  ));
  assert.deepEqual(report.warnings,['HIDDEN_FILE','NATIVE_ADDON','NODE_MODULES','NPM_INVALID','NPM_SCRIPTS']);
  assert.doesNotMatch(JSON.stringify(report),/private|\x1b/);
  for (const native of [file('binding.gyp'),file('package.json','{"gypfile":true}')])
    assert.deepEqual(inventory(tar(native)).warnings,['NATIVE_ADDON']);
  assert.deepEqual(inventory(tar(file('not_node_modules/script.node.js'),
    file('package.json','{"scripts":{},"gypfile":false}'))).warnings,[]);
});

test('invalid npm metadata yields fixed warnings without leaking JSON diagnostics',()=>{
  for (const data of [
    'null','[]','{"scripts":null}','{"scripts":[]}',Buffer.from([0xff]),
    '{"scripts":{"test":"private"},"scri\\u0070ts":{}}','{"name":"private"',
  ]) {
    const report = inventory(tar(file('package.json',data)));
    assert.deepEqual(report.warnings,['NPM_INVALID']);
    assert.doesNotMatch(JSON.stringify(report),/private/);
  }
  assert.deepEqual(inventory(tar(file('package.json','{"scripts":{"test":42}}'))).warnings,
    ['NPM_INVALID','NPM_SCRIPTS']);
});

test('metadata budgets limit decoding, preserve hashes and prioritize root review in every order',()=>{
  const limit = 64*1024;
  const root = file('package.json','{"scripts":{"start":"private"}}'.padEnd(limit));
  const extra = file('lib/package.json','{"gypfile":true}'.padEnd(limit+1));
  const single = inventory(tar(root,extra));
  assert.deepEqual(single.warnings,['NPM_OVERSIZE','NPM_SCRIPTS']);
  assert.equal(single.bytes,2*limit+3);
  const nested = Array.from({length:8},(_,i)=>file('a'+i+'/package.json','{}'.padEnd(limit)));
  const combined = inventory(tar(...nested,root));
  assert.deepEqual(combined,inventory(tar(root,...nested.reverse())));
  assert.equal(combined.entries.length,10);
  assert.deepEqual(combined.warnings,['NPM_OVERSIZE','NPM_SCRIPTS']);
});

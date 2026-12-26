import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PackageError} from '@lowtolerance/taf/packages';
import {readSnapshot,sibling,writeSnapshot} from '../../src/registry/snapshot.js';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

const hash = bytes=>createHash('sha256').update(bytes).digest('hex');
const settings = {id:'lab.mirror',publisher:'example.lab',visibility:'private'};
const manifest = {schema:1,id:'example.notes',label:'Notes',version:'1.9.0',entry:'notes',taf:'^1.3.0'};

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'taf registry ü ')), file = join(dir,'index.json');
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const marker = join(dir,'executed');
  function pack(name,descriptor=JSON.stringify(manifest)) {
    const bytes = archive(entry('pkg/taf.json',descriptor),
      entry('pkg/app.js',"require('node:fs').writeFileSync("+JSON.stringify(marker)+",'ran')"),
      entry('pkg/package.json',JSON.stringify({scripts:{install:'node app.js'}})));
    writeFileSync(join(dir,name),bytes);
    return bytes;
  }
  const save = archives=>writeSnapshot(file,{...settings,archives});
  return {dir,file,marker,pack,save};
}

test('snapshots inspect only supplied archives, sort versions numerically and round-trip exact bytes',t=>{
  const {file,dir,marker,pack,save} = fixture(t);
  const bytes = pack('notes.tgz');
  pack('new.tgz',JSON.stringify({...manifest,version:'1.10.0',taf:'^1.4.0',requires:['audio']}));
  pack('other.tgz',JSON.stringify({...manifest,id:'example.a',taf:'1.6.0'}));
  writeFileSync(join(dir,'ignored.tgz'),'corrupted');
  const archives = ['notes.tgz','other.tgz','new.tgz'];
  const first = save(archives);
  assert.equal(first.sha256,hash(readFileSync(file)));
  assert.equal(existsSync(marker),false);
  assert.deepEqual(first.snapshot.releases.map(r=>r.file),['other.tgz','new.tgz','notes.tgz']);
  assert.deepEqual(archives,['notes.tgz','other.tgz','new.tgz']);
  const notes = first.snapshot.releases.at(-1);
  assert.equal(notes.sha256,hash(bytes));
  assert.equal(notes.size,bytes.length);
  assert.deepEqual(first.snapshot.releases[1].manifest.requires,['audio']);
  assert.doesNotMatch(JSON.stringify(first),/executed|node app.js|taf registry ü/);
  const copy = join(dir,'copy.json');
  assert.deepEqual(writeSnapshot(copy,{...settings,archives:archives.slice().reverse()}),first);
  assert.throws(()=>save(archives),/already exists/);
  assert.deepEqual(readFileSync(file),readFileSync(copy));
  rmSync(join(dir,'notes.tgz'));
  writeFileSync(join(dir,'new.tgz'),'changed');
  const second = readSnapshot(file);
  assert.deepEqual(second,first);
  assert.throws(()=>second.snapshot.releases[1].manifest.requires.push('mail'));
  assert.throws(()=>second.snapshot.publisher='other.publisher');
  assert.throws(()=>second.snapshot.releases.pop());
  assert.throws(()=>second.snapshot.releases[0].size=99);
  const pretty = JSON.stringify(second.snapshot,null,2);
  writeFileSync(file,pretty);
  assert.deepEqual(readSnapshot(file),{snapshot:second.snapshot,sha256:hash(pretty)});
  assert.notEqual(hash(pretty),first.sha256);
});

test('snapshot builder rejects ambiguous inputs and never reads accessors',t=>{
  const {dir,file,pack,save} = fixture(t);
  pack('a.tgz');
  pack('alias.tgz',JSON.stringify({...manifest,label:'Alias'}));
  assert.throws(()=>save(['a.tgz','A.tgz']),/case-conflicting/);
  assert.throws(()=>save(['a.tgz','alias.tgz']),/Duplicate registry release/);
  let called = false;
  const options = {...settings,archives:['a.tgz']};
  const unsafe = {...options,get id(){called = true;}};
  const names = [];
  Object.defineProperty(names,'0',{enumerable:true,get(){called = true;}});
  for (const bad of [unsafe,{...options,unknown:true},{...options,archives:names},
    {...options,id:'nodot'},{...options,publisher:'a.b\n'},{...options,visibility:'unknown'},
    {...options,archives:[]},{...options,archives:Array(257).fill('a.tgz')}])
    assert.throws(()=>writeSnapshot(file,bad),PackageError);
  assert.equal(called,false);
  assert.deepEqual(readdirSync(dir).sort(),['a.tgz','alias.tgz']);
});

test('snapshot reader validates every field and rejects duplicate keys, invalid UTF-8 and oversized files',t=>{
  const {file,pack,save} = fixture(t);
  pack('a.tgz');
  const {snapshot} = save(['a.tgz']);
  const release = snapshot.releases[0];
  const json = JSON.stringify(snapshot);
  function reject(data) {
    writeFileSync(file,data);
    assert.throws(()=>readSnapshot(file),error=>error instanceof PackageError &&
      !/private-sentinel|taf registry ü|\\u001b/.test(error.message));
  }
  for (const bad of [null,[],{...snapshot,extra:true},{...snapshot,schema:2},
    {...snapshot,releases:[]},{...snapshot,releases:Array(257).fill(release)},
    {...snapshot,id:'lab.'},{...snapshot,publisher:'private-sentinel'}]) reject(JSON.stringify(bad));
  for (const delta of [{file:'../file.tgz'},{size:0},{size:0.5},{size:8388609},{bad:true},
    {sha256:'bad'},{manifest:null},{manifest:{...manifest,taf:'^2.0.0'}},
    {manifest:{...manifest,requires:['bad\u001b']}}])
    reject(JSON.stringify({...snapshot,releases:[{...release,...delta}]}));
  reject(JSON.stringify({...snapshot,releases:[release,{...release,file:'other.tgz',
    manifest:{...release.manifest,version:'1.11.0'}}]}));
  reject(json.replace('"schema":1','"schema":1,"\\u0073chema":1'));
  reject(json.replace('"label":','"label":"private-sentinel","label":'));
  reject(Buffer.from([0xff]));
  reject(json+' '.repeat(2*1024*1024));
  reject('{"private-sentinel"');
});

test('snapshot creation refuses invalid archives without leaving stages or partial files',t=>{
  const {file,pack,dir,save} = fixture(t);
  pack('good.tgz');
  writeFileSync(join(dir,'bad.tgz'),'private-sentinel');
  assert.throws(()=>save(['good.tgz','bad.tgz']),PackageError);
  for (const data of [Buffer.from([0xff]),' '.repeat(8193),JSON.stringify({...manifest,taf:'^broken'}),
    JSON.stringify(manifest).replace('"schema":1','"schema":1,"\\u0073chema":1')]) {
    pack('bad.tgz',data);
    assert.throws(()=>save(['good.tgz','bad.tgz']),PackageError);
  }
  assert.equal(existsSync(file),false);
  assert.deepEqual(readdirSync(dir).sort(),['bad.tgz','good.tgz']);
});

test('only portable siblings of an unlinked local snapshot can supply release bytes',t=>{
  const {file,pack,dir,save} = fixture(t);
  pack('ok.tgz');
  assert.equal(sibling(file,'ok.tgz'),join(dir,'ok.tgz'));
  for (const name of ['.hidden.tgz','./a.tgz','../a.tgz','a\\b.tgz','/a.tgz','file:a.tgz',
    ' C:ok.tgz','AUX.tgz','com1.a.tgz','https://host/a.tgz','a\n.tgz','ok.tgz ','x'.repeat(237)+'.tgz'])
    assert.throws(()=>sibling(file,name),PackageError);
  for (const path of ['//host/file','\\\\host\\file',' x.json','https://host','x://host','name:stream'])
    assert.throws(()=>sibling(path,'ok.tgz'),PackageError);
  const real = join(dir,'real'), alias = join(dir,'alias');
  mkdirSync(real);
  mkdirSync(join(real,'inner'));
  symlinkSync(real,alias,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>readSnapshot(join(alias,'inner','registry.json')),/unlinked/);
  try { symlinkSync(join(dir,'ok.tgz'),join(dir,'linked.tgz')); }
  catch (error) {
    if (process.platform!=='win32' || error.code!=='EPERM') throw error;
  }
  if (existsSync(join(dir,'linked.tgz'))) {
    assert.throws(()=>save(['linked.tgz']),/regular/);
    assert.throws(()=>readSnapshot(join(dir,'linked.tgz')),/regular/);
  }
});

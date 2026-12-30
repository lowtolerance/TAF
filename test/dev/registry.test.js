import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {registryCommand} from '../../src/dev/registry.js';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';

const cli = fileURLToPath(new URL('../../src/dev/cli.js',import.meta.url));
const forbidden = /private-sentinel|[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f]/i;
const origin = 'club.private', publisher = 'example.publisher';
const app = 'example.reader', lib = 'example.lib';
const selected = [app+'@1.0.0','--from',origin];

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(),'taf registry ü '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:4}));
  const store = join(cwd,'local store'), marker = join(cwd,'executed');
  const code = 'require("node:fs").writeFileSync('+JSON.stringify(marker)+',"private-sentinel")';
  function pack(file,changes={}) {
    const manifest = {schema:1,id:app,label:'Reader',version:'1.0.0',entry:'reader',taf:'^1.3.0',...changes};
    writeFileSync(join(cwd,file),archive(
      entry('app/taf.json',JSON.stringify(manifest)),entry('app/main.cjs',code),
      entry('app/package.json',JSON.stringify({main:'main.cjs',scripts:{install:'node main.cjs'}}))));
    return file;
  }
  function shell(status,...args) {
    const out = spawnSync(process.execPath,[cli,'registry',...args],{cwd,encoding:'utf8',timeout:20000});
    assert.ifError(out.error);
    assert.equal(out.status,status,out.stdout+out.stderr);
    assert.equal(out.stderr,'');
    assert.doesNotMatch(out.stdout,forbidden);
    return out.stdout;
  }
  function build(id,archives,visibility='private') {
    const file = join(cwd,id+'.json');
    const {snapshot,sha256} = json(true,'build',file,...archives,'--id',id,'--visibility',visibility,'--publisher',publisher);
    assert.equal(snapshot.id,id);
    assert.equal(snapshot.visibility,visibility);
    return {snapshot,sha256,source:['--source',file],pin:['--pin',id+'='+sha256]};
  }
  return {cwd,store,marker,local:['--store',store],pack,shell,build};
}

function json(ok,...args) {
  const result = registryCommand([...args,'--json']);
  assert.doesNotMatch(result.text,forbidden);
  const data = JSON.parse(result.text);
  assert.equal(result.ok,ok,result.text);
  assert.equal(data.schema,1);
  assert.equal(data.ok,ok);
  return data;
}

test('build and search multiple offline sources and resolve exact pins in order without execution',t=>{
  const {store,local,pack,build,marker,shell} = fixture(t);
  const reader = pack('reader.tgz',{dependencies:{[lib]:'1.0.0'}});
  const newer = pack('new.tgz',{version:'1.1.0',taf:'^1.4.0'});
  const library = pack('lib.tgz',{id:lib,label:'Core'});
  const a = JSON.parse(shell(0,'build','private.json',newer,reader,'--id',origin,'--publisher',publisher,
    '--visibility','private','--json'));
  assert.equal(a.ok,true);
  assert.equal(a.snapshot.releases.length,2);
  const b = build('club.public',[library],'public');
  const sources = ['--source','private.json',...b.source,...local];
  const rows = shell(0,'list',...sources,'--search','read');
  assert.match(rows,/example\.reader@1\.0\.0/);
  assert.match(rows,/incompatible/);
  assert.match(rows,/unpinned/);
  assert.doesNotMatch(rows,/example\.lib@/);
  const flags = [...sources,'--pin',origin+'='+a.sha256,...b.pin];
  const result = JSON.parse(shell(0,'list',...flags,'--id',app,'--compatible','--json'));
  assert.equal(result.sources.length,2);
  assert.deepEqual(result.releases.map(r=>r.manifest.version),['1.0.0']);
  const blocked = JSON.parse(shell(1,'resolve',...selected,...flags,'--revoke',b.snapshot.releases[0].sha256,'--json'));
  assert.equal(blocked.ok,false);
  assert.equal(blocked.steps.length,0);
  assert.equal(blocked.blockers[0].id,lib);
  const order = shell(0,'resolve',...selected,...flags);
  assert.match(order,/example\.lib@1\.0\.0 +from club\.public[\s\S]*example\.reader@1\.0\.0 +from club\.private/);
  assert.equal(existsSync(store),false);
  const dependency = [lib+'@1.0.0','--from','club.public',...flags];
  const {plan} = JSON.parse(shell(0,'plan',...dependency,'--json'));
  shell(0,'apply',...dependency,'--approve',plan.reviewId);
  const report = shell(0,'plan',...selected,...flags);
  assert.match(report,/Verified dependencies[\s\S]*example\.lib@1\.0\.0/);
  assert.ok(report.includes(b.snapshot.releases[0].sha256));
  assert.match(shell(1,'plan',...selected,...flags,'--revoke',b.snapshot.releases[0].sha256),/REVOKED_DEPENDENCY/);
  assert.equal(existsSync(marker),false);
});

test('a reviewed registry change uses host policy, shows its origin and reports available upgrades',t=>{
  const {cwd,store,local,build,pack,shell,marker} = fixture(t);
  const rules = join(cwd,'policy.json');
  const repo = build(origin,[pack('old.tgz',{requires:['settings']}),pack('new.tgz',{version:'1.2.0'})]);
  const flags = [...repo.source,...repo.pin,...local];
  const request = [...selected,...flags,'--grant','settings','--policy',rules];
  writeFileSync(rules,'{"allowServices":[]}');
  const denied = JSON.parse(shell(1,'plan',...request,'--json'));
  assert.equal(denied.applied,false);
  assert.deepEqual(denied.plan.blockers,['SERVICE_DENIED']);
  writeFileSync(rules,'{"allowServices":["settings"]}');
  const report = shell(0,'plan',...request);
  assert.ok(report.includes(repo.sha256));
  assert.ok(report.includes(publisher));
  const {plan} = json(true,'plan',...request);
  assert.ok(report.includes(plan.reviewId));
  assert.equal(plan.origin.id,origin);
  assert.equal(existsSync(store),false);
  const applied = JSON.parse(shell(0,'apply',...request,'--approve',plan.reviewId,'--json'));
  assert.equal(applied.applied,true);
  const index = join(store,'taf-store.json');
  const before = readFileSync(index);
  assert.equal(json(false,'apply',...request,'--approve',plan.reviewId).error.code,'TAF_REGISTRY');
  const updates = json(true,'list',...flags,'--updates').releases;
  assert.deepEqual(updates.map(r=>r.manifest.version),['1.2.0']);
  assert.equal(updates[0].installed.version,'1.0.0');
  assert.deepEqual(readFileSync(index),before);
  assert.equal(existsSync(marker),false);
});

test('a 1.5-only snapshot stays out of older and default compatible results',t=>{
  const {build,pack,marker} = fixture(t);
  const {source,pin} = build(origin,[pack('current.tgz',{taf:'^1.5.0'})]);
  const list = (...args)=>json(true,'list',...source,...pin,'--compatible',...args).releases;
  assert.deepEqual(list(),[]);
  assert.deepEqual(list('--target','1.4.0'),[]);
  assert.equal(list('--target','1.5.0')[0].manifest.id,app);
  assert.equal(existsSync(marker),false);
});

test('registry diagnostics reject ambiguous options, terminal controls and arbitrary paths',t=>{
  const {cwd,store,pack,shell,local,build} = fixture(t);
  const {source,pin} = build(origin,[pack('read.tgz')]);
  const hash = '1'.repeat(64);
  const flags = [...selected,...source,...pin,...local];
  for (const args of [
    ['list'],['list',...source,...source],['list',...source,...pin,...pin],
    ['list',...source,'--updates'],['list',...source,'--json'],['list',...source,'--target','1.6.0'],
    ['list',...source,'--pin',origin+'='+hash+'='],['list',...source,'--revoke',hash,'--revoke',hash],
    ['list',...source,'--grant','audio'],['list','--source','https://private-sentinel.test/file'],
    ['resolve',...flags,'--policy','x'],['plan',app,'--from',origin,...source,...local],
    ['plan',...flags,'--grant','audio','--grant','audio'],['plan',...flags,'--approve',hash],
    ['apply',...flags],['apply',...flags,'--approve',hash,...local],
    ['build',join(cwd,'x.json'),'read.tgz','--id',origin,'--publisher',publisher],
  ]) assert.equal(json(false,...args).error.code,'TAF_OPTIONS');
  assert.match(shell(0,'--help'),/Verify publishers independently/);
  assert.equal(JSON.parse(shell(1,'list','--private-sentinel\x1b[2J','--json')).error.code,'TAF_OPTIONS');
  assert.equal(json(false,'list','--source',join(cwd,'private-sentinel')).error.code,'TAF_REGISTRY');
  assert.equal(json(false,'plan',...flags,'--policy',join(cwd,'private-sentinel')).error.code,'TAF_POLICY');
  assert.equal(existsSync(store),false);
});

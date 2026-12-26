import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { packageCommand } from '../../src/dev/packages.js';

const cli = fileURLToPath(new URL('../../src/dev/cli.js',import.meta.url));
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const app = {
  schema:1, id:'example.reader', entry:'reader', label:'Reader', version:'1.0.0', taf:'^1.3.0',
  requires:['settings'], optional:['audio'], actions:['read'], events:['example.read.v1'], panels:['page'],
};

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'taf cli ü '));
  const store = join(dir,'local store'), marker = join(dir,'executed');
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  function pack(manifest) {
    const cwd = mkdtempSync(join(dir,'source-'));
    writeFileSync(join(cwd,'package.json'),JSON.stringify({
      name:manifest.id,version:manifest.version,type:'module',private:true,
      scripts:{prepack:'node app.js',install:'node app.js',postinstall:'node app.js'},
    }));
    writeFileSync(join(cwd,'taf.json'),JSON.stringify(manifest));
    writeFileSync(join(cwd,'app.js'),"import { writeFileSync } from 'node:fs'; writeFileSync("+
      JSON.stringify(marker)+",'ran');");
    const npm = process.env.npm_execpath || join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
    const useNode = existsSync(npm) && /npm-cli\.js$/.test(npm);
    const [pkg] = JSON.parse(execFileSync(useNode ? process.execPath : 'npm',[
      ...(useNode?[npm]:[]),'pack','--json','--offline','--ignore-scripts','--no-update-notifier',
      '--pack-destination',dir,'--loglevel=error',
    ],{cwd,encoding:'utf8',timeout:30000}));
    const file = join(dir,pkg.filename);
    return [file,'--sha256',hash(file)];
  }
  const local = ['--store',store];
  const run = (...args) => packageCommand([...args,...local]);
  function shell(...args) {
    const result = spawnSync(process.execPath,[cli,'packages',...args],{cwd:dir,encoding:'utf8',timeout:15000});
    assert.ifError(result.error);
    return result;
  }
  const snapshot = () => readdirSync(store,{recursive:true}).sort().map(path => {
    const file = join(store,path), stat = statSync(file);
    return [path,stat.mtimeMs,stat.isFile() ? hash(file) : null];
  });
  return {store,marker,local,pack,run,shell,snapshot};
}

test('packages CLI verifies an offline npm archive, explicit grants, upgrades and rollback without execution', t=>{
  const {store,marker,local,pack,run,shell,snapshot} = fixture(t);
  const first = pack(app), grant = ['--grant','settings'], both = [...grant,'--grant','audio'];
  const review = shell('review',...first,...local);
  assert.equal(review.status,0,review.stderr);
  assert.match(review.stdout,/Review only.*No package installed or services granted/);
  assert.match(review.stdout,/Confirm the publisher separately/);
  assert.match(review.stdout,/example\.reader@1\.0\.0/);
  assert.match(review.stdout,/3 files, \d+ bytes/);
  assert.match(review.stdout,/Required +settings\s+Optional +audio\s+Grants +none\s+Missing +settings/);
  assert.match(review.stdout,/Actions +read\s+Events +example\.read\.v1\s+Panels +page/);
  assert.ok(review.stdout.includes(first[2]));
  assert.match(run('list'),/None/);
  assert.match(run('install',...first,...both,'--dry-run'),/Dry run/);
  assert.equal(existsSync(store),false);
  assert.throws(()=>run('install',...first));
  assert.throws(()=>run('install',...first,...both,'--grant','undeclared'));
  assert.throws(()=>run('install',first[0],'--sha256','0'.repeat(64),...grant));
  const installed = shell('install',...first,...both,...local);
  assert.equal(installed.status,0,installed.stderr);
  assert.match(installed.stdout,/Installed/);
  assert.match(run('list'),/Grants +(settings, audio|audio, settings)/);
  const second = pack({...app,version:'1.1.0'});
  const before = snapshot();
  assert.ok(run('review',...second).includes(first[2]));
  assert.match(run('install',...second,...grant,'--dry-run'),/No changes made/);
  assert.deepEqual(snapshot(),before);
  const upgraded = run('install',...second,...grant);
  assert.ok(upgraded.includes(first[2]) && upgraded.includes(second[2]));
  assert.match(run('list'),/Grants +settings\n/);
  const history = run('history',app.id);
  assert.ok(history.includes(first[2]));
  const rollback = ['rollback',app.id,'--sha256',first[2]];
  const active = snapshot();
  assert.throws(()=>run(...rollback));
  assert.match(run(...rollback,...grant,'--dry-run'),/No changes made/);
  assert.match(run('remove',app.id,'--dry-run'),/No changes made/);
  assert.deepEqual(snapshot(),active);
  assert.match(run(...rollback,...grant),/Rolled back/);
  assert.ok(run('list').includes(first[2]));
  assert.match(run('list'),/Grants +settings\n/);
  assert.match(run('remove',app.id),/Removed/);
  assert.match(run('list'),/None/);
  assert.equal(existsSync(marker),false);
});

test('the selected compatibility profile and exact dependency versions follow every command', t=>{
  const {run,pack} = fixture(t);
  const target = ['--target','1.4.0'];
  const library = pack({...app,id:'example.library',taf:'^1.4.0',requires:[]});
  const reader = pack({...app,dependencies:{'example.library':'1.0.0'}});
  assert.throws(()=>run('review',...library));
  assert.match(run('install',...library,...target),/TAF 1\.4\.0/);
  assert.throws(()=>run('list'));
  assert.match(run('review',...reader,...target),/Dependencies +example\.library@1\.0\.0/);
  run('install',...reader,...target,'--grant=settings');
  assert.throws(()=>run('remove','example.library',...target));
  assert.match(run('history',app.id,...target),/None/);
  run('remove',app.id,...target);
  run('remove','example.library',...target);
});

test('package flags are strict and parse, file and archive errors cannot echo terminal controls', t=>{
  const {store,local,shell,run,pack} = fixture(t);
  const digest = ['--sha256','0'.repeat(64)];
  const control = '\x1b[31muntrusted\r\n\u009b0m';
  const invalid = pack({...app,label:control});
  for (const args of [
    ['list'],['list','--store='],['install','file',...local],
    ['review','file',...digest,...local,'--dry-run'],['list','unexpected',...local],
    ['list',...local,...local],['list',...local,'--target','1.3.1'],
    ['list',...local,'--grant','audio'],['history',app.id,...local,...digest],
    ['history','../reader',...local],['remove','reader',...local],
    ['install','file',...digest,...local,'--grant','audio','--grant','audio'],
    ['remove',app.id,...local,'--dry-run','--dry-run'],['rollback',app.id,...local,...digest,...digest],
    ['install','https://example.invalid/app.tgz',...digest,...local],
  ]) assert.throws(()=>packageCommand(args));
  assert.throws(()=>run('review','file',...digest,'--grant','audio,settings'));
  for (const args of [['list','--'+control],['history',control],['review',...invalid],
    ['review','missing-untrusted.tgz',...digest]]) {
    const result = shell(...args,...local);
    assert.equal(result.status,1);
    assert.equal(result.stdout,'');
    assert.ok(result.stderr.trim());
    assert.doesNotMatch(result.stderr,/untrusted|[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f]/i);
  }
  assert.equal(existsSync(store),false);
});

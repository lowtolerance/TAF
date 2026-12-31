import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {root} from '../../src/dev/project.js';

const cli = join(root,'src/dev/cli.js');
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(),'taf modular '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:5}));
  return cwd;
}
function command(cwd,...args) {
  return execFileSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',timeout:60000,
    env:{...process.env,npm_config_offline:'true'}});
}

test('runtime CLI honors repeatable features and rejects conflicting builds',t=>{
  const cwd = fixture(t);
  const {runtime} = JSON.parse(command(cwd,'runtime','my runtime','--profile','ui','--feature','game','--feature','graphics','--json'));
  assert.deepEqual(runtime.features,['game','graphics']);
  assert.ok(runtime.exports.includes('./ui/view'));
  const {runtime:games} = JSON.parse(command(cwd,'runtime','games','--app','craft','--app','game-studio',
    '--app','craft','--feature','audio','--json'));
  assert.deepEqual(games.apps,['craft','game-studio']);
  assert.equal(games.profile,'ui');
  assert.match(games.sha256,/^[a-f0-9]{64}$/);
  const verified = JSON.parse(command(cwd,'runtime','games','--verify','--feature','audio',
    '--app','game-studio','--app','craft','--json'));
  assert.deepEqual(verified.runtime,games);
  for (const key of ['./game/studio','./game/blocks','./voxel','./voxel/world','./audio','./ui/interactive'])
    assert.ok(games.exports.includes(key),key);
  for (const key of ['./game','./game/inventory','./physics','./3d'])
    assert.ok(!games.exports.includes(key),key);
  for (const args of [['runtime','my runtime'],['runtime','extra','--profile','ui','--profile','web'],
    ['build','--web','--standalone'],['build','--standalone','--min-cols','40']]) {
    const result = spawnSync(process.execPath,[cli,...args,'--json'],{cwd,encoding:'utf8',timeout:30000});
    assert.equal(result.status,1,result.stderr);
    assert.equal(JSON.parse(result.stdout).ok,false);
  }
});

for (const template of ['minimal','ui']) test(template+' starter runs offline as a single Node file',t=>{
  const cwd = fixture(t), project = join(cwd,'my app');
  command(cwd,'create',project,'--template',template);
  const pkg = JSON.parse(readFileSync(join(project,'package.json')));
  const installed = join(project,'node_modules/@lowtolerance/taf');
  const runtime = JSON.parse(readFileSync(join(installed,'package.json')));
  assert.equal(runtime.tafRuntime.profile,template==='minimal'?'core':'ui');
  assert.ok(!existsSync(join(installed,'src/dev')));
  const archive = pkg.dependencies['@lowtolerance/taf'].slice(5);
  assert.ok(statSync(join(project,archive)).size < (template==='minimal'?80_000:145_000));
  const {terminal} = JSON.parse(command(project,'build','--standalone','--json'));
  const file = join(project,terminal.file);
  assert.equal(statSync(file).size,terminal.bytes);
  assert.match(readFileSync(file,'utf8'),/MIT License/);
  // The only file in the second directory is the bundle. Drive the standard
  // streams as an ANSI terminal, asserting that raw mode is unwound on exit.
  const isolated = fixture(t);
  copyFileSync(file,join(isolated,'terminal.mjs'));
  const driver = `
    import assert from 'node:assert/strict';
    import {PassThrough} from 'node:stream';
    const input = Object.assign(new PassThrough(),{isTTY:true,setRawMode(on){this.isRaw=on}});
    const output = Object.assign(new PassThrough(),{isTTY:true,columns:80,rows:25});
    Object.defineProperty(process,'stdin',{value:input});
    Object.defineProperty(process,'stdout',{value:output});
    let printed = '', sent = false;
    output.on('data',bytes=>{
      printed += bytes.toString('latin1');
      if (!sent && printed.includes(${JSON.stringify(template==='minimal'?'Press':'Increment')})) {
        sent = true;
        setImmediate(()=>input.write(${JSON.stringify(template==='minimal'?'x':'\r\t\r')}));
      }
    });
    await import('./terminal.mjs');
    assert.ok(sent);
    assert.equal(input.isRaw,false);
  `;
  execFileSync(process.execPath,['--input-type=module','-e',driver],
    {cwd:isolated,env:{...process.env,TERM:'ansi'},timeout:20000});
});

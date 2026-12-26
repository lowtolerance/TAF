// Disposable by default. With a destination, pack only the contents of a clean Git archive.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const root = fileURLToPath(new URL('../', import.meta.url));
assert.ok(process.argv.length <= 3, 'Usage: node scripts/rehearse-release.mjs [empty-output-dir]');
const dest = process.argv[2] && resolve(process.argv[2]);
if (dest && existsSync(dest)) assert.deepEqual(readdirSync(dest), [], 'Output directory must be empty');
const work = mkdtempSync(join(tmpdir(), 'taf-w10-'));
const consumer = join(work, 'consumer');
const dist = join(work, 'archives');
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const run = (cwd, tool, args) => execFileSync(tool, args, {
  cwd, encoding:'utf8', timeout:90000, stdio:['ignore','pipe','inherit'],
}).trim();
const npmCLI = process.env.npm_execpath || (process.platform === 'win32' &&
  join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'));
const npm = (cwd, ...args) => {
  // npm's own update notifier can otherwise contact a registry even on a local pack.
  args.push('--offline', '--no-update-notifier', '--registry=http://127.0.0.1:1/', '--loglevel=error',
    '--ignore-scripts', '--no-audit', '--no-fund', '--cache', join(work, 'cache'));
  return npmCLI ? run(cwd, process.execPath, [npmCLI, ...args]) : run(cwd, 'npm', args);
};
const pack = cwd => JSON.parse(npm(cwd, 'pack', '--json', '--pack-destination', dist))[0];

function extractHead() {
  const git = (...args) => run(root, 'git', args);
  assert.equal(git('status', '--porcelain'), '', 'Archive rehearsal requires a clean checkout');
  const commit = git('rev-parse', '--verify', 'HEAD');
  const prefix = 'TAF-' + version;
  const archive = join(dist, prefix + '.zip');
  git('-c', 'core.autocrlf=false', 'archive', '--format=zip', '--prefix=' + prefix + '/', '-o', archive, commit);
  if (process.platform === 'win32') run(work, 'tar.exe', ['-xf', archive]);
  else run(work, 'unzip', ['-q', archive]);
  console.log('Source commit', commit);
  return join(work, prefix);
}

function release(source, path, name, expected) {
  const dir = join(source, path);
  const manifest = json(join(dir, 'package.json'));
  const lock = json(join(dir, 'package-lock.json'));
  assert.equal(manifest.private, true);
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  if (path) assert.equal(lock.packages['../..'].version, version);
  const packed = pack(dir);
  for (const item of [manifest, lock, lock.packages[''], packed]) {
    assert.equal(item.name, name);
    assert.equal(item.version, expected);
  }
  assert.equal(packed.filename, name.slice(1).replace('/', '-') + '-' + expected + '.tgz');
  const file = join(dist, packed.filename);
  return {file, sha256:digest(file), name, version:expected};
}

function buildApp(source, dir, version, jsx) {
  const cwd = join(consumer, dir);
  mkdirSync(cwd);
  const project = join(source, 'scripts/fixtures/w10');
  copyFileSync(join(project, 'app.tsx'), join(cwd, 'app.tsx'));
  const descriptor = json(join(project, 'taf.json'));
  version ??= descriptor.version;
  writeFileSync(join(cwd, 'taf.json'), JSON.stringify({...descriptor, version}));
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({name:'bird-count', version, private:true, type:'module'}));
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--strict', '--noEmitOnError',
    '--verbatimModuleSyntax', '--target', 'ES2022', '--module', 'NodeNext', '--lib', 'ES2022',
    '--typeRoots', join(root, 'node_modules/@types'), '--types', 'node', '--jsx', jsx,
    '--jsxImportSource', '@lowtolerance/taf', 'app.tsx', ...(jsx === 'react-jsx' ? ['../foundations.ts'] : [])],
    {cwd, stdio:'inherit'});
  const file = join(dist, pack(cwd).filename);
  return {file, sha256:digest(file), dir, version};
}

try {
  mkdirSync(dist);
  mkdirSync(consumer);
  const source = dest ? extractHead() : root;
  const core = release(source, '', '@lowtolerance/taf', version);
  const kit = release(source, 'packages/kit', '@lowtolerance/taf-kit', version);
  const audio = release(source, 'packages/audio', '@lowtolerance/taf-audio', '0.3.0-dev.1');
  const files = readdirSync(dist).sort();
  assert.equal(files.length, dest ? 4 : 3);
  const sums = files.map(name => digest(join(dist, name)) + '  ' + name + '\n').join('');
  writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}');
  const install = (...args) => npm(consumer, 'install', ...args);
  const node = (...args) => run(consumer, process.execPath, args);
  install(core.file, kit.file);
  const installed = pkg => json(join(consumer, 'node_modules', pkg.name, 'package.json'));
  for (const pkg of [core, kit]) assert.equal(installed(pkg).version, pkg.version);
  assert.equal(node(join('node_modules', core.name, installed(core).bin.taf), '--version'), version);
  copyFileSync(join(source, 'scripts/fixtures/foundations.ts'), join(consumer, 'foundations.ts'));
  copyFileSync(join(source, 'scripts/fixtures/w10/check.mjs'), join(consumer, 'check.mjs'));
  const first = buildApp(source, 'development', undefined, 'react-jsxdev');
  const next = buildApp(source, 'production', '1.0.1', 'react-jsx');
  writeFileSync(join(consumer, 'approved.json'), JSON.stringify({kit, first, next}));
  const baseline = node('check.mjs', 'silent');
  assert.match(baseline, /^[a-f0-9]{64}$/);
  for (let i = 0; i < 2; i++) {
    install(audio.file);
    assert.equal(installed(audio).version, audio.version);
    assert.equal(node('check.mjs', 'audio'), baseline);
    npm(consumer, 'uninstall', audio.name);
    assert.equal(node('check.mjs', 'silent'), baseline);
  }
  npm(consumer, 'uninstall', kit.name);
  npm(consumer, 'ci');
  assert.deepEqual(readdirSync(join(consumer, 'node_modules/@lowtolerance')), ['taf']);
  node('foundations.js');
  console.log('Offline byte/cell app, settings, rollback, audio removal/reinstall and core-only 1.3 fixture passed.');
  if (dest) {
    mkdirSync(dest, {recursive:true});
    for (const line of sums.trimEnd().split('\n')) {
      const [expected, name] = line.split('  ');
      copyFileSync(join(dist, name), join(dest, name), constants.COPYFILE_EXCL);
      assert.equal(digest(join(dest, name)), expected);
    }
    writeFileSync(join(dest, 'SHA256SUMS'), sums, {flag:'wx'});
    console.log(sums.trimEnd());
  }
} finally {
  rmSync(work, {recursive:true, force:true, maxRetries:3});
}

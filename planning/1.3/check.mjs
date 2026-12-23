// Standalone external consumer. Run only on a trusted local TAF tarball.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { checkLegacyView } from './probe.mjs';

const [, , version, archive, mode] = process.argv;
const optional = mode === '--optional-checkpoint';
assert.ok(mode === undefined || (optional && version === '1.2.0-rc.1'),
  'Use --optional-checkpoint only for the disposable patched RC1 comparison');
assert.ok(archive && /^1\.[123]\.\d+(-[\w.-]+)?$/.test(version),
  'Usage: node planning/1.3/check.mjs <expected-1.x-version> <local.tgz>');
const dir = mkdtempSync(join(tmpdir(), 'taf W1 é-'));
const local = name => join(dir, name);
const pkg = name => join(dir, 'node_modules', '@lowtolerance', 'taf', name);
const run = (...args) => execFileSync(process.execPath, args,
  { cwd:dir, encoding:'utf8', timeout:30000 });

try {
  copyFileSync(archive, local('taf.tgz'));
  const digest = createHash('sha256').update(readFileSync(local('taf.tgz'))).digest('hex');
  console.log(`Node ${process.version} ${process.platform}/${process.arch} · ${version} · SHA256 ${digest}`);
  writeFileSync(local('package.json'), '{"private":true,"type":"module"}');
  // Use a fixed relative name, even for paths containing shell metacharacters.
  const args = ['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts',
    '--no-save', '--cache', './cache', './taf.tgz'];
  const windows = process.platform === 'win32';
  execFileSync(windows ? 'cmd.exe' : 'npm',
    windows ? ['/d', '/c', 'npm', ...args] : args, { cwd:dir, timeout:60000, stdio:'inherit' });

  const manifest = JSON.parse(readFileSync(pkg('package.json'), 'utf8'));
  assert.equal(manifest.name, '@lowtolerance/taf');
  assert.equal(manifest.version, version);
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.license, 'MIT');
  assert.equal(manifest.engines.node, '>=22.5');
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  assert.equal(run(pkg(manifest.bin.taf), '--version').trim(), version);
  const help = run(pkg(manifest.bin.taf), '--help');
  for (const command of ['create', 'start', 'dev', 'sqlite']) assert.ok(help.includes(command), command);

  const cases = ['surface', 'consumer'];
  if (!version.startsWith('1.1.')) cases.push('live-surface', 'live');
  const files = cases.map(name => {
    const file = local(name + '.ts');
    copyFileSync(new URL('./fixtures/' + name + '.ts', import.meta.url), file);
    return file;
  });
  cpSync(new URL('./w2/', import.meta.url), local('w2'), {recursive:true});
  // Old comparison archives lack the new subpaths. Exercise the exact same
  // decoder and measurement source against their existing low-level APIs.
  for (const name of ['events.js','events.d.ts','measure.js','measure.d.ts'])
    copyFileSync(new URL('../../src/term/'+name,import.meta.url),local('w2/'+name));
  files.push(local('w2/consumer.ts'));
  // Borrow only the compiler and ambient Node declarations from the planning checkout.
  const program = ts.createProgram(files, {
    module:ts.ModuleKind.NodeNext, target:ts.ScriptTarget.ES2022, strict:true,
    verbatimModuleSyntax:true, noEmitOnError:true, lib:['lib.es2022.d.ts'],
    types:['node'], typeRoots:[fileURLToPath(new URL('../../node_modules/@types/', import.meta.url))],
  });
  const result = program.emit();
  if (result.emitSkipped || result.diagnostics.length) {
    throw new Error(ts.formatDiagnostics(result.diagnostics, ts.createCompilerHost(program.getCompilerOptions())));
  }
  const probe = local('legacy-view.ts');
  copyFileSync(new URL('./fixtures/legacy-view.ts', import.meta.url), probe);
  let reader;
  if (version === '1.2.0-rc.1') {
    reader = local('rc-reader.ts');
    copyFileSync(new URL('./fixtures/rc-reader.ts', import.meta.url), reader);
  }
  checkLegacyView(files, program.getCompilerOptions(), {
    legacy:probe, reader, optional, declaration:pkg('src/runtime/index.d.ts'),
  });
  run('w2/consumer.js');
  run('--test', 'w2/events.check.mjs', 'w2/measure.check.mjs');
  console.log('PASS W2 prototypes and strict consumer');
  if (!version.startsWith('1.1.')) {
    copyFileSync(new URL('./fixtures/checkpoint.mjs', import.meta.url), local('checkpoint.mjs'));
    run('checkpoint.mjs');
    console.log('PASS migration requires explicit true');
  }
  for (const name of cases) {
    run(name + '.js');
    console.log('PASS', name);
  }
} finally {
  rmSync(dir, {recursive:true, force:true, maxRetries:3});
}

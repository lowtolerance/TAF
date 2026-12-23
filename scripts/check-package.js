// Check package exports from outside the checkout, with no runtime dependencies.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'taf-consumer-'));
const npm = (cwd, ...args) => execFileSync(process.execPath, [
  process.env.npm_execpath, ...args, '--offline', '--ignore-scripts', '--no-audit',
  '--no-fund', '--cache', join(dir, 'cache'),
], { cwd, encoding:'utf8' });

try {
  const [pkg] = JSON.parse(npm(root, 'pack', '--json', '--pack-destination', dir));
  const files = new Set(pkg.files.map(entry => entry.path));
  for (const name of ['LICENSE','CHANGELOG.md','docs/release.md','docs/live.md','src/runtime/live.js','src/runtime/process.js','src/runtime/process.d.ts','docs/foundations.md','docs/panels.md','src/jsx-runtime.d.ts','src/jsx-dev-runtime.d.ts','src/index.d.ts',
      'src/ui/view.d.ts','src/ui/timeline.d.ts','src/ui/timeline.js','src/ui/motion.js','src/ui/motion-layout.js',
      'src/session/presentation.js','examples/animation/app.js','examples/checklist/app.js','docs/views.md','docs/widgets.md',
      'src/ui/theme.d.ts','examples/logbook/app.js','docs/data-entry.md',
      'docs/development.md','examples/horizon/app.js','src/dev/cli.js','src/dev/worker.js',
      'docs/sqlite.md','examples/sqlite/app.js','src/sqlite/app.js','src/sqlite/app.d.ts','src/sqlite/runner.js','src/sqlite/database.js',
      'src/dev/web/index.html','src/dev/web/client.js','src/dev/web/style.css','src/dev/web/mark.svg'])
    assert.ok(files.has(name), name);
  for (const path of files)
    assert.match(path, /^(src\/|examples\/|docs\/(views|widgets|data-entry|development|sqlite|release|live|foundations|panels)\.md$|LICENSE$|CHANGELOG\.md$|README\.md$|package\.json$)/);

  writeFileSync(join(dir,'package.json'), '{"private":true,"type":"module"}');
  npm(dir, 'install', '--no-save', join(dir,pkg.filename));
  const installed = join(dir,'node_modules','@lowtolerance','taf');
  const manifest = JSON.parse(readFileSync(join(installed,'package.json'),'utf8'));
  const lock = JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8'));
  assert.equal(manifest.version, lock.version);
  assert.equal(manifest.version, lock.packages[''].version);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.private, true);
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  assert.equal(manifest.bin.taf,'src/dev/cli.js');

  // Resolve TAF exclusively from the packed install. Borrow the compiler
  // and ambient Node and provider declarations from the checkout.
  const fixtures = ['consumer.ts','providers.ts','foundations.ts','combined.ts'].map(name => {
    const file = join(dir,name);
    copyFileSync(join(root,'scripts/fixtures',name), file);
    return file;
  });
  const program = ts.createProgram(fixtures, {
    target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.NodeNext, verbatimModuleSyntax:true,
    lib:['lib.es2022.d.ts'], types:['node'], typeRoots:[join(root,'node_modules/@types')],
    strict:true, noEmitOnError:true,
  });
  const emitted = program.emit();
  const host = ts.createCompilerHost(program.getCompilerOptions());
  assert.equal(ts.formatDiagnostics(emitted.diagnostics,host), '');
  assert.equal(emitted.emitSkipped, false);
  execFileSync(process.execPath,['consumer.js'],{cwd:dir,stdio:'inherit',timeout:10000});

  execFileSync(process.execPath,['foundations.js'],{cwd:dir,stdio:'inherit',timeout:10000});

  const cli = (...args) => execFileSync(process.execPath,[join(installed,manifest.bin.taf),...args], {
    cwd:dir, encoding:'utf8', timeout:30000,
    env:{...process.env, npm_config_cache:join(dir,'cache'), npm_config_offline:'true'},
  });
  assert.equal(cli('--version').trim(),manifest.version);
  assert.match(cli('--help'),/taf sqlite/);
  assert.match(cli('create','reader project','--template','reader'),/npm test/);
  const reader = join(dir,'reader project');
  assert.match(cli('check',join(reader,'taf.json')),/example[.]reader@0[.]1[.]0/);
  npm(reader,'ci');
  assert.match(npm(reader,'test'),/example[.]reader@0[.]1[.]0/);
  // Check the exact files delivered to a new developer, including the
  // exported result, command callbacks and headless transport fixture.
  const starterProgram = ts.createProgram(['app.js','check.mjs'].map(name=>join(reader,'src',name)), {
    ...program.getCompilerOptions(), allowJs:true, checkJs:true, noEmit:true,
  });
  assert.equal(ts.formatDiagnostics(ts.getPreEmitDiagnostics(starterProgram),host), '');
  cli('create','generated');
  // Move the project and reinstall from its lockfile and vendored archive.
  const starter = join(dir,'moved');
  renameSync(join(dir,'generated'),starter);
  npm(starter,'ci');
  const local = join(starter,'node_modules','@lowtolerance','taf');
  assert.equal(JSON.parse(readFileSync(join(local,'package.json'))).version,manifest.version);
  assert.equal(readFileSync(join(local,'src/dev/web/client.js'),'utf8'),
    readFileSync(join(installed,'src/dev/web/client.js'),'utf8'));
  writeFileSync(join(starter,'verify.mjs'), `
    import assert from 'node:assert/strict';
    import app from './src/app.js';
    import { TerminalSession } from '@lowtolerance/taf/session';
    import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
    import { runApp } from '@lowtolerance/taf/runtime';
    const transport = new MemoryTransport({cells:true});
    const session = new TerminalSession(transport);
    try {
      const done = runApp(session,app);
      for (const name of ['enter','tab','enter']) transport.send({name});
      assert.equal(await done,1);
      assert.ok(transport.take().some(frame => frame.ch.join('').includes('Count  1')));
    } finally { session.close(); }
  `);
  execFileSync(process.execPath,['verify.mjs'],{cwd:starter,stdio:'inherit',timeout:10000});

  // Compile here, execute in the standalone consumer. Exercise all three
  // import paths including the key-after-spread fallback from TypeScript.
  const fixture = readFileSync(join(root,'test/jsx/example.tsx'),'utf8');
  for (const mode of ['ReactJSX','ReactJSXDev']) {
    const { outputText } = ts.transpileModule(fixture, {
      fileName:'example.tsx',
      compilerOptions:{target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext,
        jsx:ts.JsxEmit[mode], jsxImportSource:'@lowtolerance/taf'},
    });
    writeFileSync(join(dir,mode+'.mjs'),outputText);
  }
  writeFileSync(join(dir,'check.mjs'), `
    import assert from 'node:assert/strict';
    import { draw } from '@lowtolerance/taf/ui/draw';
    import { Screen } from '@lowtolerance/taf/term/screen';
    import { runApp } from '@lowtolerance/taf/runtime';
    import { TerminalSession } from '@lowtolerance/taf/session';
    import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
    import { createView, run, Menu, Panel, createElement as h } from '@lowtolerance/taf';
    import sqlite from '@lowtolerance/taf/sqlite';
    import { logbook } from './node_modules/@lowtolerance/taf/examples/logbook/app.js';
    import { checklist } from './node_modules/@lowtolerance/taf/examples/checklist/app.js';
    import { gallery } from './node_modules/@lowtolerance/taf/examples/tinycode/gallery.js';
    for (const mode of ['ReactJSX','ReactJSXDev']) {
      const {tile, spread} = await import('./'+mode+'.mjs');
      const s = new Screen(6,3);
      draw(s,tile());
      assert.equal(s.ch.join(''),'┌────┐│Hi  │└────┘');
      assert.equal(spread({key:'a'}).key,'b');
    }
    assert.equal(typeof run,'function');
    const view = createView();
    const screen = new Screen(20,6);
    let choice;
    view.draw(screen,h(Panel,{center:true},h(Menu,{items:['A','B'],onActivate:e => { choice = e.value; }})));
    await view.dispatch({name:'down'});
    await view.dispatch({name:'enter'});
    assert.equal(choice,1);
    const t = new MemoryTransport({cells:true});
    const session = new TerminalSession(t);
    try {
      const result = runApp(session, gallery);
      for (const ch of ['enter','s','escape','escape','q'])
        t.send(ch.length === 1 ? {name:'char',ch} : {name:ch});
      assert.equal(await result, 0);
      assert.ok(t.take().some(frame => frame.ch.join('').includes('SOURCE')));
      const tasks = runApp(session, checklist);
      for (const name of ['down','enter','escape']) t.send({name});
      assert.equal((await tasks)[1].done,true);
      assert.ok(t.take().some(frame => frame.ch.join('').includes('2 / 4 complete')));
      const book = runApp(session, logbook);
      for (const name of ['right','enter','tab','tab','tab','enter']) t.send({name});
      t.send({name:'char',ch:'!'});
      t.send({name:'s',ctrl:true});
      t.send({name:'escape'});
      assert.ok((await book)[0].notes.endsWith('\\n!'));
      assert.ok(t.take().some(frame => frame.ch.join('').includes('SIGNAL LOGBOOK')));
      if ((await import('node:sqlite').catch(()=>null))?.DatabaseSync.prototype.setAuthorizer) {
        let output;
        const browser=runApp(session,sqlite,{download:(name,text)=>{ output=text; }});
        for (const name of ['f4','f5','x','escape','escape'])
          t.send(name==='x' ? {name:'char',ch:'x'} : {name});
        await browser;
        assert.match(output,/avg_price/);
        assert.ok(t.take().some(frame=>frame.ch.join('').includes('After the Rain')));
      }
    } finally { session.close(); }
  `);
  const run = (...args) => execFileSync(process.execPath, args, { cwd:dir, stdio:'inherit', timeout:20000 });
  run('check.mjs');
  run(join(installed,'examples','run.js'), '--check');
  run(join(installed,'examples','run.js'), '--jsx', '--check');
  console.log(`Verified ${files.size} files in ${pkg.filename} with an offline install.`);
} finally {
  rmSync(dir, { recursive:true, force:true });
}

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {test} from 'node:test';
import ts from 'typescript';
import {buildRuntimePackage} from '../../src/dev/runtime-package.js';

function temporary(t) {
  const cwd = mkdtempSync(join(tmpdir(),'taf package '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:3}));
  return cwd;
}

function consumer(cwd,source) {
  execFileSync(process.execPath,['--input-type=module','-e',"import assert from 'node:assert/strict';\n"+source],
    {cwd,timeout:30000});
}

function runtime(t,profile,features) {
  const cwd = temporary(t), directory = join(cwd,'node_modules','@lowtolerance','taf');
  mkdirSync(dirname(directory),{recursive:true});
  const report = buildRuntimePackage({directory,profile,features});
  const read = file => readFileSync(join(directory,file),'utf8');
  const has = file => existsSync(join(directory,file));
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name,'@lowtolerance/taf');
  assert.deepEqual(Object.keys(pkg.exports),report.exports);
  assert.deepEqual(readdirSync(directory).sort(),['LICENSE','package.json','src']);
  for (const field of ['dependencies','devDependencies','bin','scripts']) assert.ok(!(field in pkg));
  for (const key of ['./dev','./testing','./ui/*']) assert.ok(!(key in pkg.exports));
  for (const path of ['src/dev/cli.js','src/testing','node_modules']) assert.ok(!has(path));
  // Check the shipped code and type graph with an independent parser. The
  // package builder itself must also work with no compiler installed.
  const files = readdirSync(directory,{recursive:true}).filter(path=>statSync(join(directory,path)).isFile());
  assert.equal(report.files,files.length);
  assert.equal(report.bytes,files.reduce((sum,path)=>sum+statSync(join(directory,path)).size,0));
  for (const file of files) {
    if (!file.endsWith('.d.ts') && !file.endsWith('.js')) continue;
    for (const {fileName} of ts.preProcessFile(read(file),true,true).importedFiles) {
      if (fileName.startsWith('node:')) continue;
      if (fileName.startsWith('.')) {
        const path = join(dirname(file),fileName);
        assert.ok(has(file.endsWith('.d.ts') ? path.replace(/\.js$/,'.d.ts') : path),file+' needs '+path);
      } else if (fileName.startsWith(pkg.name+'/')) assert.ok(pkg.exports['.'+fileName.slice(pkg.name.length)]);
      else assert.equal(pkg.peerDependenciesMeta?.[fileName]?.optional,true,fileName);
    }
  }
  consumer(cwd,`for (const key of ${JSON.stringify(report.exports)}) await import('@lowtolerance/taf'+key.slice(1))`);
  return {cwd,pkg,has};
}

test('core runs ANSI input and output without widgets, game or bitmap encoders',t=>{
  const {cwd,has,pkg} = runtime(t,'core');
  for (const path of ['src/game','src/physics','src/web','src/dev','src/ui/view-base.js','src/term/bitmap.js'])
    assert.ok(!has(path),path);
  assert.equal(pkg.peerDependencies,undefined);
  consumer(cwd,`
    import {runApp,MemoryTransport,TerminalSession,makeCaps} from '@lowtolerance/taf/core';
    import {TerminalSession as LegacySession} from '@lowtolerance/taf/session';
    assert.equal(TerminalSession,LegacySession);
    const wire = new MemoryTransport({caps:makeCaps('ansi')});
    const session = new TerminalSession(wire);
    const done = runApp(session,async ui=>{
      ui.screen.put(0,0,'Ready');
      ui.flush();
      return (await ui.key()).name;
    });
    assert.match(Buffer.concat(wire.take()).toString(),/Ready/);
    wire.send(wire.caps.encode('\\r'));
    assert.equal(await done,'enter');
    session.close();
    await assert.rejects(import('@lowtolerance/taf/game'),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
  `);
});

test('UI ships an installable offline package with JSX and no simulation',t=>{
  const {cwd,pkg,has} = runtime(t,'ui');
  assert.equal(pkg.exports['.'],pkg.exports['./ui']);
  assert.ok(!has('src/game') && !has('src/ui/view.js') && !has('src/dev'));
  assert.ok(has('src/ui/view.d.ts'));
  const target = temporary(t);
  const cli = process.env.npm_execpath || join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  const useNode = existsSync(cli) && /npm-cli\.js$/.test(cli);
  function npm(dir,...args) {
    return execFileSync(useNode ? process.execPath : 'npm',[
      ...(useNode ? [cli] : []),...args,'--offline','--ignore-scripts','--no-audit','--no-fund','--no-update-notifier',
    ],{cwd:dir,timeout:60000,encoding:'utf8'});
  }
  const [tar] = JSON.parse(npm(join(cwd,'node_modules','@lowtolerance','taf'),'pack','--json','--pack-destination',target));
  writeFileSync(join(target,'package.json'),'{"private":true,"type":"module"}');
  npm(target,'install','./'+tar.filename);
  consumer(target,`
    import {Screen} from '@lowtolerance/taf/core';
    import {Text,createView} from '@lowtolerance/taf/ui';
    import {Text as RootText} from '@lowtolerance/taf';
    import {jsx} from '@lowtolerance/taf/jsx-runtime';
    assert.equal(Text,RootText);
    const view = createView(), screen = new Screen(40,14);
    view.draw(screen,jsx(Text,{children:'Ready'}));
    assert.match(screen.ch.join(''),/Ready/);
    view.dispose();
  `);
});

test('web and full include their page dependencies, only full includes the legacy root and workers',t=>{
  const web = runtime(t,'web');
  assert.ok(web.has('src/dev/web/painter.js') && !web.has('src/game') && !web.has('src/sqlite'));
  const full = runtime(t,'full');
  assert.equal(full.pkg.exports['.'],'./src/index.js');
  assert.ok(full.has('src/sqlite/runner.js') && full.has('src/sqlite/database.js'));
  assert.ok(full.has('src/transport/syncterm-audio.js'));
  assert.ok(!full.has('src/ai/copilot.js') && !full.has('src/dev/exports.json'));
  assert.equal(full.pkg.exports['./ai/copilot'],undefined);
  assert.equal(Object.keys(full.pkg.peerDependencies).length,2);
});

test('feature requests select their exports and only the requested optional solver',t=>{
  const {pkg,has} = runtime(t,'ui',['game','graphics','voxel','audio','physics/2d','game']);
  assert.deepEqual(pkg.tafRuntime.features,['audio','game','graphics','physics/2d','voxel']);
  for (const key of ['game','ui/view','graphics','voxel/world','audio','physics/2d']) assert.ok(pkg.exports['./'+key]);
  assert.ok(!has('src/physics/3d.js') && !has('src/physics/index.js') && !has('src/3d'));
  assert.deepEqual(Object.keys(pkg.peerDependencies),['@dimforge/rapier2d-compat']);
  assert.deepEqual(Object.keys(pkg.peerDependenciesMeta),['@dimforge/rapier2d-compat']);
});

test('runtime creation refuses existing destinations, unknown profiles, tools and path inputs',t=>{
  const cwd = temporary(t), directory = join(cwd,'runtime');
  for (const options of [{profile:'other'},{features:'game'},...['dev','testing','ai/copilot','../dev','ui/*','__proto__',''].map(f=>({features:[f]}))])
    assert.throws(()=>buildRuntimePackage({directory,...options}),{code:'TAF_RUNTIME'});
  assert.ok(!existsSync(directory));
  mkdirSync(directory);
  writeFileSync(join(directory,'keep'),'original');
  assert.throws(()=>buildRuntimePackage({directory}),{code:'EEXIST'});
  assert.deepEqual(readdirSync(directory),['keep']);
});

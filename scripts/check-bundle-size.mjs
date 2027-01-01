// Measure the artifacts a caller or operator receives. A small file must also
// remain independent of optional engines, even when they are installed locally.
import assert from 'node:assert/strict';
import {dirname,join} from 'node:path';
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {createRequire,isBuiltin} from 'node:module';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {build,stop} from 'esbuild';
import {buildPage,buildProject,packageProject} from '../src/dev/index.js';
import {root,writeStarter} from '../src/dev/project.js';
import {buildRuntimePackage} from '../src/dev/runtime-package.js';
import {readArchive} from '../src/packages/archive.js';
import {buildTerminal} from '../src/dev/terminal-build.js';

// Decimal bytes. Keep these ceilings fixed until the corresponding artifact
// has been reviewed. Hosted is already gzipped, packages are installed sizes.
const budgets = {
  screen: {bytes:17_000, gzip:8_000},
  interactive: {bytes:62_500, gzip:25_500},
  uiStarter: {bytes:160_000, gzip:62_500},
  counter: {bytes:161_000, gzip:62_500},
  legacyCounter: {bytes:167_000, gzip:65_500},
  hosted: {bytes:1_100},
  web: {bytes:214_000, gzip:84_000},
  legacyWeb: {bytes:220_000, gzip:86_500},
  corePackage: {bytes:242_000},
  uiPackage: {bytes:450_000},
  webPackage: {bytes:535_000},
};

export function checkBudget(name, measured) {
  assert.ok(Object.hasOwn(budgets,name),'Unknown bundle budget: '+name);
  const caps = budgets[name];
  for (const [field,cap] of Object.entries(caps)) {
    const value = measured[field];
    assert.ok(Number.isSafeInteger(value) && value>0 && value<=cap,
      name+' '+field+' measured '+value+', expected 1–'+cap+' bytes');
  }
  return {name,...measured,limits:{...caps}};
}

// Check both installed files and actual bytes retained by the bundler. The
// IDX1 codec lives outside src/. Type-only bitmap contracts are permitted.
function optional(file,legacy) {
  if (/\/packages\/taf-(?:indexed|rbi)\//.test(file)) return true;
  const module = file.split('/src/').at(-1);
  if (/^(?:2d|3d|ai|graphics|levels|physics|platformer|voxel|sqlite|testing|packages|security|registry)\//.test(module)) return true;
  if (/^(?:term\/(?:bitmap|indexed|rbi|rbi-font|rbi-font-data|rbi-font-wide)|transport\/syncterm-audio)\.js$/.test(module)) return true;
  if (!legacy && /^(?:ui\/(?:bitmap|view)|term\/(?:palette-fit|raster-cells))\.js$/.test(module)) return true;
  // The legacy root preserves the fixed-step view loop.
  if (module.startsWith('game/'))
    return !legacy || !/^game\/(?:view-loop|fixed-step|tick-audio)\.js$/.test(module);
  return false;
}

export function checkDependencies(name, metafile) {
  const web = name==='web' || name==='legacyWeb';
  const legacy = name==='legacyCounter' || name==='legacyWeb';
  const inputs = new Set();
  for (const output of Object.values(metafile.outputs)) {
    for (const {path,external} of output.imports) {
      assert.ok(!external || (!web && isBuiltin(path)), name+' requires '+path);
    }
    // Only emitted bytes count. An unused export that esbuild removed has
    // no cost in a standalone app. Installed files have their own budgets.
    for (const [file,{bytesInOutput}] of Object.entries(output.inputs)) {
      if (!bytesInOutput) continue;
      const path = '/'+file.replaceAll('\\','/');
      const module = path.split('/src/').at(-1);
      const dep = path.split('/node_modules/').at(-1);
      const reject = () => assert.fail(name+' includes '+file+' ('+bytesInOutput+' bytes)');
      if (dep!==path && !dep.startsWith('@lowtolerance/taf/')) reject();
      if (optional(path,legacy)) reject();
      if (module===path) continue;
      inputs.add(module);
      if (name==='screen' && !module.startsWith('term/')) reject();
      if (name==='interactive' && /^ui\/(?:layout|view-base|widgets)\.js$/.test(module)) reject();
      if (/^(?:web|dev)\//.test(module) && !(web && /^(?:web|dev\/web)\//.test(module))) reject();
    }
  }
  assert.ok(inputs.has('term/screen.js'),name+' missing TAF screen');
  if (name!=='screen') assert.ok(inputs.has('session/index.js'),name+' missing TAF session');
  if (name!=='screen' && name!=='interactive') assert.ok(inputs.has('ui/view-base.js'),name+' missing view');
  if (web) assert.ok(inputs.has('web/index.js'),name+' missing web host');
}

const screen = `
  import {Screen} from '@lowtolerance/taf/term/screen'
  import {makeCaps} from '@lowtolerance/taf/term/caps'
  const s = new Screen(80,25), caps = makeCaps('ansi')
  s.put(0,0,'Hello, Nightline!',{fg:11})
  process.stdout.write(caps.encode(s.render(caps)+'\\x1b[?25h'))
`;
const host = `
  import {TerminalSession,runApp,stdioTransport} from '@lowtolerance/taf/core'
  const terminal = stdioTransport()
  try { await runApp(new TerminalSession(terminal),app) } finally { terminal.close() }
`;
const counter = "import app from './dist/app.js'\n"+host;

function artifact(name, bytes, metafile) {
  checkDependencies(name,metafile);
  return checkBudget(name,{bytes:bytes.length,gzip:gzipSync(bytes,{level:9}).length});
}

async function standalone(directory,name,contents) {
  const result = await build({stdin:{contents,resolveDir:directory},absWorkingDir:directory,
    bundle:true,format:'esm',platform:'node',target:'node24',charset:'utf8',minify:true,
    metafile:true,write:false});
  assert.equal(result.outputFiles.length,1);
  return artifact(name,result.outputFiles[0].contents,result.metafile);
}

// The legacy template uses the full checkout. Compile the same counter via
// /ui against the actual slim packages. All dependencies are local.
function consumer(temp,profile,report) {
  const directory = join(temp,profile);
  const modules = join(directory,'node_modules');
  const runtime = join(modules,'@lowtolerance/taf');
  mkdirSync(dirname(runtime),{recursive:true});
  if (profile==='legacy') symlinkSync(root,runtime,'junction');
  else {
    const {bytes,files,exports} = buildRuntimePackage({directory:runtime,profile});
    for (const path of readdirSync(runtime,{recursive:true}))
      assert.ok(!optional('/'+path.replaceAll('\\','/'),false),profile+' installs '+path);
    report.push(checkBudget(profile+'Package',{bytes,files,exports:exports.length}));
  }
  if (profile==='core') {
    writeStarter(directory,'hello','minimal','fixture.tgz');
    return directory;
  }
  writeStarter(directory,'counter','jsx','fixture.tgz');
  if (profile!=='legacy') {
    for (const file of ['app.jsx','Counter.jsx']) {
      const path = join(directory,'src',file);
      const source = readFileSync(path,'utf8').replaceAll("'@lowtolerance/taf'","'@lowtolerance/taf/ui'");
      writeFileSync(path,source);
    }
  }
  const require = createRequire(import.meta.url);
  for (const tool of ['esbuild','typescript'])
    symlinkSync(dirname(require.resolve(tool+'/package.json')),join(modules,tool),'junction');
  return directory;
}

function hosted(directory) {
  const {file} = packageProject({directory,target:'1.4.0'});
  const archive = readFileSync(join(directory,file));
  const files = readArchive(archive);
  assert.deepEqual([...files.keys()].sort(),['dist/Counter.js','dist/app.js','package.json','taf.json']);
  assert.match(files.get('dist/app.js').toString(),/from ["']@lowtolerance\/taf["']/);
  return checkBudget('hosted',{bytes:archive.length});
}

async function terminal(directory,name) {
  let graph;
  const {file,bytes} = await buildTerminal({directory},meta=>{ graph=meta; });
  const output = readFileSync(join(directory,file));
  assert.equal(output.length,bytes);
  return artifact(name,output,graph);
}

async function page(directory,name) {
  let graph;
  const {web} = await buildPage({directory},meta=>{ graph=meta; });
  assert.equal(web.audio,false);
  const html = readFileSync(join(directory,web.file));
  assert.equal(html.length,web.bytes);
  return artifact(name,html,graph);
}

export async function measureBundles() {
  const temp = mkdtempSync(join(tmpdir(),'taf sizes-'));
  try {
    const packages = [];
    const core = consumer(temp,'core',packages);
    const ui = consumer(temp,'ui',packages);
    // The UI starter can use its parent project's UI runtime unchanged.
    const uiStarter = join(ui,'terminal');
    mkdirSync(uiStarter);
    writeStarter(uiStarter,'terminal','ui','fixture.tgz');
    const web = consumer(temp,'web',packages);
    const legacy = consumer(temp,'legacy',packages);
    buildProject({directory:ui});
    return [
      hosted(legacy),
      await page(web,'web'),
      await page(legacy,'legacyWeb'),
      await standalone(core,'screen',screen),
      await terminal(core,'interactive'),
      await terminal(uiStarter,'uiStarter'),
      await standalone(ui,'counter',counter),
      await standalone(legacy,'legacyCounter',counter),
      ...packages,
    ];
  } finally {
    await stop();
    rmSync(temp,{recursive:true,force:true,maxRetries:5});
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const report = await measureBundles();
  if (process.argv.includes('--json')) console.log(JSON.stringify(report));
  else console.table(report.map(({name,bytes,gzip,limits})=>({
    name,bytes,limit:limits.bytes,gzip:gzip??'-',gzipLimit:limits.gzip??'-',
  })));
}

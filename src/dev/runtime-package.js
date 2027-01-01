import {createHash} from 'node:crypto';
import {existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, posix, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ProjectError} from './compiler.js';

const root = fileURLToPath(new URL('../../',import.meta.url));
const read = path => readFileSync(join(root,path),'utf8').replace(/\r\n/g,'\n');
const declaration = file => file.replace(/\.js$/,'.d.ts');
const invalid = message => { throw new ProjectError('TAF_RUNTIME',message); };

// These lists describe the public entry points used by each shipped example,
// including its local launcher. Nothing is imported from an application here.
const appsByName = new Map([
  ['craft',['voxel/full','term/client','term/bitmap','transport/telnet']],
  ['physics-lab',['physics','3d','voxel','term/client','term/bitmap']],
  ['game-studio',['2d','game/blocks','game/studio']],
  ['ashwing',['2d','game/blocks','game/combat','game/abilities','game/status','game/inventory',
    'game/economy','game/progression','game/quests','game/dialogue','game/factions','game/crafting']],
  ['ai-agent',['host','settings','ai/agent','ai/approval']],
  ['ai-board',['host','ai/board-ui','ai/vision-local']],
  ['ai-orchestration',['host','ai/orchestration','ai/agent','ai/local']],
  ['ai-search',['host','ai/search','ai/embeddings','ai/search-ui']],
  // Lookout also displays a snapshot supplied by the Last Light example.
  ['ai-vision',['host','ai/vision','ai/vision-ui','ai/vision-local','ai/vision-extract','ai/world']],
  ['ai-voice',['host','ai','ai/local','ai/voice','ai/voice-ui','ai/voice-windows','ai/voice-linux']],
  ['ai-world',['host','ai/world']],
]);
const aiApps = [...appsByName.keys()].filter(name=>name.startsWith('ai-'));

// Materialize wildcard exports as exact names. Never turn a user-provided
// feature into a path or copy everything under an exported directory.
function catalog(manifest) {
  const entries = new Map();
  for (const [key,target] of Object.entries(manifest.exports)) {
    if (key === './dev' || key === './testing' || key === './ai/copilot') continue;
    const file = target.slice(2);
    if (!key.endsWith('/*')) entries.set(key,file);
    else for (const name of readdirSync(join(root,posix.dirname(file)))) {
      if (name.endsWith('.js')) {
        const stem = name.slice(0,-3);
        entries.set(key.replace('*',stem),file.replace('*',stem));
      }
    }
  }
  return entries;
}

function runtimeFiles(manifest,profile,features,apps) {
  const entries = catalog(manifest);
  const names = new Set(['./core','./runtime','./session','./transport/memory','./transport/stdio','./term/caps','./term/screen']);
  for (const feature of features) {
    if (feature === 'voxel') names.add('./voxel/world');
    else if (feature === 'voxel/full') names.add('./voxel/world').add('./voxel');
    else if (feature === 'ui/interactive') names.add('./ui').add('./ui/view').add('./ui/interactive');
    else names.add('./'+feature);
    if (feature === 'physics') names.add('./physics/2d').add('./physics/3d');
    if (feature === 'game') names.add('./ui/view');
  }
  if (profile === 'full') {
    for (const key of entries.keys()) names.add(key);
  } else {
    if (profile === 'web' || names.has('./web')) names.add('./web').add('./web/midi');
    if (profile === 'ui' || names.has('./web') || names.has('./ui')) {
      names.add('./ui').add('./jsx-runtime').add('./jsx-dev-runtime').add('.');
      entries.set('.',entries.get(names.has('./ui/interactive') ? './ui/interactive' : './ui'));
    }
  }
  const files = new Map(), peers = new Set();
  function target(key) {
    const file = entries.get(key);
    if (!file) invalid('Unknown runtime feature: '+key.slice(2));
    return file;
  }

  // Scan only the framework's own literal ESM specifiers and module-relative
  // worker URLs, never application code. Declaration edges stay type-only.
  function visit(file) {
    if (files.has(file)) return;
    const encoder = /^packages\/taf-indexed\/(?:index|negotiation)\.mjs$|^packages\/taf-rbi\/(?:encoder|paint|player|transport|wire)\.mjs$/.test(file);
    if (!encoder && !/^src\/(?!testing\/|dev\/(?!web\/))[\w/-]+\.(?:js|d\.ts)$/.test(file))
      invalid('Unexpected runtime dependency: '+file);
    const source = read(file);
    files.set(file,source);
    const references = /\b(?:from|import\s*\(?|new\s+URL\s*\()\s*["']([^"'\s]+)["']/g;
    for (const [,specifier] of source.matchAll(references)) {
      if (specifier.startsWith('node:')) continue;
      if (Object.hasOwn(manifest.peerDependencies ?? {},specifier)) {
        peers.add(specifier);
        continue;
      }
      let next;
      if (specifier.startsWith('.')) next = posix.join(posix.dirname(file),specifier);
      else if (specifier.startsWith(manifest.name+'/')) {
        const key = '.'+specifier.slice(manifest.name.length);
        names.add(key);
        next = target(key);
      } else invalid('Unexpected import in '+file+': '+specifier);
      visit(file.endsWith('.d.ts') ? declaration(next) : next);
    }
  }
  for (const name of names) {
    const file = target(name);
    visit(file);
    if (existsSync(join(root,declaration(file)))) visit(declaration(file));
  }

  const {name,version,private:isPrivate,license,type,engines} = manifest;
  const subset = {name,version,private:isPrivate,license,type,engines,
    exports:Object.fromEntries([...names].sort().map(key=>[key,'./'+target(key)])),
    tafRuntime:{profile,features,...(apps.length ? {apps} : {})}};
  for (const field of ['peerDependencies','peerDependenciesMeta']) {
    const selected = Object.entries(manifest[field] ?? {}).filter(([name])=>peers.has(name));
    if (selected.length) subset[field] = Object.fromEntries(selected);
  }
  files.set('LICENSE',read('LICENSE'));
  files.set('package.json',JSON.stringify(subset,null,2)+'\n');
  return {files,exports:Object.keys(subset.exports)};
}

// Build and preflight use the same trusted SDK graph. Never follow a path
// from the installed package's own manifest to decide what to read.
function plan({directory,apps=[],profile=apps?.length?'ui':'core',features=[]}={}) {
  if (typeof directory !== 'string' || !directory.trim()) invalid('Provide a new runtime directory.');
  if (!['core','ui','web','full'].includes(profile)) invalid('Choose core, ui, web or full.');
  if (!Array.isArray(features) || [...features].some(f=>typeof f !== 'string' || !f))
    invalid('Expected an array of runtime features.');
  if (!Array.isArray(apps) || [...apps].some(app=>app!=='ai-shared' && !appsByName.has(app)))
    invalid('Choose a runtime app from '+[...appsByName.keys(),'ai-shared'].join(', ')+'.');
  // Build one canonical plan for an alias, an explicit list or a combination.
  apps = [...new Set(apps.flatMap(app=>app==='ai-shared' ? aiApps : [app]))].sort();
  const requested = new Set(features);
  if (apps.length) requested.add(apps.every(name=>aiApps.includes(name)) ? 'ui' : 'ui/interactive');
  for (const app of apps) for (const feature of appsByName.get(app)) requested.add(feature);
  features = [...requested].sort();
  directory = resolve(directory);
  const {files,exports} = runtimeFiles(JSON.parse(read('package.json')),profile,features,apps);
  let bytes = 0;
  const digest = createHash('sha256');
  for (const path of [...files.keys()].sort()) {
    const content = files.get(path);
    bytes += Buffer.byteLength(content);
    digest.update(path).update('\0').update(createHash('sha256').update(content).digest());
  }
  return {files,report:{directory,profile,features,apps,files:files.size,bytes,exports,sha256:digest.digest('hex')}};
}

/** Create a local Node package. No installs, lifecycle scripts or registry access. */
export function buildRuntimePackage(options) {
  const {files,report} = plan(options);
  const {directory} = report;
  // Exclusive reservation: never overlay a previous runtime or clean a
  // directory created by another process. Write the manifest last.
  mkdirSync(directory);
  try {
    for (const [path,content] of files) {
      const file = join(directory,path);
      mkdirSync(dirname(file),{recursive:true});
      writeFileSync(file,content,{flag:'wx'});
    }
    return report;
  } catch (error) {
    rmSync(directory,{recursive:true,force:true});
    throw error;
  }
}

// Read-only check for an immutable staging directory. A mixed or incomplete
// install fails before loading a single module. Peer packages live outside it.
export function verifyRuntimePackage(options) {
  const {files,report} = plan(options);
  const directories = new Set(['.']);
  for (const file of files.keys())
    for (let path=posix.dirname(file);path!=='.';path=posix.dirname(path)) directories.add(path);
  const pending = new Set(files.keys());
  for (const path of directories) {
    const dir=join(report.directory,path);
    if (!lstatSync(dir,{throwIfNoEntry:false})?.isDirectory()) invalid('Expected runtime directory: '+path);
    for (const entry of readdirSync(dir,{withFileTypes:true})) {
      const file=posix.join(path,entry.name);
      if (entry.isDirectory() && directories.has(file)) continue;
      if (!entry.isFile() || !pending.delete(file)) invalid('Unexpected runtime entry: '+file);
      const expected=Buffer.from(files.get(file)), location=join(dir,entry.name);
      if (lstatSync(location).size!==expected.length || !readFileSync(location).equals(expected))
        invalid('Runtime file differs: '+file);
    }
  }
  if (pending.size) invalid('Missing runtime file: '+pending.values().next().value);
  return report;
}

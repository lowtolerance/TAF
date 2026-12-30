import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, posix, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ProjectError} from './compiler.js';

const root = fileURLToPath(new URL('../../',import.meta.url));
const read = path => readFileSync(join(root,path),'utf8').replace(/\r\n/g,'\n');
const declaration = file => file.replace(/\.js$/,'.d.ts');
const invalid = message => { throw new ProjectError('TAF_RUNTIME',message); };

// Materialize wildcard exports as exact names. Never turn a user-provided
// feature into a path or copy everything under an exported directory.
function catalog(manifest) {
  const entries = new Map();
  for (const [key,target] of Object.entries(manifest.exports)) {
    // Copilot needs the SDK's diagnostic and component catalogs. Keep the
    // development assistant out of all deployed app runtimes, including full.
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

function runtimeFiles(manifest,profile,features) {
  const entries = catalog(manifest);
  const names = new Set(['./core','./runtime','./session','./transport/memory','./transport/stdio','./term/caps','./term/screen']);
  for (const feature of features) {
    if (feature === 'voxel') names.add('./voxel/world');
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
      entries.set('.',entries.get('./ui'));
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
    if (!/^src\/(?!testing\/|dev\/(?!web\/))[\w/-]+\.(?:js|d\.ts)$/.test(file))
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
    tafRuntime:{profile,features}};
  for (const field of ['peerDependencies','peerDependenciesMeta']) {
    const selected = Object.entries(manifest[field] ?? {}).filter(([name])=>peers.has(name));
    if (selected.length) subset[field] = Object.fromEntries(selected);
  }
  files.set('LICENSE',read('LICENSE'));
  files.set('package.json',JSON.stringify(subset,null,2)+'\n');
  return {files,exports:Object.keys(subset.exports)};
}

/** Create a local Node package. No installs, lifecycle scripts or registry access. */
export function buildRuntimePackage({directory,profile='core',features=[]}={}) {
  if (typeof directory !== 'string' || !directory.trim()) invalid('Provide a new runtime directory.');
  if (!['core','ui','web','full'].includes(profile)) invalid('Choose core, ui, web or full.');
  if (!Array.isArray(features) || [...features].some(f=>typeof f !== 'string' || !f))
    invalid('Expected an array of runtime features.');
  features = [...new Set(features)].sort();
  directory = resolve(directory);
  const {files,exports} = runtimeFiles(JSON.parse(read('package.json')),profile,features);
  let bytes = 0;
  // Exclusive reservation: never overlay a previous runtime or clean a
  // directory created by another process. Write the manifest last.
  mkdirSync(directory);
  try {
    for (const [path,content] of files) {
      const file = join(directory,path);
      mkdirSync(dirname(file),{recursive:true});
      writeFileSync(file,content,{flag:'wx'});
      bytes += Buffer.byteLength(content);
    }
    return {directory,profile,features,files:files.size,bytes,exports};
  } catch (error) {
    rmSync(directory,{recursive:true,force:true});
    throw error;
  }
}

// Only the developer SDK supplies metadata. The selected package can identify
// a candidate profile, never an import, a declaration path or an API symbol.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {parseUniqueJSON} from '../services/json.js';
import {verifyRuntimePackage} from './runtime-package.js';
import modules from './exports.json' with {type:'json'};
import widgets from './components.json' with {type:'json'};
import manifest from '../../package.json' with {type:'json'};

const root=fileURLToPath(new URL('../../',import.meta.url));
const unknown=Object.freeze({status:'unknown'});
const bindings=new WeakMap();
const hash=()=>createHash('sha256');
const catalogSha256=hash().update(JSON.stringify([modules,widgets])).digest('hex');

function index(entries) {
  const locations=new Map();
  for (const [path,mod] of Object.entries(entries)) {
    for (const name of Object.keys(mod.exports)) {
      if (!locations.has(name)) locations.set(name,[]);
      locations.get(name).push(path);
    }
  }
  return {modules:entries,locations};
}
const local=index(modules);

export function catalogFor(sdk) {
  return sdk===undefined ? local : currentSDK(sdk) ? bindings.get(sdk).catalog : undefined;
}

// Never follow links inside an untrusted installation, including scope
// directories. Only the trusted SDK decides which files to compare.
function directory(base,...parts) {
  for (const part of ['',...parts]) {
    base=join(base,part);
    if (!lstatSync(base).isDirectory()) throw Error('Unknown directory');
  }
  return base;
}
function read(base,path,limit) {
  const parts=path.split('/'),name=parts.pop();
  const file=join(directory(base,...parts),name);
  const stat=lstatSync(file);
  if (!stat.isFile() || stat.size>limit) throw Error('Unknown file');
  return readFileSync(file);
}

// An installed full SDK may have the same version string as another branch.
// Match its exports, actual entry points, declarations and packaged catalogs.
function fullSDK(base,pkg) {
  if (pkg.type!==manifest.type || !isDeepStrictEqual(pkg.exports,manifest.exports)) throw Error();
  const paths=new Set(['src/dev/exports.json','src/dev/components.json']);
  for (const {declaration,exports} of Object.values(modules)) {
    paths.add(declaration).add(declaration.replace(/\.d\.ts$/,'.js'));
    for (const {spans} of Object.values(exports))
      for (const [,,,path] of spans) if (path) paths.add(path);
  }
  const digest=hash().update(JSON.stringify(manifest.exports));
  for (const path of [...paths].sort()) {
    const expected=readFileSync(join(root,path));
    if (!read(base,path,expected.length).equals(expected)) throw Error();
    digest.update(path).update('\0').update(hash().update(expected).digest());
  }
  return {profile:'sdk',sha256:digest.digest('hex'),catalog:local};
}

function runtime(base,pkg) {
  const {profile,features,apps=[]}=pkg.tafRuntime;
  if (!Array.isArray(features) || features.length>256 || !Array.isArray(apps) || apps.length>32)
    throw Error();
  // Byte-for-byte preflight includes the manifest. Select modules by
  // declaration target because a UI package remaps the bare root import.
  const report=verifyRuntimePackage({directory:base,profile,features,apps});
  const declarations=new Map(Object.values(modules).map(m=>[m.declaration,m]));
  const entries={};
  for (const key of report.exports) {
    const declaration=pkg.exports[key].slice(2).replace(/\.js$/,'.d.ts');
    const mod=declarations.get(declaration);
    if (mod) entries[manifest.name+key.slice(1)]=mod;
  }
  return {profile,sha256:report.sha256,catalog:index(entries)};
}

function bind(path,project) {
  try {
    if (typeof path!=='string' || !path.trim()) return unknown;
    const target=resolve(path);
    const base=project ? directory(target,'node_modules','@lowtolerance','taf') : target;
    const pkg=parseUniqueJSON(read(base,'package.json',65536).toString('utf8'),'Duplicate field');
    if (pkg.name!==manifest.name || pkg.version!==manifest.version) return unknown;
    const {profile,sha256,catalog}=pkg.tafRuntime ? runtime(base,pkg) : fullSDK(base,pkg);
    const sdk=Object.freeze({status:'verified',profile,runtimeSha256:sha256,catalogSha256});
    bindings.set(sdk,{catalog,refresh:()=>bind(target,project)});
    return sdk;
  } catch { return unknown; }
}

export const resolveCopilotSDK=directory=>bind(directory,false);
export const resolveProjectSDK=directory=>bind(directory,true);

// Recheck the original package before a fix preview or a model exchange.
// An object copied from a JSON report is never a trusted handle.
export function currentSDK(sdk) {
  if (sdk===undefined) return true;
  const next=bindings.get(sdk)?.refresh();
  return next?.status==='verified' && next.runtimeSha256===sdk.runtimeSha256 &&
    next.catalogSha256===sdk.catalogSha256;
}

import {randomUUID} from 'node:crypto';
import {closeSync,linkSync,lstatSync,openSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {snapshotPath} from './paths.js';
import {isProxy} from 'node:util/types';
import {MAX_ARCHIVE_BYTES,readArchive} from '../packages/archive.js';
import {check,digest,PackageError,regular} from '../packages/files.js';
import {parseUniqueJSON} from '../services/json.js';
import {parseManifest} from '../services/manifest.js';
import {compareVersions} from '../services/versions.js';

const maxBytes = 2*1024*1024;
const invalid = 'Invalid registry snapshot. Check schema, identities and release metadata';
const malformed = 'Expected valid UTF-8 registry JSON with unique fields';

function fields(data,keys) {
  check(data && typeof data==='object' && !isProxy(data) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(data)) &&
    Reflect.ownKeys(data).length===keys.length && keys.every(key=>{
      const field = Object.getOwnPropertyDescriptor(data,key);
      return field?.enumerable && Object.hasOwn(field,'value');
    }),invalid);
}

function header(data) {
  const {id,publisher,visibility} = data;
  check([id,publisher].every(value=>typeof value==='string' && value.length<=128 &&
    /^[a-z][a-z0-9-]{0,47}(?:\.[a-z][a-z0-9-]{0,47})+$/.test(value)),
    'Expected dotted lowercase repository and publisher IDs');
  check(visibility==='public' || visibility==='private','Expected public or private visibility');
  return {schema:1,id,publisher,visibility};
}

function archiveName(name) {
  check(typeof name==='string' && name.length<=240 && /^[a-zA-Z0-9_@+-][a-zA-Z0-9._@+-]*\.tgz$/.test(name) &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(name),'Expected a portable sibling .tgz file name');
}

// A repository can only name siblings of the operator-supplied snapshot.
// The package store checks the file itself and its digest at review time.
export function sibling(file,name) {
  archiveName(name);
  return local(()=>join(dirname(snapshotPath(file)),name));
}

// Parse at the declared floor to preserve releases for other hosts. Discovery
// tests each normalized descriptor against the operator's actual target.
function descriptor(json) {
  try {
    const target = JSON.parse(json).taf.replace(/^\^/,'');
    const parsed = parseManifest(json,{target});
    if (Buffer.byteLength(JSON.stringify(parsed))<=8192) return parsed;
  } catch { /* Don't return parser details from untrusted manifests. */ }
  throw new PackageError('Invalid registry release manifest. Check taf.json and its size');
}

function inspect(path,file) {
  const bytes = regular(join(dirname(path),file),MAX_ARCHIVE_BYTES);
  let json;
  try {
    const data = readArchive(bytes).get('taf.json');
    if (data.byteLength>8192) throw Error();
    json = new TextDecoder('utf-8',{fatal:true}).decode(data);
  } catch { throw new PackageError('Expected a supported .tgz archive with UTF-8 taf.json up to 8 KiB'); }
  return {file,sha256:digest(bytes),size:bytes.length,manifest:descriptor(json)};
}

function metadata(release) {
  fields(release,['file','sha256','size','manifest']);
  const {file,sha256,size,manifest} = release;
  check(typeof sha256==='string' && /^[a-f0-9]{64}$/.test(sha256) &&
    Number.isSafeInteger(size) && size>0 && size<=MAX_ARCHIVE_BYTES,invalid);
  return {file,sha256,size,manifest:descriptor(JSON.stringify(manifest))};
}

function releasesOf(items,path) {
  check(!isProxy(items) && Array.isArray(items) && items.length && items.length<=256 &&
    Reflect.ownKeys(items).length===items.length+1,'Expected 1 to 256 registry releases');
  const releases = [], names = new Set(), versions = new Set(), hashes = new Set();
  for (let i=0;i<items.length;i++) {
    const field = Object.getOwnPropertyDescriptor(items,i);
    check(field?.enumerable && Object.hasOwn(field,'value'),invalid);
    const item = field.value;
    const name = path ? item : item?.file;
    archiveName(name);
    check(!names.has(name.toLowerCase()),'Duplicate or case-conflicting registry file name');
    names.add(name.toLowerCase());
    const release = path ? inspect(path,name) : metadata(item);
    const key = release.manifest.id+'@'+release.manifest.version;
    check(!versions.has(key) && !hashes.has(release.sha256),'Duplicate registry release or digest');
    versions.add(key);
    hashes.add(release.sha256);
    releases.push(Object.freeze(release));
  }
  return Object.freeze(releases.sort(({manifest:a},{manifest:b})=>
    a.id===b.id ? compareVersions(b.version,a.version) : a.id<b.id ? -1 : 1));
}

function local(work) {
  try { return work(); }
  catch (error) {
    if (error instanceof PackageError) throw error;
    throw new PackageError('Unable to access local registry files. Check paths and permissions');
  }
}

export function readSnapshot(file) {
  return local(()=>{
    const bytes = regular(snapshotPath(file),maxBytes);
    let data;
    try { data = parseUniqueJSON(new TextDecoder('utf-8',{fatal:true}).decode(bytes),malformed); }
    catch { throw new PackageError(malformed); }
    fields(data,['schema','id','publisher','visibility','releases']);
    check(data.schema===1,invalid);
    const snapshot = Object.freeze({...header(data),releases:releasesOf(data.releases)});
    return Object.freeze({snapshot,sha256:digest(bytes)});
  });
}

export function writeSnapshot(file,options) {
  return local(()=>{
    fields(options,['id','publisher','visibility','archives']);
    const path = snapshotPath(file);
    check(!lstatSync(path,{throwIfNoEntry:false}),'Choose a new file. The registry snapshot already exists');
    const snapshot = Object.freeze({...header(options),releases:releasesOf(options.archives,path)});
    const bytes = Buffer.from(JSON.stringify(snapshot)+'\n');
    check(bytes.length<=maxBytes,'Registry snapshot exceeds 2 MiB. Split the repository');
    // A concurrent creator must win over this writer. Never replace a pin.
    const stage = join(dirname(path),'.taf-registry-'+randomUUID());
    const fd = openSync(stage,'wx',0o600);
    try {
      try { writeFileSync(fd,bytes); }
      finally { closeSync(fd); }
      linkSync(stage,path);
    }
    finally { unlinkSync(stage); }
    return Object.freeze({snapshot,sha256:digest(bytes)});
  });
}

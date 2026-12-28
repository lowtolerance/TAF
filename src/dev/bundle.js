import {supportedTarget} from '../services/versions.js';
import {randomUUID} from 'node:crypto';
import {closeSync,linkSync,lstatSync,openSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {MAX_ARCHIVE_BYTES,readArchive} from '../packages/archive.js';
import {check,digest,verified} from '../packages/files.js';
import {parseManifest} from '../services/manifest.js';

const maxFile = 8 * 1024 * 1024;
const maxTar = 32 * 1024 * 1024;

// Reject aliases, traversal and hidden files before touching the filesystem.
// The store reader below also checks the complete archive for case collisions.
function checkName(name, prefix) {
  check(typeof name === 'string' && name.startsWith(prefix) && name.length <= 240,
    'Expected a short relative path under '+prefix);
  const parts = name.split('/');
  check(parts.length <= 32 && parts.every(part =>
    /^[a-zA-Z0-9_@+ -][a-zA-Z0-9._@+ -]*$/.test(part) && !/^ |[. ]$/.test(part) &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]) *(?:\.|$)/i.test(part)),
    'Use portable, non-hidden file names under '+prefix);
}

// Trusted local source tree. Never recurse over a project or its build directory.
export function source(directory, name, limit) {
  let path = directory;
  const parts = name.split('/');
  for (const part of parts.slice(0,-1)) {
    path = join(path,part);
    check(lstatSync(path,{throwIfNoEntry:false})?.isDirectory(), 'Missing or linked directory for '+name);
  }
  path = join(path,parts.at(-1));
  const stat = lstatSync(path,{throwIfNoEntry:false});
  check(stat?.isFile() && stat.nlink === 1, 'Expected a regular file without links for '+name);
  check(stat.size <= limit, name+' exceeds the package size limit');
  return readFileSync(path);
}

// Fixed USTAR metadata. A long name may split only at a directory boundary.
function header(path, size) {
  const full = 'package/'+path;
  const split = full.length > 100 ? full.lastIndexOf('/',155) : -1;
  const name = full.slice(split+1);
  check(name.length <= 100, 'Shorten this path to fit USTAR: '+path);
  const block = Buffer.alloc(512);
  block.write(name);
  block.write('0000644',100); // mode
  block.write('0000000',108); // uid
  block.write('0000000',116); // gid
  block.write(size.toString(8).padStart(11,'0'),124);
  block.write('00000000000',136); // mtime
  block.fill(32,148,156);
  block.write('0',156);
  block.write('ustar\x0000',257);
  if (split >= 0) block.write(full.slice(0,split),345);
  const sum = block.reduce((total,byte)=>total+byte,0);
  block.write(sum.toString(8).padStart(6,'0')+'\0 ',148);
  return block;
}

function archive(entries) {
  const chunks = [];
  let total = 1024; // two zero blocks terminate the tar
  for (const path of [...entries.keys()].sort()) {
    const bytes = entries.get(path);
    const padding = (512 - bytes.length % 512) % 512;
    total += 512 + bytes.length + padding;
    check(total <= maxTar,'Expanded bundle exceeds 32 MiB');
    chunks.push(header(path,bytes.length),bytes,Buffer.alloc(padding));
  }
  chunks.push(Buffer.alloc(1024));
  const bytes = gzipSync(Buffer.concat(chunks),{level:9});
  bytes[9] = 255; // independent of the host OS
  check(bytes.length <= MAX_ARCHIVE_BYTES,'Compressed bundle exceeds 8 MiB');
  readArchive(bytes); // use the same acceptance rules as package review
  return bytes;
}

// A hard link publishes the complete file atomically without replacing an
// existing version. A repeat build must match that version byte for byte.
function publish(directory, file, bytes, sha256) {
  const stage = join(directory,'.taf-bundle-'+randomUUID());
  const destination = join(directory,file);
  const fd = openSync(stage,'wx',0o600);
  try {
    try { writeFileSync(fd,bytes); }
    finally { closeSync(fd); }
    try { linkSync(stage,destination); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try { verified(destination,sha256); }
      catch { throw Error('Cannot replace '+file+'. Check its contents or bump the version in taf.json'); }
    }
  } finally { unlinkSync(stage); }
}

export function bundleProject(options) {
  return prepareBundle(options).save();
}

export function prepareBundle({directory,target='1.3.0',files,assets=[]}) {
  check(isAbsolute(directory) && lstatSync(directory).isDirectory(),'Expected an absolute project directory');
  check(supportedTarget(target),'Unsupported package compatibility target');
  check(files instanceof Map && files.has('dist/app.js'),'Build the dist/app.js entry before packaging');
  check(Array.isArray(assets) && files.size+assets.length+2 <= 2048,'Expected at most 2048 bundle entries');
  const json = source(directory,'taf.json',8192);
  let manifest;
  try { manifest = parseManifest(new TextDecoder('utf-8',{fatal:true}).decode(json),{target}); }
  catch (error) {
    if (error instanceof TypeError && !error.code) throw error;
    throw Error('Expected a valid UTF-8 taf.json manifest');
  }
  const {id,version} = manifest;
  const pkg = {name:id,version,private:true,type:'module'};
  // Only after strict validation. Git may check out the same descriptor
  // with CRLF on Windows. Preserve escape sequences and all asset bytes.
  const descriptor = Buffer.from(json.toString('utf8').replaceAll('\r\n','\n'));
  const entries = new Map([['taf.json',descriptor],['package.json',Buffer.from(JSON.stringify(pkg)+'\n')]]);
  let size = 0;
  for (const [path,code] of files) {
    checkName(path,'dist/');
    check(path.endsWith('.js') && typeof code === 'string','Expected compiled JavaScript in dist/');
    const length = Buffer.byteLength(code);
    size += length;
    check(length <= maxFile && size <= maxTar,'Compiled output exceeds the package size limit');
    entries.set(path,Buffer.from(code));
  }
  for (const path of assets) {
    checkName(path,'assets/');
    check(!entries.has(path),'Duplicate asset: '+path);
    const bytes = source(directory,path,Math.min(maxFile,maxTar-size));
    size += bytes.length;
    entries.set(path,bytes);
  }
  const bytes = archive(entries);
  const file = 'taf-'+id+'-'+version+'.tgz';
  const sha256 = digest(bytes);
  const report = {file,sha256,files:entries.size,size:bytes.length};
  return {sha256,save() {
    publish(directory,file,bytes,sha256);
    return report;
  }};
}

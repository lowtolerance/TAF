import {createHash,randomUUID} from 'node:crypto';
import {closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync,
  renameSync, unlinkSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {MAX_ARCHIVE_BYTES} from './archive.js';

export class PackageError extends Error {
  name = 'PackageError';
}
export function check(ok, message) {
  if (!ok) throw new PackageError(message);
}

export function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function regular(path, limit, optional = false) {
  const info = lstatSync(path,{throwIfNoEntry:false});
  if (!info && optional) return;
  check(info?.isFile() && !info.isSymbolicLink(), 'Expected a regular local file');
  check(info.size > 0 && info.size <= limit, 'Empty or oversized package file');
  const fd = openSync(path,'r');
  try {
    const stat = fstatSync(fd);
    check(stat.isFile() && stat.size === info.size && stat.ino === info.ino && stat.dev === info.dev,
      'Package file changed while opening');
    const bytes = Buffer.alloc(stat.size);
    for (let offset=0; offset<bytes.length;) {
      const n = readSync(fd,bytes,offset,bytes.length-offset,null);
      check(n>0,'Package file changed while reading');
      offset += n;
    }
    check(fstatSync(fd).size === stat.size,'Package file changed while reading');
    return bytes;
  } finally { closeSync(fd); }
}

export function verified(path, sha256) {
  const bytes = regular(path,MAX_ARCHIVE_BYTES);
  check(digest(bytes) === sha256,'SHA-256 mismatch. Package bytes have changed');
  return bytes;
}

// Publish only a complete file, from a unique sibling on the same filesystem.
// A stage orphaned before the rename is never considered an active revision.
function publish(root, destination, bytes, hash) {
  const stage = join(root,'.stage-'+randomUUID());
  const fd = openSync(stage,'wx',0o600);
  let moved = false;
  try {
    try {
      writeFileSync(fd,bytes);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    if (hash) verified(stage,hash);
    renameSync(stage,destination);
    moved = true;
  } finally {
    if (!moved) unlinkSync(stage);
  }
}

const indexLimit = 2 * 1024 * 1024;
export function storage(directory) {
  check(typeof directory === 'string' && directory.trim(), 'Choose a package store directory');
  const root = resolve(directory);
  const index = join(root,'taf-store.json');
  const lock = join(root,'.taf-writer');
  // Only validated lowercase SHA-256 hex ever enters a filesystem name.
  function object(sha256) {
    check(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256),'Invalid archive digest');
    return join(root,sha256+'.tgz');
  }
  function directoryExists() {
    const stat = lstatSync(root,{throwIfNoEntry:false});
    if (!stat) return false;
    check(stat.isDirectory() && !stat.isSymbolicLink(),'Expected a local directory for the package store');
    return true;
  }
  return {
    root,directoryExists,
    read() {
      if (!directoryExists()) return;
      return regular(index,indexLimit,true)?.toString('utf8');
    },
    archive(sha256) { return verified(object(sha256),sha256); },
    // All cooperating writers re-read the catalog while holding this lock.
    // Readers only observe a complete old or new index. Retain older archives.
    write(work) {
      if (!directoryExists()) mkdirSync(root,{recursive:true,mode:0o700});
      directoryExists();
      let fd;
      try { fd = openSync(lock,'wx',0o600); }
      catch (error) {
        if (error.code === 'EEXIST') throw new PackageError('Package store locked by another writer');
        throw error;
      }
      try { return work(); }
      finally {
        closeSync(fd);
        unlinkSync(lock);
      }
    },
    commit(text, candidate, dryRun) {
      check(Buffer.byteLength(text)<=indexLimit,'Package store index limit exceeded');
      if (candidate) {
        const {bytes,sha256} = candidate;
        const path = object(sha256);
        if (lstatSync(path,{throwIfNoEntry:false})) verified(path,sha256);
        else if (!dryRun) publish(root,path,bytes,sha256);
      }
      // The index rename is the only activation point.
      if (!dryRun) publish(root,index,text);
    },
  };
}

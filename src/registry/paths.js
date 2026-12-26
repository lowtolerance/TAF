import {lstatSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {check,PackageError} from '../packages/files.js';

export function localPath(path) {
  check(typeof path==='string' && path && path.trim()===path &&
    !/[\x00-\x1f\x7f-\x9f]/.test(path) && !/^[\\/]{2}/.test(path) &&
    !path.replace(/^[a-z]:[\\/](?![\\/])/i,'').includes(':'),'Expected a local path');
  return resolve(path);
}

// Reject links and junctions in existing ancestors, including when the final
// store directory has not been created. Hosts must control these directories
// for the whole operation. This check cannot lock out other filesystem users.
export function checkDirectory(dir,allowMissing=false) {
  const dirs = [];
  for (;;) {
    dirs.push(dir);
    const parent = dirname(dir);
    if (parent===dir) break;
    dir = parent;
  }
  try {
    for (const parent of dirs.reverse()) {
      const stat = lstatSync(parent,{throwIfNoEntry:false});
      if (!stat && allowMissing) return;
      check(stat?.isDirectory() && !stat.isSymbolicLink(),'Expected an existing unlinked registry directory');
    }
  } catch (error) {
    if (error instanceof PackageError) throw error;
    throw new PackageError('Unable to check registry directory');
  }
}

export function snapshotPath(path) {
  const file = localPath(path);
  check(!/[\\/]$/.test(path),'Expected a local snapshot file');
  checkDirectory(dirname(file));
  return file;
}

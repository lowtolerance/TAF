// Portable kit integrity checks cover the entire source directory before and
// after the run. The archive digest and expected commit are verified separately.
import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');

export function inventory(root) {
  const files = Object.create(null);
  function walk(dir, prefix) {
    for (const entry of readdirSync(dir,{withFileTypes:true})) {
      const path = join(dir,entry.name);
      if (entry.isDirectory()) walk(path,prefix+entry.name+'/');
      else {
        assert.ok(entry.isFile(),'Unexpected link or device');
        files[prefix+entry.name] = digest(path);
      }
    }
  }
  walk(root,'');
  return Object.fromEntries(Object.keys(files).sort().map(name=>[name,files[name]]));
}

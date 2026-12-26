import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The presentation and inspection bridges are scoped to a TAF installation.
// A project created with the SDK normally has its own pinned framework copy.
// Resolve trusted app tools from there without sharing globals across copies.
export function projectPeer(entry,subpath) {
  const specifier = '@lowtolerance/taf/'+subpath;
  let url;
  try { url = pathToFileURL(createRequire(entry).resolve(specifier)).href; }
  catch (error) {
    if (['MODULE_NOT_FOUND','ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(error.code)) return;
    throw error;
  }
  if (url !== import.meta.resolve(specifier)) return url;
}

// Only for an explicitly requested trusted run or dev session. Use the
// installed bin mapping so its loader, session and inspector stay together.
export function projectCLI(entry) {
  const peer = projectPeer(entry,'dev');
  if (!peer) return;
  let dir = new URL('.',peer);
  for (;;) {
    const descriptor = new URL('package.json',dir);
    if (existsSync(descriptor)) {
      const pkg = JSON.parse(readFileSync(descriptor,'utf8'));
      if (pkg.name==='@lowtolerance/taf' && typeof pkg.bin?.taf==='string')
        return new URL(pkg.bin.taf,dir);
    }
    const parent = new URL('../',dir);
    if (parent.href===dir.href) throw Error('Missing TAF executable. Run npm ci in the app folder.');
    dir = parent;
  }
}

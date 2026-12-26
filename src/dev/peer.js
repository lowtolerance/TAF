import { createRequire } from 'node:module';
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

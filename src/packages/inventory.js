import {parseUniqueJSON} from '../services/json.js';
import {digest} from './files.js';

const maxMetadata = 64 * 1024;
const metadataBudget = 512 * 1024;
const record = value=>value !== null && typeof value==='object' && !Array.isArray(value);

// npm metadata is advisory. Do not resolve entries, run hooks, or expose
// arbitrary field values or parser errors in either review format.
function inspectMetadata(data,warnings) {
  let pkg;
  try {
    const json = new TextDecoder('utf-8',{fatal:true}).decode(data);
    pkg = parseUniqueJSON(json,'Duplicate npm field');
  } catch {
    warnings.add('NPM_INVALID');
    return;
  }
  if (!record(pkg)) {
    warnings.add('NPM_INVALID');
    return;
  }
  if (pkg.gypfile===true) warnings.add('NATIVE_ADDON');
  if (!Object.hasOwn(pkg,'scripts')) return;
  if (!record(pkg.scripts)) {
    warnings.add('NPM_INVALID');
    return;
  }
  const scripts = Object.values(pkg.scripts);
  if (scripts.length) warnings.add('NPM_SCRIPTS');
  if (scripts.some(value=>typeof value!=='string')) warnings.add('NPM_INVALID');
}

// readArchive already bounds entry count, path length and expanded size.
// Preserve exact names and bytes for diffs, but flag portable hazards even
// on case-sensitive hosts. The resulting inventory retains no tar buffers.
export function inventory(files,previous) {
  const prior = new Map(previous?.entries.map(item=>[item.path,item.sha256]));
  const entries = [], metadata = [], warnings = new Set();
  let bytes = 0;
  for (const path of [...files.keys()].sort()) {
    const data = files.get(path);
    const size = data.byteLength, sha256 = digest(data);
    const old = prior.get(path);
    const change = old===undefined ? 'added' : old===sha256 ? 'unchanged' : 'changed';
    entries.push(Object.freeze({path,size,sha256,change}));
    bytes += size;
    prior.delete(path);

    const parts = path.toLowerCase().split('/');
    if (parts.some(part=>part.startsWith('.'))) warnings.add('HIDDEN_FILE');
    const name = parts.pop();
    if (parts.includes('node_modules')) warnings.add('NODE_MODULES');
    if (name.endsWith('.node') || name==='binding.gyp') warnings.add('NATIVE_ADDON');
    if (name==='package.json') {
      // Inspect the root before any dependencies can exhaust the budget.
      if (!parts.length) metadata.unshift(data);
      else metadata.push(data);
    }
  }
  let remaining = metadataBudget;
  for (const data of metadata) {
    if (data.byteLength>maxMetadata || data.byteLength>remaining) {
      warnings.add('NPM_OVERSIZE');
      continue;
    }
    remaining -= data.byteLength;
    inspectMetadata(data,warnings);
  }
  return Object.freeze({
    bytes,entries:Object.freeze(entries),
    removed:Object.freeze([...prior.keys()].sort()),
    warnings:Object.freeze([...warnings].sort()),
  });
}

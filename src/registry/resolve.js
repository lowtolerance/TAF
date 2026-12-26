import {isDeepStrictEqual} from 'node:util';

export const sameDescriptor = (a,b) => (a.size===undefined || b.size===undefined || a.size===b.size) &&
  isDeepStrictEqual(a.manifest,b.manifest);

// Identical mirrors are interchangeable for dependency discovery. Detect
// conflicting declarations before filtering for the current framework version.
export function indexOffers(items,revoked=new Set()) {
  const offers = new Map(), ambiguous = new Set();
  for (const item of items) {
    if (revoked.has(item.sha256)) continue;
    const key = item.manifest.id+'@'+item.manifest.version;
    const prior = offers.get(key);
    if (prior && (prior.sha256!==item.sha256 || !sameDescriptor(prior,item)))
      ambiguous.add(key);
    if (!prior || item.source<prior.source) offers.set(key,item);
  }
  return {offers,ambiguous};
}

// Metadata only. The store remains authoritative for each individual change.
// One release may be mirrored, but the operator chooses the root's source.
export function resolveDependencies(root,available,installed,revoked=new Set(),admitted) {
  const {offers,ambiguous} = indexOffers([root,...available],revoked);
  const denied = new Set();
  for (const {manifest,sha256} of available) {
    if (revoked.has(sha256)) denied.add(manifest.id+'@'+manifest.version);
  }
  const active = new Map(installed.map(r=>[r.manifest.id,r]));
  const wanted = new Map(), visiting = new Set(), pending = new Map();
  const blockers = [], steps = [];
  let size = active.size;
  function block(code,id,version,requiredBy) {
    blockers.push(Object.freeze({code,id,version,...requiredBy && {requiredBy}}));
  }

  // Include satisfied pins in traversal so an installed dependency cannot
  // hide a transitive revocation, cycle or incompatible sibling requirement.
  function visit(id,version,requiredBy) {
    if (size>256) return;
    if (wanted.has(id)) {
      if (wanted.get(id)!==version) block('VERSION_CONFLICT',id,version,requiredBy);
      else if (visiting.has(id)) block('DEPENDENCY_CYCLE',id,version,requiredBy);
      return;
    }
    const current = active.get(id);
    if (!current && ++size>256) return block('CATALOG_LIMIT',id,version,requiredBy);
    wanted.set(id,version);
    const key = id+'@'+version;
    if (ambiguous.has(key)) return block('AMBIGUOUS_PIN',id,version,requiredBy);
    const candidate = requiredBy ? offers.get(key) : root;
    const satisfied = current?.manifest.version===version;
    if (satisfied && candidate && current.sha256!==candidate.sha256)
      return block('VERSION_PINNED',id,version,requiredBy);
    if (satisfied && candidate && !sameDescriptor(current,candidate))
      return block('AMBIGUOUS_PIN',id,version,requiredBy);
    const item = satisfied ? current : candidate;
    if (!item) return block(denied.has(key) ? 'REVOKED' : 'MISSING_PIN',id,version,requiredBy);
    if (revoked.has(item.sha256)) return block('REVOKED',id,version,requiredBy);
    if (!satisfied && item.compatible===false) return block('INCOMPATIBLE',id,version,requiredBy);
    visiting.add(id);
    const pins = item.manifest.dependencies;
    for (const dep of Object.keys(pins).sort()) visit(dep,pins[dep],id);
    visiting.delete(id);
    if (!satisfied || (admitted && !admitted(current))) {
      if (!candidate) block('MISSING_PIN',id,version,requiredBy);
      else pending.set(id,candidate);
    }
  }
  if (size>256) block('CATALOG_LIMIT',root.manifest.id,root.manifest.version);
  else visit(root.manifest.id,root.manifest.version);

  // Every intermediate store must also be valid. A currently active dependent
  // must move off its old pin *before* that pin changes. This can reorder two
  // siblings, or make an otherwise valid final graph impossible in single steps.
  const parents = new Map();
  for (const {manifest} of installed) {
    for (const [id,pin] of Object.entries(manifest.dependencies)) {
      if (!pending.has(id) || pin===wanted.get(id)) continue;
      if (!parents.has(id)) parents.set(id,[]);
      parents.get(id).push(manifest.id);
    }
  }
  const moved = new Set();
  while (!blockers.length && pending.size) {
    const before = pending.size;
    for (const [id,{manifest,sha256,source}] of pending) {
      if (Object.keys(manifest.dependencies).some(dep=>pending.has(dep))) continue;
      if (parents.get(id)?.some(parent=>!moved.has(parent))) continue;
      steps.push(Object.freeze({id,version:manifest.version,sha256,source}));
      pending.delete(id);
      moved.add(id);
    }
    if (pending.size===before) {
      for (const id of pending.keys()) {
        for (const parent of (parents.get(id) ?? []).sort()) {
          if (!moved.has(parent)) block('REVERSE_PIN',id,wanted.get(id),parent);
        }
      }
      if (!blockers.length) block('DEPENDENCY_CYCLE',root.manifest.id,root.manifest.version);
      break;
    }
  }
  return Object.freeze({steps:Object.freeze(blockers.length ? [] : steps),blockers:Object.freeze(blockers)});
}

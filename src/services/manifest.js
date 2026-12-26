// Descriptors are data. The operator separately binds trusted code by ID,
// entry and exact version. No descriptor causes a module load.
const simple = /^[a-z][a-z0-9-]{0,47}$/;
const version = /^(0|[1-9]\d{0,6})(\.(0|[1-9]\d{0,6})){2}$/;
const fields = new Set(['schema','id','label','version','taf','entry','requires','optional',
  'lifecycle','storageSchema','actions','events','panels','locales','accessibility','dependencies']);
const valid = (s, pattern) => typeof s === 'string' && pattern.test(s);
const namespaced = s => typeof s === 'string' && s.length <= 128 &&
  s.includes('.') && s.split('.').every(part=>simple.test(part));
const record = obj => obj !== null && typeof obj === 'object' && !Array.isArray(obj);
const schema = n => Number.isSafeInteger(n) && n > 0;

function compatible(range, host) {
  if (!valid(host,version) || typeof range !== 'string') return false;
  if (!range.startsWith('^')) return range === host;
  const min = range.slice(1);
  if (!valid(min,version)) return false;
  const [major,minor,patch] = min.split('.').map(Number);
  const [a,b,c] = host.split('.').map(Number);
  return major === 1 && a === major && (b > minor || (b === minor && c >= patch));
}

// JSON.parse keeps only the last occurrence of a name. Operators and hosts
// must see the same permissions, including when a key uses a Unicode escape.
// Scan only syntactically valid, size-bounded JSON and skip quoted values.
function uniqueKeys(json) {
  const objects = [];
  for (const [token] of json.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token==='{') objects.push(new Set());
    else if (token==='}') objects.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1));
      const fields = objects.at(-1);
      if (fields.has(key)) throw TypeError('Duplicate descriptor field');
      fields.add(key);
    }
  }
}

export function parseManifest(json, {target='1.3.0'}={}) {
  if (typeof json !== 'string' || Buffer.byteLength(json)>8192) throw TypeError('Expected up to 8 KiB of JSON');
  const m = JSON.parse(json);
  uniqueKeys(json);
  // CLI diagnostics must never reproduce arbitrary field names or values.
  if (!record(m)) throw TypeError('Expected an app descriptor object');
  if (m.schema !== 1) throw TypeError('Invalid schema. Use the number 1');
  if (Object.keys(m).some(key=>!fields.has(key))) throw TypeError('Unknown descriptor field');
  if (!compatible(m.taf,target)) throw TypeError('Incompatible taf range. Check the host target version');
  if (!namespaced(m.id)) throw TypeError('Invalid id. Use a dotted lowercase name such as example.reader');
  if (!valid(m.entry,simple)) throw TypeError('Invalid entry. Use a symbolic name such as reader');
  if (!valid(m.version,version)) throw TypeError('Invalid version. Use three numbers such as 0.1.0');
  if (!valid(m.label,/^[ -~]{1,32}$/) || !m.label.trim())
    throw TypeError('Invalid label. Use 1 to 32 printable ASCII characters with visible text');

  function list(field, check) {
    if (!Object.hasOwn(m,field)) m[field] = [];
    const values = m[field];
    if (!Array.isArray(values) || values.length > 16 ||
        new Set(values).size !== values.length || !values.every(check))
      throw TypeError('Invalid descriptor field '+field);
    Object.freeze(values);
  }
  for (const field of ['requires','optional','actions','panels'])
    list(field,s=>valid(s,simple));
  if (m.optional.some(key=>m.requires.includes(key))) throw TypeError('Duplicate service');
  list('events',s=>valid(s,/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+\.v[1-9]\d*$/) && s.length<=96);
  list('locales',s=>valid(s,/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,3}$/));

  if (m.storageSchema !== undefined && !schema(m.storageSchema)) throw TypeError('Invalid storage schema');
  if (m.lifecycle !== undefined) {
    const l = m.lifecycle;
    if (!record(l) || Object.keys(l).some(k=>!['policy','checkpointSchema'].includes(k)) ||
        !['drain','resume'].includes(l.policy) ||
        ((l.policy==='resume' || l.checkpointSchema!==undefined) && !schema(l.checkpointSchema)))
      throw TypeError('Invalid lifecycle');
    Object.freeze(l);
  }
  if (m.accessibility !== undefined) {
    const a = m.accessibility;
    if (!record(a) || Object.keys(a).length!==1 || typeof a.plain!=='boolean')
      throw TypeError('Invalid accessibility declaration');
    Object.freeze(a);
  }
  if (m.dependencies === undefined) m.dependencies = {};
  if (!record(m.dependencies) || Object.keys(m.dependencies).length>16 ||
      Object.entries(m.dependencies).some(([id,v])=>id===m.id || !namespaced(id) || !valid(v,version)))
    throw TypeError('Invalid dependency pins');
  Object.freeze(m.dependencies);
  return Object.freeze(m);
}

export function createCatalog(descriptors, entries, authorize = () => undefined, options) {
  const apps = new Map();
  for (const json of descriptors) {
    const m = parseManifest(json,options);
    if (apps.size>=256 || apps.has(m.id)) throw Error('Duplicate app or catalog limit exceeded');
    apps.set(m.id,m);
  }
  const visiting = new Set(), checked = new Set();
  function check(m) {
    if (checked.has(m)) return;
    if (visiting.has(m)) throw Error('Circular dependency');
    visiting.add(m);
    for (const [id,v] of Object.entries(m.dependencies)) {
      const dep = apps.get(id);
      if (dep?.version!==v) throw Error('Missing or unpinned dependency');
      check(dep);
    }
    checked.add(m);
    visiting.delete(m);
  }
  for (const m of apps.values()) check(m);

  function resolve(m, cache) {
    if (!m) return;
    if (cache.has(m)) return cache.get(m);
    cache.set(m,undefined);
    const binding = entries.get(m.id);
    if (!binding || binding.entry !== m.entry || binding.version !== m.version ||
        typeof binding.app !== 'function') return;
    const grants = authorize(m.id);
    if (!(grants instanceof Map)) return;
    const services = Object.create(null);
    for (const key of [...m.requires,...m.optional]) {
      if (grants.has(key) && grants.get(key) !== undefined) services[key] = grants.get(key);
      else if (m.requires.includes(key)) return;
    }
    for (const id of Object.keys(m.dependencies))
      if (!resolve(apps.get(id),cache)) return;
    const target = {app:binding.app,services:Object.freeze(services)};
    cache.set(m,target);
    return target;
  }
  return Object.freeze({
    discover() {
      const cache = new Map();
      return [...apps.values()].filter(m=>resolve(m,cache)).map(({id,label})=>({id,label}));
    },
    launch(id, push) {
      const target = resolve(apps.get(id),new Map());
      if (!target) throw Error('Application unavailable');
      return push(target.app,target.services);
    },
  });
}

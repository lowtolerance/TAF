// ADR-07 preview. Parse data before consulting the host's trusted entry map.
const simple = /^[a-z][a-z0-9-]{0,47}$/;
const fields = new Set(['schema','id','label','version','taf','entry','requires','optional']);

export function parseManifest(json) {
  if (typeof json !== 'string' || Buffer.byteLength(json)>8192) throw TypeError('Expected up to 8 KiB of JSON');
  const m = JSON.parse(json);
  if (!m || m.schema !== 1 || m.taf !== '^1.3.0' ||
      Object.keys(m).some(key=>!fields.has(key)) ||
      typeof m.id !== 'string' || m.id.length>128 || !m.id.includes('.') ||
      !m.id.split('.').every(part=>simple.test(part)) ||
      typeof m.entry !== 'string' || !simple.test(m.entry) ||
      typeof m.version !== 'string' || !/^(0|[1-9]\d{0,6})(\.(0|[1-9]\d{0,6})){2}$/.test(m.version) ||
      typeof m.label !== 'string' || !/^[ -~]{1,32}$/.test(m.label) || !m.label.trim())
    throw TypeError('Invalid or incompatible app descriptor');
  const seen = new Set();
  for (const field of ['requires','optional']) {
    if (!Object.hasOwn(m,field)) m[field] = [];
    if (!Array.isArray(m[field]) || m[field].length>16) throw TypeError('Invalid services');
    for (const service of m[field]) {
      if (typeof service !== 'string' || !simple.test(service) || seen.has(service))
        throw TypeError('Invalid or duplicate service');
      seen.add(service);
    }
    Object.freeze(m[field]);
  }
  return Object.freeze(m);
}

export function createCatalog(descriptors, entries, authorize = () => undefined) {
  const apps = new Map();
  for (const json of descriptors) {
    const m = parseManifest(json);
    if (apps.has(m.id)) throw Error('Duplicate app');
    apps.set(m.id,m);
  }
  function resolve(m) {
    if (!m) return;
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
    return {app:binding.app,services:Object.freeze(services)};
  }
  return Object.freeze({
    discover() {
      return [...apps.values()].filter(resolve).map(({id,label})=>({id,label}));
    },
    launch(id, push) {
      const target = resolve(apps.get(id));
      if (!target) throw Error('Application unavailable');
      return push(target.app,target.services);
    },
  });
}

// The host owns the adapter. Apps receive only a scoped handle. No filenames,
// database handles, credentials or principal selection cross that boundary.
export function memorySettings() {
  const rows = new Map();
  return {
    load:key => rows.get(key),
    save(key, before, value) {
      if (rows.get(key) !== before) return false;
      rows.set(key,value);
      return true;
    },
  };
}

// One compare-and-swap statement per commit, including initial creation.
// Leave connection ownership, busy timeouts and durability policy to the host.
export function sqliteSettings(db) {
  db.exec('CREATE TABLE IF NOT EXISTS taf_scopes (scope TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const get = db.prepare('SELECT value FROM taf_scopes WHERE scope=?');
  const add = db.prepare('INSERT INTO taf_scopes VALUES (?,?) ON CONFLICT(scope) DO NOTHING');
  const update = db.prepare('UPDATE taf_scopes SET value=? WHERE scope=? AND value=?');
  return {
    load:key => get.get(key)?.value,
    save(key,before,value) {
      const result = before === undefined ? add.run(key,value) : update.run(value,key,before);
      return Number(result.changes) === 1;
    },
  };
}

function encode(data,limit) {
  // Do not let JSON.stringify silently coerce unsupported types or invoke getters.
  let remaining = limit;
  function check(value,depth) {
    if (depth>32 || --remaining<0) throw RangeError('Settings limit exceeded');
    if (value===null || typeof value==='boolean' || Number.isFinite(value)) return;
    if (typeof value==='string') {
      remaining -= value.length;
      if (remaining<0) throw RangeError('Settings limit exceeded');
      return;
    }
    const array = Array.isArray(value);
    if (typeof value!=='object' || Object.hasOwn(value,'toJSON') ||
        !(array || [Object.prototype,null].includes(Object.getPrototypeOf(value))))
      throw TypeError('Expected JSON data');
    const keys = Reflect.ownKeys(value);
    if (array && (keys.length!==value.length+1 ||
        keys.some((key,i)=>key!==(i===value.length?'length':String(i)))))
      throw TypeError('Expected a dense array');
    for (const key of keys) {
      if (array && key==='length') continue;
      const field = Object.getOwnPropertyDescriptor(value,key);
      if (typeof key!=='string' || !field.enumerable || !('value' in field)) throw TypeError('Expected JSON data');
      remaining -= key.length;
      check(field.value,depth+1);
    }
  }
  check(data,0);
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json)>limit) throw RangeError('Settings limit exceeded');
  return json;
}

export function createSettings({adapter=memorySettings(),maxBytes=16384}={}) {
  if (!Number.isInteger(maxBytes) || maxBytes<32 || maxBytes>1048576) throw RangeError('Invalid quota');
  return Object.freeze({
    open({tenant,app,user,kind='preferences',signal}) {
      const scope = [tenant,app,user];
      if (!scope.every(s=>typeof s==='string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s)) ||
          !['preferences','data'].includes(kind)) throw TypeError('Invalid settings scope');
      const key = JSON.stringify([...scope,kind]);
      const live = () => signal?.throwIfAborted();
      function load() {
        live();
        const raw = adapter.load(key);
        if (raw===undefined) return {raw,record:{schema:0,revision:0,data:null}};
        const record = JSON.parse(raw);
        if (![record.schema,record.revision].every(n=>Number.isSafeInteger(n) && n>0) ||
            !Object.hasOwn(record,'data')) throw Error('Invalid stored record');
        return {raw,record};
      }
      return Object.freeze({
        read:()=>load().record,
        update(schema,change,{expectedRevision}={}) {
          const {raw,record} = load();
          if (expectedRevision!==undefined && expectedRevision!==record.revision)
            throw Error('Settings conflict');
          if (!Number.isSafeInteger(schema) || schema<1 || schema<record.schema)
            throw RangeError('Invalid schema or downgrade');
          const revision = record.revision+1;
          if (!Number.isSafeInteger(revision)) throw RangeError('Revision exhausted');
          const data = change(record.data,record.schema);
          if (data instanceof Promise) {
            data.catch(()=>{});
            throw TypeError('Expected a synchronous update');
          }
          const value = encode({schema,revision,data},maxBytes);
          live();
          if (!adapter.save(key,raw,value)) throw Error('Settings conflict');
          return revision;
        },
      });
    },
  });
}

// Internal host storage. Each key survives deletion as a revision marker so an
// outstanding embedding request cannot silently restore deleted content.
function next(revision) {
  if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER)
    throw new RangeError('Invalid search revision');
  return revision + 1;
}

function conflict() {
  throw Object.assign(new Error('Search record changed'),{code:'SEARCH_CONFLICT'});
}

function copy({kind,title,text,model,vectors}) {
  return {kind,title,text,model,vectors:vectors?.map(vector=>vector.slice()) ?? null};
}

function memoryStore() {
  const scopes = new Map();
  const groups = (tenant,app,owner)=>JSON.stringify([tenant,app,owner]);
  function bucket({tenant,app,owner},create=false) {
    const scope = groups(tenant,app,owner);
    if (create && !scopes.has(scope)) scopes.set(scope,new Map());
    return scopes.get(scope);
  }
  const read = key=>bucket(key)?.get(key.id);
  const revision = key=>read(key)?.revision ?? 0;
  const snapshot = row=>row?.data ? {...row.key,revision:row.revision,...copy(row.data)} : undefined;
  function write({tenant,app,owner,id},revision,data) {
    const key = {tenant,app,owner,id};
    bucket(key,true).set(id,{key,revision,data});
    return revision;
  }
  return Object.freeze({
    revision,
    reserve:key=>read(key)?.revision ?? write(key,0,null),
    get:key=>snapshot(read(key)),
    list(tenant,app,user) {
      const rows = [];
      for (const owner of new Set(['',user])) {
        for (const row of bucket({tenant,app,owner})?.values() ?? [])
          if (row.data) rows.push(snapshot(row));
      }
      return rows;
    },
    put(key,expected,data) {
      if (revision(key) !== expected) conflict();
      return write(key,next(expected),copy(data));
    },
    remove(key) {
      const live = !!read(key)?.data;
      write(key,next(revision(key)),null);
      return live;
    },
    clear(tenant,app,owner) {
      let count = 0;
      for (const row of bucket({tenant,app,owner})?.values() ?? []) {
        if (row.data) count++;
        row.revision = next(row.revision);
        row.data = null;
      }
      return count;
    }
  });
}

// Never let the stored document choose its audience. Check the payload's key
// against the SQL columns even when a database is restored from a backup.
function decode({tenant,app,owner,id,revision,payload}) {
  const invalid = ()=>{ throw new Error('Invalid search record'); };
  if (typeof payload !== 'string' || payload.length > 4000000) invalid();
  let record;
  try { record = JSON.parse(payload); } catch { invalid(); }
  if (record?.schema !== 1 || record.tenant !== tenant || record.app !== app ||
      record.owner !== owner || record.id !== id || record.revision !== revision ||
      !Number.isSafeInteger(revision) || revision <= 0) invalid();
  const {kind,title,text,model,vectors} = record;
  if (!['message','document','file','app'].includes(kind) ||
      typeof title !== 'string' || !title.length || title.length > 160 ||
      typeof text !== 'string' || !text.length || text.length > 32768) invalid();
  if (model !== null || vectors !== null) {
    if (typeof model !== 'string' || !/^[ -~]{1,256}$/.test(model) ||
        !Array.isArray(vectors) || !vectors.length || vectors.length > 32) invalid();
    for (const v of vectors) {
      if (!Array.isArray(v) || !v.length || v.length > 4096 ||
          v.length !== vectors[0].length || !v.every(Number.isFinite) || !v.some(n=>n!==0)) invalid();
    }
  }
  return {tenant,app,owner,id,revision,kind,title,text,model,vectors};
}

export function createSearchStore(database) {
  if (database === undefined) return memoryStore();
  const db = database;
  db.exec(`CREATE TABLE IF NOT EXISTS taf_ai_search (
    tenant TEXT NOT NULL, app TEXT NOT NULL, owner TEXT NOT NULL, id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK(revision BETWEEN 0 AND 9007199254740991),
    payload TEXT, PRIMARY KEY(tenant,app,owner,id)) WITHOUT ROWID`);
  const scope = 'tenant=? AND app=? AND owner=?';
  const where = scope+' AND id=?';
  const keys = ({tenant,app,owner,id})=>[tenant,app,owner,id];
  const inspect = db.prepare('SELECT revision,payload IS NOT NULL AS live FROM taf_ai_search WHERE '+where);
  const read = db.prepare('SELECT * FROM taf_ai_search WHERE '+where+' AND payload IS NOT NULL');
  const list = db.prepare("SELECT * FROM taf_ai_search WHERE tenant=? AND app=? AND owner IN ('',?) AND payload IS NOT NULL");
  const reserve = db.prepare('INSERT INTO taf_ai_search VALUES (?,?,?,?,0,NULL) ON CONFLICT DO NOTHING');
  const update = db.prepare('UPDATE taf_ai_search SET revision=?, payload=? WHERE '+where+' AND revision=?');
  const count = db.prepare('SELECT count(*) AS slots,count(payload) AS live FROM taf_ai_search WHERE '+scope);
  const clear = db.prepare('UPDATE taf_ai_search SET revision=revision+1,payload=NULL WHERE '+scope);
  const revision = key=>inspect.get(...keys(key))?.revision ?? 0;
  function write(key,expected,payload) {
    const value = next(expected);
    if (expected === 0) reserve.run(...keys(key));
    if (Number(update.run(value,payload,...keys(key),expected).changes) !== 1) conflict();
    return value;
  }
  return Object.freeze({
    revision,
    reserve(key) {
      reserve.run(...keys(key));
      // A missing slot cannot be invalidated by clear while embedding is pending.
      const row = inspect.get(...keys(key));
      if (!row) conflict();
      return row.revision;
    },
    get(key) {
      const row = read.get(...keys(key));
      return row && decode(row);
    },
    list:(tenant,app,user)=>list.all(tenant,app,user).map(decode),
    put({tenant,app,owner,id},expected,{kind,title,text,model,vectors}) {
      const key = {tenant,app,owner,id};
      const payload = JSON.stringify({schema:1,...key,revision:next(expected),kind,title,text,model,vectors});
      return write(key,expected,payload);
    },
    remove(key) {
      const before = inspect.get(...keys(key));
      write(key,before?.revision ?? 0,null);
      return !!before?.live;
    },
    clear(...args) {
      // A skipped reservation or tombstone could let a delayed put restore content.
      // Verify all slots inside the savepoint, but report only live documents.
      db.exec('SAVEPOINT taf_ai_clear');
      try {
        const {slots,live} = count.get(...args);
        if (Number(clear.run(...args).changes) !== Number(slots)) conflict();
        db.exec('RELEASE taf_ai_clear');
        return Number(live);
      } catch (error) {
        db.exec('ROLLBACK TO taf_ai_clear; RELEASE taf_ai_clear');
        throw error;
      }
    }
  });
}

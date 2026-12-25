// One SQLite connection in its own process, so a slow query can be stopped
// without freezing the screen. The parent sends one request at a time.
import { existsSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

let db;
const quote = name => '"'+String(name).replaceAll('"','""')+'"';
const simplify = v => typeof v === 'bigint' ? Number.isSafeInteger(Number(v)) ? Number(v) : v : v;
const show = v => v instanceof Uint8Array ? {blob:v.length} : typeof v === 'string' && v.length > 4096 ? {text:v.slice(0,4096),cut:v.length} : simplify(v);
const all = (sql,...params) => { const s = db.prepare(sql); s.setReadBigInts(true); return s.all(...params); };

function info(name) {
  const object = db.prepare("SELECT type, sql FROM sqlite_schema WHERE name = ? AND type IN ('table','view')").get(name);
  if (!object) throw Error('That table no longer exists');
  const columns = db.prepare('SELECT name, type, "notnull" AS needed, dflt_value AS fallback, pk, hidden FROM pragma_table_xinfo(?)').all(name).filter(c => c.hidden !== 1);
  const links = db.prepare('SELECT "from", "table", "to", id FROM pragma_foreign_key_list(?)').all(name);
  for (const c of columns) {
    const link = links.find(l => l.from.toLowerCase() === c.name.toLowerCase());
    if (link && links.filter(l => l.id === link.id).length === 1) c.link = {table:link.table,to:link.to ?? db.prepare('SELECT name FROM pragma_table_info(?) WHERE pk = 1').get(link.table)?.name};
    c.fixed = c.hidden > 1;
  }
  // Views and tables without a row number have no stable way to find a row again.
  const taken = new Set(columns.map(c => c.name.toLowerCase()));
  let id = object.type === 'table' ? ['rowid','_rowid_','oid'].find(n => !taken.has(n)) : undefined;
  if (id) try { db.prepare(`SELECT ${id} FROM ${quote(name)} LIMIT 0`); } catch { id = undefined; }
  return {name,type:object.type,sql:object.sql,columns,id};
}

function condition(columns, filter) {
  if (!filter) return {where:'',params:[]};
  const tests = columns.map(c => `instr(lower(CAST(${quote(c.name)} AS TEXT)), lower(?1))`);
  return {where:` WHERE ${tests.join(' OR ')}`,params:[filter]};
}
const order = (columns, sort, id) => sort && columns[sort.column] ? ` ORDER BY ${quote(columns[sort.column].name)} COLLATE NOCASE ${sort.down ? 'DESC' : 'ASC'}${id ? `, ${id}` : ''}` : id ? ` ORDER BY ${id}` : '';

// Each change returns the change that undoes it.
function apply({op,name,id,rowid,column,value,values,rowids}) {
  if (op === 'set') {
    const old = all(`SELECT ${quote(column)} AS v FROM ${quote(name)} WHERE ${id} = ?`,rowid)[0];
    if (!old) throw Error('That record no longer exists');
    db.prepare(`UPDATE ${quote(name)} SET ${quote(column)} = ? WHERE ${id} = ?`).run(value,rowid);
    // Changing an integer key also moves the row.
    const {columns} = info(name), key = columns.filter(c => c.pk);
    const moved = key.length === 1 && key[0].name === column && /^integer$/i.test(key[0].type) ? value : rowid;
    return [{op,name,id,rowid:moved,column,value:old.v}];
  }
  if (op === 'insert') {
    const names = Object.keys(values), fields = rowid === undefined ? names : [id,...names.filter(n => n.toLowerCase() !== id)];
    const params = rowid === undefined ? Object.values(values) : [rowid,...names.map(n => values[n])];
    const result = db.prepare(`INSERT INTO ${quote(name)} ${fields.length ? `(${fields.map((n,i) => i || rowid === undefined ? quote(n) : n).join(', ')}) VALUES (${fields.map(() => '?').join(', ')})` : 'DEFAULT VALUES'}`).run(...params);
    return [{op:'remove',name,id,rowids:[result.lastInsertRowid]}];
  }
  if (op === 'remove') {
    const {columns} = info(name), out = [], stored = columns.filter(c => !c.fixed);
    for (const row of rowids) {
      const [old] = all(`SELECT ${id} AS "taf rowid", ${stored.map(c => quote(c.name)).join(', ')} FROM ${quote(name)} WHERE ${id} = ?`,row);
      if (!old) continue;
      const {'taf rowid':key,...rest} = old;
      const alias = stored.filter(c => c.pk);
      if (alias.length === 1 && /^integer$/i.test(alias[0].type)) delete rest[alias[0].name];
      db.prepare(`DELETE FROM ${quote(name)} WHERE ${id} = ?`).run(row);
      out.push({op:'insert',name,id,rowid:key,values:rest});
    }
    return out.reverse();
  }
  throw Error('Unknown change');
}
function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

const methods = {
  open({file,create,setup}) {
    if (!create && (!existsSync(file) || !statSync(file).isFile())) throw Error('There is no such database file');
    db = new DatabaseSync(file,{timeout:1500});
    db.exec('PRAGMA trusted_schema = OFF');
    db.prepare('SELECT count(*) FROM sqlite_schema').get();
    if (setup) transaction(() => db.exec(setup));
  },
  tables:() => db.prepare("SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY type, name COLLATE NOCASE").all(),
  info:({name}) => info(name),
  rows({name,offset = 0,limit = 200,filter,sort,row}) {
    const table = info(name), {where,params} = condition(table.columns,filter);
    const count = Number(db.prepare(`SELECT count(*) AS n FROM ${quote(name)}${where}`).get(...params).n);
    const from = Math.max(0,Math.min(offset,count-1));
    const s = db.prepare(`SELECT ${table.id ? `${table.id}, ` : ''}${table.columns.map(c => quote(c.name)).join(', ')} FROM ${quote(name)}${where}${order(table.columns,sort,table.id)} LIMIT ${row === undefined ? limit : 1} OFFSET ${from}`);
    s.setReadBigInts(true);
    s.setReturnArrays?.(true);
    const rows = s.all(...params).map(r => { const list = (Array.isArray(r) ? r : Object.values(r)); return {id:table.id ? list[0] : undefined,values:(table.id ? list.slice(1) : list).map(show)}; });
    return {table,count,offset:from,rows};
  },
  whole:({name,id,rowid,column}) => { const v = all(`SELECT ${quote(column)} AS v FROM ${quote(name)} WHERE ${id} = ?`,rowid)[0]?.v; return typeof v === 'string' && v.length <= 200000 ? v : show(v ?? null); },
  batch:({changes}) => transaction(() => changes.flatMap(c => apply(c)).reverse()),
  choices({table,to,filter = ''}) {
    const {columns} = info(table), label = columns.find(c => c.name !== to && /char|text|clob/i.test(c.type)) ?? columns.find(c => c.name !== to);
    const shown = label ? quote(label.name) : quote(to);
    return all(`SELECT ${quote(to)} AS value, ${shown} AS label FROM ${quote(table)} ORDER BY 2 COLLATE NOCASE LIMIT 2000`).map(r => ({value:simplify(r.value),label:String(r.label ?? '')}));
  },
  labels({table,to,values}) {
    const list = methods.choices({table,to}), wanted = new Set(values.map(String));
    return Object.fromEntries(list.filter(r => wanted.has(String(r.value))).map(r => [String(r.value),r.label]));
  },
  // Structure changes are built here from validated parts, never from typed SQL.
  create:({name,columns}) => db.exec(`CREATE TABLE ${quote(name)} (${columns.map(c => `${quote(c.name)} ${c.type}`).join(', ')})`),
  addColumn:({name,column}) => db.exec(`ALTER TABLE ${quote(name)} ADD COLUMN ${quote(column.name)} ${column.type}`),
  renameColumn:({name,from,to}) => db.exec(`ALTER TABLE ${quote(name)} RENAME COLUMN ${quote(from)} TO ${quote(to)}`),
  dropColumn:({name,column}) => db.exec(`ALTER TABLE ${quote(name)} DROP COLUMN ${quote(column)}`),
  rename:({name,to}) => db.exec(`ALTER TABLE ${quote(name)} RENAME TO ${quote(to)}`),
  drop:({name,type}) => db.exec(`DROP ${type === 'view' ? 'VIEW' : 'TABLE'} ${quote(name)}`),
  view({name,sql}) { db.prepare(sql); db.exec(`CREATE VIEW ${quote(name)} AS ${sql.replace(/;\s*$/,'')}`); },
  import:({name,columns,rows}) => transaction(() => {
    db.exec(`CREATE TABLE ${quote(name)} (${columns.map(c => `${quote(c.name)} ${c.type}`).join(', ')})`);
    const s = db.prepare(`INSERT INTO ${quote(name)} VALUES (${columns.map(() => '?').join(', ')})`);
    for (const row of rows) s.run(...columns.map((_,i) => row[i] ?? null));
    return rows.length;
  }),
  copy:({file}) => { db.prepare('VACUUM INTO ?').run(file); },
  query({sql,write,limit = 1000}) {
    // Try read-only first. The person confirms anything that changes data.
    db.exec(`PRAGMA query_only = ${write ? 'OFF' : 'ON'}`);
    try {
      const s = db.prepare(sql), rest = sql.slice(sql.indexOf(s.sourceSQL)+s.sourceSQL.length);
      if (rest.replace(/--[^\n]*|\/\*[^]*?\*\//g,'').replace(/[;\s]/g,'')) throw Error('Run one statement at a time');
      const columns = s.columns();
      if (!columns.length) {
        const {changes} = s.run();
        if (!write && /^\s*(insert|update|delete|replace|create|drop|alter)/i.test(sql)) return {needsWrite:true};
        return {changes:Number(changes)};
      }
      s.setReadBigInts(true);
      s.setReturnArrays?.(true);
      const rows = [];
      let more = false, size = 0;
      for (const row of s.iterate()) {
        if (rows.length === limit) { more = true; break; }
        const values = (Array.isArray(row) ? row : Object.values(row)).map(show);
        size += values.reduce((n,v) => n+String(v?.text ?? v ?? '').length,0);
        if (size > 4e6) { more = true; break; }
        rows.push({values});
      }
      return {columns:columns.map(c => ({name:c.name,type:c.type ?? ''})),rows,more};
    } catch (error) {
      if (!write && /readonly|read-only/i.test(error.message)) return {needsWrite:true};
      throw error;
    } finally { db.exec('PRAGMA query_only = OFF'); }
  },
};

process.on('message',({id,method,options}) => {
  try { process.send({id,result:methods[method](options ?? {})}); }
  catch (error) { process.send({id,error:/not a database/i.test(error.message) ? 'This file is not a SQLite database' : error.message}); }
});
process.on('disconnect',() => { try { db?.close(); } finally { process.exit(); } });

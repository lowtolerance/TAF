import { DatabaseSync, constants as sql } from 'node:sqlite';
import { statSync } from 'node:fs';
import { seed } from './sample.js';

export const PAGE = 50;
const MAX_RESULTS = 500;
const quote = name => '"' + name.replaceAll('"','""') + '"';
const metadata = new Set(['table_xinfo','table_info','index_list','index_info','index_xinfo','foreign_key_list']);
const allowed = new Set([sql.SQLITE_SELECT,sql.SQLITE_READ,sql.SQLITE_RECURSIVE]);

// SQLite makes the authorization decision while compiling each statement,
// including instructions in subqueries, CTEs, view definitions and triggers.
function authorize(action, first, second) {
  if (allowed.has(action)) return sql.SQLITE_OK;
  if (action === sql.SQLITE_PRAGMA && metadata.has(first?.toLowerCase())) return sql.SQLITE_OK;
  if (action === sql.SQLITE_FUNCTION && !['load_extension','readfile','writefile'].includes(second?.toLowerCase()))
    return sql.SQLITE_OK;
  return sql.SQLITE_DENY;
}

function cell(value) {
  if (value === null) return {kind:'null',text:'NULL'};
  if (value instanceof Uint8Array) return {kind:'blob',size:value.length,
    text:Buffer.from(value.subarray(0,2048)).toString('hex'),cut:value.length>2048};
  if (typeof value === 'string') return {kind:'text',text:value.slice(0,4096),cut:value.length>4096};
  return {kind:typeof value === 'bigint' ? 'integer' : 'real',text:String(value)};
}

// Stop stepping as soon as the preview is full. Array rows preserve duplicate
// result names and BigInt reads preserve all signed 64-bit integers.
function read(stmt,params,limit) {
  stmt.setReadBigInts(true);
  stmt.setReturnArrays(true);
  const columns = stmt.columns().map(c => ({name:c.name,type:c.type || ''}));
  if (!columns.length) throw new Error('Run a single read-only query that returns columns.');
  const rows = [];
  let more = false, bytes = 0;
  for (const values of stmt.iterate(...params)) {
    if (rows.length >= limit) { more=true; break; }
    const row = values.map(cell);
    bytes += row.reduce((n,c) => n+16+c.text.length,0);
    if (bytes>1024*1024) throw new Error('Result too large. Select fewer columns or add a smaller LIMIT.');
    rows.push(row);
  }
  return {columns,rows,more};
}

export function openDatabase({file,bytes}={}, {isolated=false}={}) {
  if (!DatabaseSync.prototype.setAuthorizer || !DatabaseSync.prototype.prepare)
    throw new Error('SQLite Browser needs a Node.js build with node:sqlite authorization support. Use Node 24.22 or newer.');
  if (file && !statSync(file).isFile()) throw new Error('Expected an existing SQLite database file.');
  const db = new DatabaseSync(file || ':memory:', {readOnly:!!file,allowExtension:false,timeout:1200});
  try {
    if (bytes) {
      if (!db.deserialize) throw new Error('Opening snapshots requires Node.js 24.22 or newer.');
      if (bytes.length < 100 || bytes.length > 16*1024*1024 ||
          Buffer.from(bytes.subarray(0,16)).toString('binary') !== 'SQLite format 3\0')
        throw new Error('Choose a SQLite 3 snapshot up to 16 MiB.');
      db.deserialize(bytes);
    } else if (!file) seed(db);
    // The heap limit is process-wide, so only set it in the dedicated process.
    if (isolated) db.exec('PRAGMA hard_heap_limit=134217728');
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA query_only=ON');
    db.setAuthorizer(authorize);
    const catalog = () => db.prepare(`
      SELECT type, name FROM main.sqlite_schema
      WHERE type IN ('table','view') AND name NOT GLOB 'sqlite_*'
      ORDER BY type, name COLLATE NOCASE
    `).all();
    function schema(name) {
      const object = db.prepare("SELECT sql,type FROM main.sqlite_schema WHERE name=? AND type IN ('table','view')").get(name);
      if (!object) throw new Error('Object no longer exists. Press R to refresh.');
      const columns = db.prepare('SELECT * FROM pragma_table_xinfo(?) WHERE hidden != 1').all(name);
      const foreign = db.prepare('SELECT * FROM pragma_foreign_key_list(?)').all(name);
      const indexes = db.prepare('SELECT * FROM pragma_index_list(?)').all(name).map(index => ({
        ...index, columns:db.prepare('SELECT name FROM pragma_index_info(?)').all(index.name).map(c=>c.name),
      }));
      const ddl = db.prepare("SELECT sql FROM main.sqlite_schema WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL").all(name);
      return {...object,columns,foreign,indexes,ddl:ddl.map(r=>r.sql)};
    }
    function browse({name,offset=0,filter='',sort}) {
      if (!Number.isSafeInteger(offset) || offset<0) throw new Error('Invalid offset');
      const info = schema(name);
      const cols = info.columns.map(c=>quote(c.name));
      if (sort && !cols[sort.column]) throw new Error('Unknown sort column');
      const order = sort ? ' ORDER BY '+(sort.column+1)+(sort.desc ? ' DESC' : ' ASC') : '';
      const params = filter ? [{':term':filter}] : [];
      const terms = cols.map(col => "(typeof("+col+") != 'blob' AND instr(lower(CAST("+col+" AS TEXT)),lower(:term)))");
      const from = ' FROM main.'+quote(name)+(filter ? ' WHERE '+terms.join(' OR ') : '');
      const count = db.prepare('SELECT count(*) AS n'+from).get(...params).n;
      const start = Math.min(offset,Math.max(0,Math.floor((count-1)/PAGE)*PAGE));
      const stmt = db.prepare('SELECT *'+from+order+' LIMIT '+(PAGE+1)+' OFFSET '+start);
      return {...read(stmt,params,PAGE),info,count,offset:start,pageSize:PAGE};
    }
    // Resolve a relationship with the original SQLite storage types. A
    // shorthand REFERENCES parent uses the parent's PK in declared order.
    function related({foreign,columns,row,id}) {
      const keys=foreign.filter(link=>link.id===id).sort((a,b)=>a.seq-b.seq);
      const parent=db.prepare("SELECT name FROM main.sqlite_schema WHERE type='table' AND name=? COLLATE NOCASE")
        .get(keys[0].table);
      if (!parent) throw new Error('Referenced table is missing.');
      const info=schema(parent.name);
      const pk=info.columns.filter(c=>c.pk).sort((a,b)=>a.pk-b.pk);
      const clauses=[], params=[];
      for (const link of keys) {
        const target=link.to ?? pk[link.seq]?.name;
        const cell=row[columns.findIndex(c=>c.name.toLowerCase()===link.from.toLowerCase())];
        if (!target || !cell || cell.cut || cell.kind==='null')
          throw new Error('The foreign key is null, incomplete or clipped.');
        clauses.push(quote(target)+' = ?');
        params.push(cell.kind==='integer' ? BigInt(cell.text) : cell.kind==='real' ? Number(cell.text) :
          cell.kind==='blob' ? Buffer.from(cell.text,'hex') : cell.text);
      }
      const stmt=db.prepare('SELECT * FROM main.'+quote(parent.name)+' WHERE '+clauses.join(' AND ')+' LIMIT 1');
      const result=read(stmt,params,1);
      if (!result.rows.length) throw new Error('No matching parent record.');
      return {...result,info,name:parent.name,row:0};
    }
    function query({text,plan=false}) {
      if (!text?.trim() || text.includes('\0') || text.length>16384) throw new Error('Enter one SQL query, up to 16,384 characters.');
      const source = (plan ? 'EXPLAIN QUERY PLAN ' : '')+text;
      const stmt = db.prepare(source);
      // sourceSQL ends where SQLite stopped parsing. Do not split on
      // semicolons inside strings, quoted identifiers or comments.
      const tail = source.slice(stmt.sourceSQL.length);
      if (tail.replace(/--[^\n]*|\/\*[^]*?\*\//g,'').replace(/[;\s]/g,''))
        throw new Error('Run one statement at a time.');
      return read(stmt,[],MAX_RESULTS);
    }
    return {catalog,schema,browse,related,query,close:()=>db.close()};
  } catch (error) { db.close(); throw error; }
}

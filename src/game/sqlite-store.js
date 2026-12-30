// Optional host persistence. No SQLite import in the game loop or web client.
import {DatabaseSync} from 'node:sqlite';
import {copy} from './game-data.js';

const format=1,application=0x54414647; // TAFG
const limit=8*1024*1024;
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const schema=`CREATE TABLE taf_game_store (
  namespace TEXT NOT NULL,
  name TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  value BLOB NOT NULL CHECK (length(value) BETWEEN 1 AND ${limit}),
  PRIMARY KEY (namespace,name)
) STRICT, WITHOUT ROWID`;

function checkName(key) {
  if (typeof key!=='string' || !/^[a-zA-Z0-9_.:/-]{1,128}$/.test(key))
    throw TypeError('Invalid SQLite game key or namespace');
}

function decode(row) {
  if (!row) return null;
  try {
    const {version,value}=row;
    if (Number.isSafeInteger(version) && version>0 && value instanceof Uint8Array) {
      const raw=decoder.decode(value);
      const data=copy(JSON.parse(raw),limit,32);
      // Our own encoding is canonical. Reject ambiguous JSON (e.g. duplicate
      // keys), lossy parses and incompatible encodings before replacing a row.
      if (JSON.stringify(data)===raw) return Object.freeze({version,value:data});
    }
  } catch { /* Don't include potentially private JSON in diagnostics. */ }
  throw Error('Invalid SQLite game record');
}

export function openGameStore(path,{namespace='default',busyMs=150}={}) {
  checkName(namespace);
  if (typeof path!=='string' || !path || path.includes('\0')) throw TypeError('Invalid SQLite game path');
  if (!Number.isSafeInteger(busyMs) || busyMs<0 || busyMs>5000) throw RangeError('Invalid SQLite busy timeout');
  const db=new DatabaseSync(path,{timeout:busyMs,allowExtension:false});
  let closed=false;
  function transaction(begin,body) {
    db.exec(begin);
    try {
      const result=body();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      // A COMMIT that hit a busy reader can leave the transaction open.
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=EXTRA');
    const app=db.prepare('PRAGMA application_id');
    const version=db.prepare('PRAGMA user_version');
    const objects=db.prepare("SELECT sql FROM main.sqlite_schema WHERE name NOT GLOB 'sqlite_*' LIMIT 2");
    function inspect(initialize=false) {
      const id=app.get().application_id,revision=version.get().user_version;
      const rows=objects.all();
      if (initialize && id===0 && revision===0 && !rows.length) {
        db.exec(schema);
        db.exec(`PRAGMA application_id=${application}; PRAGMA user_version=${format}`);
      } else if (id!==application || revision!==format || rows.length!==1 || rows[0].sql!==schema) {
        throw Error('Incompatible SQLite game store');
      }
    }
    transaction('BEGIN IMMEDIATE',()=>inspect(true));

    const read=db.prepare(`SELECT version,CASE WHEN length(value)<=${limit} THEN value END AS value
      FROM taf_game_store WHERE namespace=? AND name=?`);
    const insert=db.prepare('INSERT INTO taf_game_store(namespace,name,version,value) VALUES(?,?,1,?)');
    const update=db.prepare(`UPDATE taf_game_store SET version=version+1,value=?
      WHERE namespace=? AND name=? AND version=?`);
    function current(key) {
      inspect();
      return decode(read.get(namespace,key));
    }
    function active(key) {
      if (closed) throw Error('SQLite game store closed');
      checkName(key);
    }
    function load(key) {
      active(key);
      return transaction('BEGIN',()=>current(key));
    }
    function commit(key,expectedVersion,value) {
      active(key);
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion<0 || expectedVersion>=Number.MAX_SAFE_INTEGER)
        throw RangeError('Invalid SQLite game version');
      const bytes=encoder.encode(JSON.stringify(copy(value,limit,32)));
      // Reserve the writer before reading. Validate the previous generation
      // under the same lock so a damaged save can never look like a new game.
      return transaction('BEGIN IMMEDIATE',()=>{
        const prior=current(key);
        if ((prior?.version??0)!==expectedVersion) return false;
        const result=prior ? update.run(bytes,namespace,key,expectedVersion) : insert.run(namespace,key,bytes);
        if (result.changes!==1) throw Error('SQLite game store write failed');
        return true;
      });
    }
    function close() {
      if (!closed) { db.close(); closed=true; }
    }
    return Object.freeze({load,commit,close});
  } catch (error) {
    db.close();
    throw error;
  }
}

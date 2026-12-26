// The only code that writes history.db. One writer is open at a time, and the
// hub holds a separate lock on the folder while a writer is replaced.
import { join } from 'node:path';

const sqlite = await import('node:sqlite').catch(() => null);
export const available = !!sqlite;

const schema = `
  CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS results(id INTEGER PRIMARY KEY, name TEXT NOT NULL, at INTEGER NOT NULL,
    status TEXT NOT NULL, ms INTEGER NOT NULL, detail TEXT NOT NULL) STRICT;
  CREATE INDEX IF NOT EXISTS results_name ON results(name, at);
  CREATE TABLE IF NOT EXISTS incidents(id INTEGER PRIMARY KEY, name TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER,
    detail TEXT NOT NULL, ack TEXT, ack_at INTEGER, cause TEXT NOT NULL DEFAULT '') STRICT;
  CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, incident INTEGER NOT NULL, at INTEGER NOT NULL,
    who TEXT NOT NULL, text TEXT NOT NULL) STRICT;`;
// Release 1.1 adds this table. Release 1.0 ignores it, so going back is safe.
const summaries = `CREATE TABLE IF NOT EXISTS hours(name TEXT NOT NULL, hour INTEGER NOT NULL, total INTEGER NOT NULL,
  good INTEGER NOT NULL, PRIMARY KEY(name, hour)) STRICT;`;
const byHour = `SELECT name, at/3600000 hour, count(*) total, sum(status <> 'down') good FROM results`;
const DAY = 86400000, KEEP = 7*DAY;

export const historyReleases = {
  '1.0':{title:'Seven days of results'},
  '1.1':{title:'Adds 90 days of hourly uptime', hours:true},
  broken:{title:'Deliberately broken: cannot read its own data', broken:true},
};

/** Held for the life of the hub. The system drops it if the process dies. */
export function lockFolder(dir) {
  const db = new sqlite.DatabaseSync(join(dir,'lock.db'));
  try { db.exec('PRAGMA busy_timeout=1500; BEGIN EXCLUSIVE'); }
  catch { db.close(); throw Error('Lookout is already running in this folder'); }
  return () => db.close();
}

export function openHistory(dir, release) {
  const about = Object.hasOwn(historyReleases,release) && historyReleases[release];
  if (!about) throw Error('Unknown history release');
  const db = new sqlite.DatabaseSync(join(dir,'history.db'));
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=1000');
    db.exec(schema);
  } catch (error) { db.close(); throw error; }
  const cache = new Map();
  const sql = text => cache.get(text) ?? cache.set(text,db.prepare(text)).get(text);
  function together(action) {
    db.exec('BEGIN IMMEDIATE');
    try { const value = action(); db.exec('COMMIT'); return value; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  let pruned = 0;
  const get = key => sql('SELECT value FROM meta WHERE key=?').get(key)?.value;
  const set = (key, value) => sql('INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,value);
  const share = row => row?.total ? row.good/row.total : null;

  return {
    release, get, set,
    record(rows) {
      together(() => {
        for (const r of rows) {
          sql('INSERT INTO results(name,at,status,ms,detail) VALUES(?,?,?,?,?)').run(r.id,r.at,r.status,r.ms,r.detail);
          if (about.hours) sql(`INSERT INTO hours VALUES(?,?,1,?) ON CONFLICT(name,hour)
            DO UPDATE SET total=total+1, good=good+excluded.good`).run(r.id,Math.floor(r.at/3600000),Number(r.status !== 'down'));
        }
        const at = rows[0]?.at ?? 0;
        if (at-pruned > 3600000) {
          pruned = at;
          sql('DELETE FROM results WHERE at<?').run(at-KEEP);
          if (about.hours) sql('DELETE FROM hours WHERE hour<?').run(Math.floor((at-90*DAY)/3600000));
        }
      });
    },
    recent:(name, count) => sql('SELECT at,status,ms,detail FROM results WHERE name=? ORDER BY at DESC, id DESC LIMIT ?').all(name,count).reverse(),
    uptime:(name, now) => share(sql("SELECT count(*) total, sum(status <> 'down') good FROM results WHERE name=? AND at>=?").get(name,now-DAY)),
    longUptime:name => about.hours ? share(sql('SELECT sum(total) total, sum(good) good FROM hours WHERE name=?').get(name)) : null,
    start:(name, at, detail) => Number(sql('INSERT INTO incidents(name,started,detail) VALUES(?,?,?)').run(name,at,detail).lastInsertRowid),
    end:(id, at) => { sql('UPDATE incidents SET ended=? WHERE id=? AND ended IS NULL').run(at,id); },
    acknowledge:(id, who, at) => sql('UPDATE incidents SET ack=?, ack_at=? WHERE id=? AND ack IS NULL').run(who,at,id).changes > 0,
    cause:(id, text) => { sql('UPDATE incidents SET cause=? WHERE id=?').run(text,id); },
    note:(id, who, at, text) => { sql('INSERT INTO notes(incident,at,who,text) VALUES(?,?,?,?)').run(id,at,who,text); },
    notes:id => sql('SELECT at,who,text FROM notes WHERE incident=? ORDER BY id').all(id),
    incident:id => sql('SELECT * FROM incidents WHERE id=?').get(id),
    openIncident:name => sql('SELECT * FROM incidents WHERE name=? AND ended IS NULL ORDER BY id DESC LIMIT 1').get(name),
    lastIncident:name => sql('SELECT * FROM incidents WHERE name=? ORDER BY id DESC LIMIT 1').get(name),
    incidents:() => sql('SELECT * FROM incidents ORDER BY ended IS NOT NULL, id DESC LIMIT 200').all(),

    // Everything below serves a change of writer.
    receipt() {
      const r = sql(`SELECT (SELECT coalesce(max(id),0) FROM results) r, (SELECT count(*) FROM incidents) i,
        (SELECT coalesce(max(id),0) FROM notes) n, (SELECT count(*) FROM incidents WHERE ack IS NOT NULL) a`).get();
      return ['r'+r.r,'i'+r.i,'n'+r.n,'a'+r.a].join('-');
    },
    checkpoint() {
      if (db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy) throw Error('History is busy');
      return this.receipt();
    },
    healthy() {
      if (about.broken) db.prepare('SELECT shift FROM night_shift').get();
      // The read behind release 1.1's backfill, plus one incident lookup.
      db.prepare(byHour + ' GROUP BY name, hour LIMIT 1').get();
      db.prepare('SELECT i.id, n.text FROM incidents i LEFT JOIN notes n ON n.incident=i.id LIMIT 1').get();
      return true;
    },
    // Record the chosen release together with anything it adds. Hours seen
    // while 1.0 was running are rebuilt from the results it kept.
    select() {
      together(() => {
        if (about.hours) {
          db.exec(summaries);
          // Pruning can leave part of the oldest hour, so the fuller count wins.
          db.exec(`INSERT INTO hours ${byHour} WHERE true GROUP BY name, at/3600000 ON CONFLICT(name,hour)
            DO UPDATE SET total=excluded.total, good=excluded.good WHERE excluded.total>hours.total`);
        }
        set('release:history',release);
      });
      return true;
    },
    close() { db.close(); },
  };
}

export function selectedRelease(dir) {
  const db = new sqlite.DatabaseSync(join(dir,'history.db'));
  try {
    db.exec(schema);
    const value = db.prepare("SELECT value FROM meta WHERE key='release:history'").get()?.value;
    return Object.hasOwn(historyReleases,value ?? '') && !historyReleases[value].broken ? value : '1.0';
  } finally { db.close(); }
}

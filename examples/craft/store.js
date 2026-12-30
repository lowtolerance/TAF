// Host-side adapter. The simulation and renderer have no SQLite dependency.
import { DatabaseSync } from 'node:sqlite';

const APP_ID = 0x54414643; // TAFC
// Bump this when generated terrain changes, even if the SQL schema stays put.
// A sparse edit only has meaning relative to the original generated block.
const VERSION = 1;

function transaction(db, begin, body) {
  db.exec(begin);
  try {
    const result = body();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    // Some I/O errors already roll back the transaction.
    if (db.isTransaction !== false) db.exec('ROLLBACK');
    throw error;
  }
}

function initialize(db, seed) {
  const app = db.prepare('PRAGMA application_id').get().application_id;
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (!app && !version && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
    db.exec(`
      PRAGMA application_id = ${APP_ID};
      PRAGMA user_version = ${VERSION};
      CREATE TABLE world (
        slot INTEGER PRIMARY KEY CHECK (slot=1),
        seed INTEGER NOT NULL,
        revision INTEGER NOT NULL CHECK (revision>=0)
      ) STRICT;
      CREATE TABLE profiles (
        id TEXT PRIMARY KEY, inventory TEXT NOT NULL, player TEXT NOT NULL
      ) STRICT;
      CREATE TABLE edits (
        x INTEGER CHECK (x BETWEEN -33554432 AND 33554431),
        y INTEGER CHECK (y BETWEEN 1 AND 47),
        z INTEGER CHECK (z BETWEEN -33554432 AND 33554431),
        block INTEGER NOT NULL CHECK (block=0 OR block BETWEEN 2 AND 8),
        PRIMARY KEY (x,y,z)
      ) STRICT, WITHOUT ROWID;
    `);
    db.prepare('INSERT INTO world VALUES (1,?,0)').run(seed);
  } else if (app !== APP_ID || version !== VERSION) {
    throw Error('Unrecognized or unsupported TAF-Craft save version');
  }
  return readRevision(db, seed);
}

function readRevision(db, seed) {
  const world = db.prepare('SELECT seed, revision FROM world WHERE slot=1').get();
  if (!world || !Number.isSafeInteger(world.revision)) throw Error('Invalid TAF-Craft world metadata');
  if (world.seed !== seed) throw Error('TAF-Craft save belongs to a different seed');
  return world.revision;
}

export function openStore(path, seed = 1701) {
  if (typeof path !== 'string' || !path) throw TypeError('Expected a save path');
  if (!Number.isSafeInteger(seed)) throw TypeError('Expected an integer world seed');
  const db = new DatabaseSync(path, {timeout:250});
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL');
    let revision = transaction(db, 'BEGIN IMMEDIATE', () => initialize(db, seed));
    const blocks = db.prepare('SELECT x,y,z,block FROM edits ORDER BY x,y,z');
    const users = db.prepare('SELECT id,inventory,player FROM profiles ORDER BY id');
    const advance = db.prepare('UPDATE world SET revision=revision+1 WHERE slot=1 AND seed=? AND revision=?');
    const profile = db.prepare(`INSERT INTO profiles VALUES (?,?,?)
      ON CONFLICT(id) DO UPDATE SET inventory=excluded.inventory, player=excluded.player`);
    const put = db.prepare(`INSERT INTO edits VALUES (?,?,?,?)
      ON CONFLICT(x,y,z) DO UPDATE SET block=excluded.block`);
    const remove = db.prepare('DELETE FROM edits WHERE x=? AND y=? AND z=?');

    function load() {
      // Profiles, edits and the write token must describe one snapshot.
      const snapshot = transaction(db, 'BEGIN', () => ({
        revision:readRevision(db, seed),
        edits:blocks.all().map(({x,y,z,block}) => [x,y,z,block]),
        profiles:users.all().map(({id,inventory,player}) =>
          ({id,inventory:JSON.parse(inventory),player:JSON.parse(player)})),
      }));
      revision = snapshot.revision;
      return {edits:snapshot.edits,profiles:snapshot.profiles};
    }

    function commit({id, inventory, player, edit}) {
      transaction(db, 'BEGIN IMMEDIATE', () => {
        if (advance.run(seed, revision).changes !== 1)
          throw Error('TAF-Craft save changed in another process. Reopen the world.');
        profile.run(id, JSON.stringify(inventory), JSON.stringify(player));
        if (edit) {
          const [x,y,z,block] = edit;
          // AIR (0) is a mined hole. Only null removes a generated override.
          if (block === null) remove.run(x,y,z);
          else put.run(x,y,z,block);
        }
      });
      revision++;
    }

    return {seed,load,commit,close() { if (db.isOpen) db.close(); }};
  } catch (error) {
    db.close();
    throw error;
  }
}

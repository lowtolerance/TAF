import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { csv, display } from '../../src/sqlite/format.js';

const sqlite = await import('node:sqlite').catch(()=>null);
const available = !!sqlite?.DatabaseSync.prototype.setAuthorizer;
const {openDatabase} = available ? await import('../../src/sqlite/database.js') : {};
const check = (name,fn) => test(name,{skip:available ? false : 'Requires node:sqlite authorization support'},fn);
function sample(t) {
  const db=openDatabase();
  t.after(()=>db.close());
  return db;
}

check('browsing, filtering and ordering span the whole table before pagination',t=>{
  const db=sample(t);
  assert.equal(db.catalog().filter(o=>o.type==='table').length,6);
  assert.equal(db.catalog().filter(o=>o.type==='view').length,2);
  const first=db.browse({name:'albums'});
  assert.equal(first.offset,0);
  assert.equal(first.rows.length,50);
  assert.equal(first.count,72);
  assert.equal(first.more,true);
  assert.equal(first.info.foreign.length,2);
  assert.ok(first.info.indexes.some(index=>index.columns.join(',')==='artist_id,year'));
  assert.ok(first.info.ddl.join('').includes('albums_by_artist'));
  const last=db.browse({name:'albums',offset:50});
  assert.equal(last.rows.length,22);
  assert.equal(last.more,false);
  const newest=db.browse({name:'albums',sort:{column:0,desc:true}});
  assert.equal(newest.rows[0][0].text,'72');
  const matches=db.browse({name:'albums',filter:'sprING thEoRy'});
  assert.equal(matches.rows.length,1);
  assert.equal(matches.rows[0][0].text,'72');
  assert.equal(db.browse({name:'albums',filter:'%'}).count,0);
  assert.equal(db.browse({name:'album_catalog',filter:'Vale'}).count,6);
  assert.equal(db.browse({name:'playlist_tracks'}).count,90);
});

check('read-only files keep exact data, unusual identifiers, empty schemas and binary values',t=>{
  const dir=mkdtempSync(join(tmpdir(),'taf-file-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'music.db');
  assert.throws(()=>openDatabase({file}));
  assert.equal(existsSync(file),false);
  const source=new sqlite.DatabaseSync(file);
  source.exec(`
    CREATE TABLE "a""b" ("q""uote" TEXT, val INTEGER, raw BLOB, missing);
    INSERT INTO "a""b" VALUES ('100%_done',9223372036854775807,X'00ff12',NULL);
    CREATE TABLE empty (x TEXT, y INTEGER GENERATED ALWAYS AS (length(x)));
  `);
  source.close();
  const bytes=readFileSync(file);
  const db=openDatabase({file});
  try {
    const page=db.browse({name:'a"b',filter:'%_do'});
    assert.equal(page.columns[0].name,'q"uote');
    assert.deepEqual(page.rows[0].map(display),['100%_done','9223372036854775807','BLOB · 3 B','NULL']);
    assert.equal(page.rows[0][2].text,'00ff12');
    assert.equal(db.browse({name:'a"b',filter:"' OR 1=1 --"}).count,0);
    assert.equal(db.browse({name:'empty'}).columns.length,2);
    assert.throws(()=>db.query({text:'DELETE FROM "a""b"'}));
    assert.throws(()=>db.browse({name:'empty"; DROP TABLE empty; --'}));
    assert.throws(()=>db.query({text:'PRAGMA query_only=OFF'}));
  } finally { db.close(); }
  assert.deepEqual(readFileSync(file),bytes);
  if (sqlite.DatabaseSync.prototype.deserialize) {
    const snapshot=openDatabase({bytes});
    try { assert.equal(snapshot.browse({name:'a"b'}).count,1); }
    finally { snapshot.close(); }
    assert.throws(()=>openDatabase({bytes:Buffer.from('bad file')}));
  }
});

check('the database authorizer denies writes, connection changes and extension loads',t=>{
  const db=sample(t);
  for (const text of ['DELETE FROM albums RETURNING id','WITH t AS (SELECT 1) UPDATE tracks SET title=NULL',
    'DROP TABLE artists','CREATE TEMP TABLE t(x)','PRAGMA query_only=OFF','PRAGMA writable_schema=ON',
    "ATTACH ':memory:' AS outside","SELECT load_extension('missing')",'BEGIN','VACUUM',
    'SELECT 1; DROP TABLE albums','SELECT 1; SELECT 2','SELECT 1\0; DELETE FROM albums'])
    assert.throws(()=>db.query({text}),Error,text);
  assert.equal(db.query({text:'SELECT count(*) FROM albums'}).rows[0][0].text,'72');
  assert.ok(db.query({text:"SELECT ';' AS s; -- comment\n /* trailing */"}).rows.length);
});

check('query results preserve aliases and empty headers, limit rows, and explain index usage',t=>{
  const db=sample(t);
  const result=db.query({text:'SELECT 1 AS val, 2 AS val, NULL, 4.2'});
  assert.deepEqual(result.columns.slice(0,2).map(c=>c.name),['val','val']);
  assert.deepEqual(result.rows[0].map(c=>c.kind),['integer','integer','null','real']);
  const empty=db.query({text:'SELECT * FROM albums WHERE 0'});
  assert.equal(empty.columns.length,9);
  assert.equal(empty.rows.length,0);
  const many=db.query({text:'SELECT * FROM tracks'});
  assert.equal(many.rows.length,500);
  assert.ok(many.more);
  const plan=db.query({text:"SELECT * FROM albums WHERE genre='Jazz'",plan:true});
  assert.match(plan.rows[0].at(-1).text,/albums_by_genre/);
});

check('CSV preserves quotes, line breaks and types, neutralizes formulas and rejects clipped fields',t=>{
  const db=sample(t);
  const rows=db.query({text:`SELECT 'a,"b"' AS label, '=3+5' AS formula, NULL AS n, '' AS blank,
    X'00ff' AS data, -2 AS num, 'a'||char(10)||'b' AS notes`});
  assert.equal(csv(rows),`"label","formula","n","blank","data","num","notes"\r\n"a,""b""","'=3+5",,"","X'00ff'",-2,"a\nb"\r\n`);
  assert.throws(()=>csv(db.query({text:'SELECT zeroblob(3000)'})),/clipped/);
});

check('following a composite foreign key uses the declared parent key order and exact values',t=>{
  const dir=mkdtempSync(join(tmpdir(),'taf-keys-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'graph.db');
  const db=new sqlite.DatabaseSync(file);
  db.exec(`
    CREATE TABLE parent (x TEXT, y INTEGER, PRIMARY KEY(y,x)) WITHOUT ROWID;
    CREATE TABLE child (a INTEGER, b TEXT, FOREIGN KEY(a,b) REFERENCES parent);
    INSERT INTO parent VALUES('beta',9007199254740993);
    INSERT INTO child VALUES(9007199254740993,'beta'),(NULL,NULL);
  `);
  db.close();
  const graph=openDatabase({file});
  try {
    const {info,rows,columns}=graph.browse({name:'child'});
    const follow=row=>graph.related({foreign:info.foreign,columns,id:0,row});
    const related=follow(rows[0]);
    assert.equal(related.name,'parent');
    assert.equal(related.rows[0][1].text,'9007199254740993');
    assert.throws(()=>follow(rows[1]),/null/);
  } finally { graph.close(); }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TerminalSession } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import sqlite from '@lowtolerance/taf/sqlite';
import { connect } from '../../src/sqlite/client.js';

const available=!!(await import('node:sqlite').catch(()=>null))?.DatabaseSync.prototype.setAuthorizer;
const check=(title,run)=>test(title,{timeout:15000,skip:!available},run);

async function visit(keys,{cols=118,rows=30,services={}}={}) {
  const transport=new MemoryTransport({cells:true,cols,rows,capacity:100});
  const session=new TerminalSession(transport);
  try {
    const done=runApp(session,sqlite,services);
    for (const key of keys) {
      if (typeof key==='object') session.post(key);
      else if (key.startsWith('^')) transport.send({name:key[1],ctrl:true});
      else transport.send(key.length===1 ? {name:'char',ch:key} : {name:key});
    }
    await done;
    return transport.take().map(frame=>frame.ch.join(''));
  } finally { session.close(); }
}

check('TAF navigates records, links, tables, schema and a filtered CSV page',async()=>{
  let saved;
  const frames=await visit(['enter','1','escape','escape',']','[','tab','down','enter','s','b',
    '/','V','a','l','e','enter','x','escape','escape'],{
    services:{download:(filename,content)=>{saved={filename,content};}},
  });
  assert.ok(frames.some(f=>f.includes('Linked record · artists') && f.includes('Mira Vale')));
  assert.ok(frames.some(f=>f.includes('Row 51 / 72')));
  assert.ok(frames.some(f=>f.includes('INDEXES') && f.includes('DEFINITION')));
  assert.equal(saved.filename,'artists.csv');
  assert.match(saved.content,/Mira Vale/);
  assert.doesNotMatch(saved.content,/Westbound/);
});

check('SQL editor runs pasted text, charts signed values, recovers after an error and recalls history',async()=>{
  const paste=text=>({name:'paste',text});
  const frames=await visit(['q','^u',paste("SELECT 'A' AS code, -2 AS net UNION ALL SELECT 'B', 8"),
    'f5','f8','escape','f4','^u',paste('DROP TABLE albums'),'f5','f7','enter','f5','f6','escape','escape']);
  assert.ok(frames.some(f=>f.includes('Chart · net') && f.includes('▄')));
  assert.ok(frames.some(f=>f.includes('Read-only connection')));
  assert.ok(frames.some(f=>f.includes('Query history')));
  assert.ok(frames.some(f=>f.includes('PLAN') && f.includes('SCAN CONSTANT ROW')));
});

check('compact layout keeps the object list, SQL and keyboard commands usable',async()=>{
  const frames=await visit(['tab','down','enter','q','f2','escape'],{cols:40,rows:15});
  assert.ok(frames.some(f=>f.includes('TABLES')));
  assert.ok(frames.some(f=>f.includes('Mira Vale')));
  assert.ok(frames.some(f=>f.includes('Run') && f.includes('Plan')));
});

check('a timed out recursive query cannot trap the app or poison a future query',async t=>{
  const handle=connect({},undefined,2000);
  t.after(()=>handle.close());
  await handle.request('catalog');
  const sql='WITH RECURSIVE t(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM t) SELECT MAX(n) FROM t';
  await assert.rejects(handle.request('query',{text:sql}),/timed out/);
  const result=await handle.request('query',{text:'SELECT 42'});
  assert.equal(result.result.rows[0][0].text,'42');
});

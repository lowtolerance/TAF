import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSettings,sqliteSettings} from '@lowtolerance/taf/settings';

const scope = {app:'example.mail',tenant:'test',user:'caller'};
function check(host) {
  const handle = host.open(scope), peer = host.open(scope);
  assert.equal(handle.update(1,()=>({text:'one'})),1);
  for (const change of [{tenant:'other'},{user:'other'},{app:'other'},{kind:'data'}])
    assert.equal(host.open({...scope,...change}).read().revision,0);
  assert.throws(()=>handle.update(2,data=>{data.text='oops'; throw Error('failed');}),/failed/);
  assert.equal(peer.read().data.text,'one');
  assert.throws(()=>handle.update(2,()=>{
    peer.update(1,()=>42);
    return 'stale';
  }),/conflict/);
  assert.throws(()=>handle.update(2,()=>null,{expectedRevision:1}),/conflict/);
  assert.equal(handle.update(2,(data,prior)=>({prior,data}),{expectedRevision:2}),3);
  assert.throws(()=>handle.update(1,()=>null),/downgrade/);
  assert.deepEqual(peer.read(),{schema:2,revision:3,data:{prior:1,data:42}});
}

test('memory scopes, migration failure and competing writes',()=>check(createSettings()));
test('durable storage supports the same operations and survives reopen',async t=>{
  const {DatabaseSync} = await import('node:sqlite').catch(e=>{
    if (e.code!=='ERR_UNKNOWN_BUILTIN_MODULE') throw e;
    return {};
  });
  if (!DatabaseSync) return t.skip('Node requires --experimental-sqlite');
  const dir = mkdtempSync(join(tmpdir(),'taf-scope-'));
  const file = join(dir,'data.db');
  let db = new DatabaseSync(file);
  try {
    check(createSettings({adapter:sqliteSettings(db)}));
    db.close();
    db = new DatabaseSync(file);
    assert.equal(createSettings({adapter:sqliteSettings(db)}).open(scope).read().revision,3);
  } finally { db.close(); rmSync(dir,{recursive:true,force:true}); }
});
test('quota, invalid values, cancellation and getters cannot commit',()=>{
  const ctl = new AbortController(), host = createSettings({maxBytes:128});
  const h = host.open({...scope,signal:ctl.signal});
  let called = false;
  for (const value of ['界'.repeat(64),undefined,NaN,new Date(),[,,],()=>{},
      {get secret(){called=true;}}])
    assert.throws(()=>h.update(1,()=>value));
  assert.throws(()=>h.update(1,async()=>true),/synchronous/);
  assert.equal(called,false);
  assert.throws(()=>h.update(1,()=>{ctl.abort();return true;}),/abort/i);
  assert.throws(()=>h.read(),/abort/i);
  assert.equal(host.open(scope).read().revision,0);
});

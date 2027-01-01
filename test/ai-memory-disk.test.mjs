import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setImmediate as turn} from 'node:timers/promises';
import {createInvocation} from '@lowtolerance/taf/host';
import {createAI} from '@lowtolerance/taf/ai';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {createSettings, sqliteSettings} from '@lowtolerance/taf/settings';

async function sqlite() {
  const {DatabaseSync} = await import('node:sqlite').catch(error => {
    if (error.code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error;
    return {};
  });
  return DatabaseSync;
}

test('SQLite recalls completed turns across processes and keeps deletions separate from settings', async t => {
  const DatabaseSync = await sqlite();
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const dir = mkdtempSync(join(tmpdir(), 'taf-ai-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const file = join(dir, 'caller.db');
  const identity = {tenant:'test', app:'example.mail', user:'caller'};
  const scope = {...identity, signal:new AbortController().signal};
  const db = new DatabaseSync(file);
  let id;
  try {
    const adapter = sqliteSettings(db);
    createSettings({adapter}).open(scope).update(1, () => ({theme:'amber'}));
    const memory = createMemoryStore({adapter}).open(scope);
    id = memory.remember('Prefer short replies');
    const ai = createAI({enabled:true, memory, provider:async function*() {
      yield 'Good';
      yield ' morning';
    }});
    await ai.complete([{role:'user', content:'Hello'}]);
  } finally {
    db.close();
  }

  // Run a fresh host with no access to any in-process cache.
  const child = `
    import assert from 'node:assert/strict';
    import {DatabaseSync} from 'node:sqlite';
    import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
    import {sqliteSettings} from '@lowtolerance/taf/settings';
    const [file, principal, id] = process.argv.slice(1);
    const db = new DatabaseSync(file);
    try {
      const store = createMemoryStore({adapter:sqliteSettings(db)});
      const memory = store.open({...JSON.parse(principal), signal:new AbortController().signal});
      const {messages, notes} = memory.read();
      assert.deepEqual(messages, [
        {role:'user', content:'Hello'},
        {role:'assistant', content:'Good morning'}
      ]);
      assert.deepEqual(notes.map(note => note.text), ['Prefer short replies']);
      assert.equal(memory.forget(Number(id)), true);
    } finally {
      db.close();
    }
  `;
  const flags = process.execArgv.filter(arg => arg === '--experimental-sqlite');
  execFileSync(process.execPath, [...flags, '--input-type=module', '-e', child, file,
    JSON.stringify(identity), String(id)], {timeout:20000, windowsHide:true, stdio:'pipe'});

  for (const turns of [1, 0]) {
    const reopened = new DatabaseSync(file);
    try {
      const adapter = sqliteSettings(reopened);
      const memory = createMemoryStore({adapter}).open(scope);
      const {messages, notes} = memory.read();
      assert.deepEqual(notes, []);
      assert.equal(messages.length, turns * 2);
      assert.deepEqual(createSettings({adapter}).open(scope).read().data, {theme:'amber'});
      if (turns) memory.clear();
    } finally {
      reopened.close();
    }
  }
});

test('200 interleaved callers keep distinct histories across clear and reopen',async t=>{
  const DatabaseSync = await sqlite();
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const dir = mkdtempSync(join(tmpdir(),'taf-ai-many-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,'callers.db');
  // Reuse each user ID for every combination of two tenants and five apps.
  const ids = Array.from({length:200},(_,i)=>({
    tenant:'tenant'+(i%2),app:'app'+(i%5),user:'user'+Math.floor(i/10),generation:1
  }));
  const db = new DatabaseSync(file);
  try {
    const store = createMemoryStore({adapter:sqliteSettings(db)});
    const callers = ids.map((id,i)=>{
      const session = createInvocation(id);
      const memory = store.open(session.identity);
      memory.remember('note-'+i);
      const ai = createAI({memory,enabled:true,provider:async function*(messages){
        assert.ok(messages.at(-1).content.includes('"note-'+i+'"'));
        await turn();
        yield 'caller-'+i;
      }});
      return {session,memory,ai};
    });
    for (let j=0;j<9;j++) {
      await Promise.all(callers.map(async({ai},i)=>{
        const reply = await ai.complete([{role:'user',content:'input-'+i+'-'+j}]);
        assert.equal(reply,'caller-'+i);
      }));
    }
    callers.forEach(({memory,session},i)=>{
      if (i%4 === 0) memory.clear();
      session.dispose();
    });
  } finally {
    db.close();
  }
  const next = new DatabaseSync(file);
  try {
    const reopened = createMemoryStore({adapter:sqliteSettings(next)});
    for (const [i,id] of ids.entries()) {
      const session = createInvocation({...id,generation:2});
      const {notes,messages} = reopened.open(session.identity).read();
      const expected = Array.from({length:7},(_,j)=>['input-'+i+'-'+(j+2),'caller-'+i]).flat();
      assert.deepEqual(notes.map(n=>n.text),i%4 ? ['note-'+i] : []);
      assert.deepEqual(messages.map(m=>m.content),i%4 ? expected : []);
      session.dispose();
    }
  } finally {
    next.close();
  }
});

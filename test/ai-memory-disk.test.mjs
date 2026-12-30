import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAI} from '@lowtolerance/taf/ai';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {createSettings, sqliteSettings} from '@lowtolerance/taf/settings';

test('SQLite recalls completed turns across processes and keeps deletions separate from settings', async t => {
  const {DatabaseSync} = await import('node:sqlite').catch(error => {
    if (error.code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error;
    return {};
  });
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

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createStoryWorld} from '@lowtolerance/taf/ai/world';
import {createInvocation} from '@lowtolerance/taf/host';
import {createSettings,sqliteSettings} from '@lowtolerance/taf/settings';

const {DatabaseSync} = await import('node:sqlite').catch(error=>{
  if (error.code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error;
  return {};
});
const config = {
  id:'shoals',seed:41,
  characters:[{id:'kit',name:'Kit',personality:'Careful and quiet',goal:'Mark the shoals',greeting:'Mind the tide.'}],
  quests:[{id:'lights',title:'Lantern watch',objective:'Relight the shore lamps',required:2,reward:8}],
  events:[
    {id:'mist',title:'Mist',description:'Fog hides the rocks.',quest:'lights',bonus:3},
    {id:'calm',title:'Clear sky',description:'The headland is visible.',quest:'lights',bonus:1}
  ]
};
const principal = {tenant:'delta',app:'beacons',user:'sailor',generation:1};
function databasePath(t) {
  const dir = mkdtempSync(join(tmpdir(),'taf-story-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,'world.db');
}

test('a new process resumes a private quest and advances the shared world without changing settings',async t=>{
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const file = databasePath(t);
  const first = new DatabaseSync(file);
  const host = createInvocation(principal);
  let saved;
  try {
    const adapter = sqliteSettings(first);
    createSettings({adapter}).open(host.identity).update(1,()=>({theme:'moss'}));
    const world = createStoryWorld({...config,adapter});
    const player = world.open(host.identity);
    await player.talk('kit','How is the weather?');
    const {quest} = await player.offer('kit');
    player.accept(quest.id);
    saved = world.director(host.identity).progress(quest.id,quest.template,'west');
    assert.equal(saved.quest.progress,1);
    assert.equal(saved.quest.status,'active');
  } finally {
    host.dispose();
    first.close();
  }

  // Reconstruct from the database, with no access to in-process game state.
  const child = `
    import {readFileSync} from 'node:fs';
    import {DatabaseSync} from 'node:sqlite';
    import {createStoryWorld} from '@lowtolerance/taf/ai/world';
    import {createInvocation} from '@lowtolerance/taf/host';
    import {sqliteSettings} from '@lowtolerance/taf/settings';
    const {principal,config,file} = JSON.parse(readFileSync(0,'utf8'));
    const host = createInvocation({...principal,generation:2});
    const db = new DatabaseSync(file);
    try {
      const world = createStoryWorld({...config,adapter:sqliteSettings(db)});
      const player = world.open(host.identity);
      const director = world.director(host.identity);
      const before = player.read();
      const {id,template} = before.quest;
      director.progress(id,template,'east');
      player.turnIn(id);
      await director.advance();
      process.stdout.write(JSON.stringify({before,after:player.read()}));
    } finally {
      host.dispose();
      db.close();
    }
  `;
  const flags = process.execArgv.filter(arg=>arg==='--experimental-sqlite');
  const {before,after} = JSON.parse(execFileSync(process.execPath,
    [...flags,'--input-type=module','-e',child],{
      input:JSON.stringify({principal,config,file}),encoding:'utf8',timeout:20000,windowsHide:true
    }));
  assert.deepEqual(before,saved);
  assert.equal(after.day,saved.day+1);
  assert.equal(after.quest,null);
  assert.equal(after.credits,saved.credits+saved.quest.reward);
  assert.equal(after.completed,saved.completed+1);
  assert.ok(after.characters[0].trust>saved.characters[0].trust);

  const next = new DatabaseSync(file);
  const returning = createInvocation({...principal,generation:3});
  const guest = createInvocation({...principal,user:'visitor'});
  try {
    const adapter = sqliteSettings(next);
    const world = createStoryWorld({...config,adapter});
    assert.deepEqual(world.open(returning.identity).read(),after);
    const other = world.open(guest.identity).read();
    assert.deepEqual(other.event,after.event);
    assert.deepEqual(other.recent,after.recent);
    assert.equal(other.quest,null);
    assert.equal(other.completed,0);
    assert.equal(other.credits,0);
    assert.ok(other.characters[0].trust<after.characters[0].trust);
    assert.deepEqual(createSettings({adapter}).open(returning.identity).read().data,{theme:'moss'});
  } finally {
    returning.dispose();
    guest.dispose();
    next.close();
  }
});

test('overlapping turn-ins through independent SQLite connections pay exactly once',async t=>{
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const file = databasePath(t);
  const first = new DatabaseSync(file);
  const second = new DatabaseSync(file);
  const host = createInvocation(principal);
  const peer = createInvocation({...principal,generation:2});
  try {
    const adapter = sqliteSettings(first);
    let overlap;
    // Give the peer the commit slot after the first reader has calculated
    // its reward, but before the original compare-and-swap reaches SQLite.
    const a = createStoryWorld({...config,adapter:{
      load:adapter.load,
      save(...args) {
        const race = overlap;
        overlap = undefined;
        race?.();
        return adapter.save(...args);
      }
    }});
    const b = createStoryWorld({...config,adapter:sqliteSettings(second)});
    const player = a.open(host.identity);
    const other = b.open(peer.identity);
    const {quest} = await player.offer('kit');
    player.accept(quest.id);
    const director = a.director(host.identity);
    for (let i=0;i<quest.required;i++) director.progress(quest.id,quest.template,'lamp'+i);
    const ready = other.read();
    assert.equal(ready.quest.status,'ready');
    let winner;
    overlap = ()=>{winner=other.turnIn(quest.id);};
    assert.throws(()=>player.turnIn(quest.id));
    assert.equal(winner.quest,null);
    assert.equal(winner.credits,ready.credits+ready.quest.reward);
    assert.equal(winner.completed,ready.completed+1);
    assert.deepEqual(player.read(),winner);
    assert.throws(()=>other.turnIn(quest.id));
    assert.deepEqual(other.read(),winner);
  } finally {
    host.dispose();
    peer.dispose();
    first.close();
    second.close();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { logbook } from '../../examples/logbook/app.js';

function start(t,options) {
  const link = new MemoryTransport({cells:true, capacity:64, ...options});
  const session = new TerminalSession(link);
  const result = runApp(session,logbook);
  t.after(() => session.close());
  function send(...keys) {
    for (const k of keys) link.send(typeof k === 'object' ? k :
      [...k].length === 1 ? {name:'char',ch:k} : {name:k});
  }
  async function frame() {
    for (let i=0; i<64; i++) {
      await new Promise(resolve => setImmediate(resolve));
      if (session.reading && !session.queue.length) break;
    }
    assert.ok(session.reading && !session.queue.length, "Session did not return to input");
    const last = link.take().at(-1);
    return {...last,text:last.ch.join('')};
  }
  return {result,send,link,frame};
}

const save = {name:'s',ctrl:true};
test('create a station with validation, undo and a resize below minimum, then return to the table', async t => {
  const {result,send,link,frame} = start(t,{cols:56,rows:17});
  send('n',save);
  const empty = await frame();
  assert.match(empty.text,/Enter a station name/);
  assert.match(empty.text,/Tab move.*Esc back/);
  send('L','a','b','tab','5',save);
  assert.match((await frame()).text,/Use 87.5 to 108.0/);
  send('backspace','9','1','.','7','tab',' ','tab','A','enter','B');
  const before = await frame();
  assert.equal(before.cursor.visible,true);
  link.resize(20,8);
  assert.match((await frame()).text,/Resize to/);
  link.resize(80,25);
  const after = await frame();
  assert.equal(after.cursor.visible,true);
  assert.match(after.text,/Lab/);
  send({name:'z',ctrl:true},'C','f2',save);
  const home = await frame();
  assert.match(home.text,/AMBER/);
  assert.match(home.text,/Lab/);
  send('escape');
  const records = await result;
  assert.equal(records.length,8);
  assert.deepEqual(records.at(-1),{number:8,name:'Lab',mhz:91.7,notes:'A\nC',favorite:true});
});

test('edits and confirmed removal use the source row after sorting by frequency', async t => {
  const {result,send,frame} = start(t);
  send('right','right',' ','home','enter','!','enter');
  const home = await frame();
  assert.match(home.text,/Arcade roof!/);
  send('d');
  assert.match((await frame()).text,/Delete Arcade roof!\?/);
  send('escape','d','tab','enter','escape');
  const rows = await result;
  assert.equal(rows.length,6);
  assert.equal(rows[0].name,'Low tide');
  assert.equal(rows.some(r => r.number === 4),false);
});

test('lost connections discard drafts without changing other callers or themes', async t => {
  const a = start(t), b = start(t);
  a.send('f2','enter','!');
  assert.match((await a.frame()).text,/Low tide!/);
  a.link.close();
  await assert.rejects(a.result,Disconnected);
  const other = await b.frame();
  assert.match(other.text,/OCEAN/);
  assert.doesNotMatch(other.text,/Low tide!/);
  b.send('escape');
  assert.equal((await b.result)[0].name,'Low tide');
});

test('the same form accepts Ctrl+S and decoded accent characters in byte sessions', async t => {
  for (const name of ['modern','ansi']) {
    const caps = makeCaps(name);
    const {result,link} = start(t,{cells:false,caps});
    link.send(caps.encode('nCafé\t99.8\t\tfirst\rsecond\x13\x1b'));
    const records = await result;
    assert.equal(records.at(-1).name,'Café');
    assert.equal(records.at(-1).notes,'first\nsecond');
    assert.ok(Buffer.concat(link.take()).includes(caps.encode('Café')));
  }
});

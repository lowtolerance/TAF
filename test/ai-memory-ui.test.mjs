import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createAI} from '@lowtolerance/taf/ai';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {Assistant} from '@lowtolerance/taf/ai/ui';
import {memorySettings} from '@lowtolerance/taf/settings';
import {createView} from '@lowtolerance/taf/ui';
import {jsx} from '@lowtolerance/taf/jsx-runtime';
import {Screen} from '@lowtolerance/taf/term/screen';

function fixture(t,cols=40,rows=14) {
  const store = createMemoryStore({adapter:memorySettings()});
  const screen = new Screen(cols,rows);
  const view = createView();
  t.after(()=>view.dispose());
  let ai;
  function draw() {
    screen.clear();
    view.draw(screen,jsx(Assistant,{ai}));
    return screen.ch.join('');
  }
  function launch(user,provider) {
    const lease = new AbortController();
    const memory = store.open({tenant:'board',app:'help',user,signal:lease.signal});
    ai = createAI({enabled:true,memory,provider});
    draw();
    return {memory,lease};
  }
  async function type(text) {
    for (const ch of text) {
      await view.dispatch({name:'char',ch});
      draw();
    }
  }
  async function enter(text) {
    await type(text);
    await view.dispatch({name:'enter'});
    await turn();
    return draw();
  }
  return {screen,draw,launch,type,enter};
}

for (const [cols,rows] of [[40,14],[80,25]]) {
  test('ANSI chat restores only completed turns and manages notes locally at '+cols,async t=>{
    const {screen,draw,launch,enter} = fixture(t,cols,rows);
    const calls = [];
    async function* provider(messages) {
      calls.push(messages);
      yield 'Copper';
    }
    launch('caller',provider);
    assert.match(draw(),/Memory on/);
    await enter('color');
    const {memory} = launch('caller',provider);
    assert.match(draw(),/You> color.*AI> Copper/);
    await enter('again');
    assert.deepEqual(calls[1].map(m=>m.content),['color','Copper','again']);
    await enter('/remember amber');
    const [{id}] = memory.read().notes;
    assert.match(await enter('/memory'),new RegExp('Private notes.*#'+id+' amber'));
    assert.ok([...screen.fg].every(n=>n>=-1 && n<=15));
    assert.match(await enter('/chat'),/You> again/);
    await enter('/remembr private');
    await enter('/forget '+id);
    assert.equal(memory.read().notes.length,1);
    await enter('/cancel');
    assert.equal(memory.read().notes.length,1);
    await enter('/forget '+id);
    await enter('/confirm');
    assert.equal(memory.read().notes.length,0);
    await enter('/remember green');
    await enter('/clear');
    memory.remember('concurrent edit');
    assert.match(await enter('/confirm'),/Memory error/);
    assert.equal(memory.read().notes.length,2);
    assert.match(await enter('/clear'),/confirm/);
    assert.doesNotMatch(await enter('/confirm'),/Copper|amber|green/);
    assert.equal(memory.read().messages.length,0);
    assert.equal(memory.read().notes.length,0);
    assert.equal(calls.length,2);
    await enter('//help');
    assert.deepEqual(calls[2],[{role:'user',content:'/help'}]);
  });
}

test('AI replacement resets drafts and pending deletion. Revocation drops an active reply.',async t=>{
  const {draw,launch,type,enter} = fixture(t);
  let active;
  async function* waiting(messages,{signal}) {
    active = signal;
    yield 'private reply';
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  }
  launch('one',waiting);
  await enter('/clear');
  await type('private draft');
  const {memory,lease} = launch('two',waiting);
  memory.remember('second');
  assert.doesNotMatch(draw(),/private|confirm/);
  assert.match(await enter('/confirm'),/Unknown command/);
  assert.equal(memory.read().notes.length,1);
  assert.match(await enter('start'),/private reply/);
  lease.abort();
  await turn();
  assert.equal(active.aborted,true);
  assert.match(draw(),/Session ended/);
  assert.doesNotMatch(draw(),/private|start/);
  launch('two',waiting);
  assert.doesNotMatch(draw(),/private|start/);
});

test('local note review paginates and filters terminal controls',async t=>{
  const {launch,enter} = fixture(t);
  const {memory} = launch('one',async function*(){ assert.fail(); });
  memory.remember('A'.repeat(440)+'final\x1b');
  const first = await enter('/memory');
  assert.match(first,/1\/2/);
  assert.doesNotMatch(first,/final/);
  assert.match(await enter('/memory 2'),/2\/2.*final\?/);
});

test('a full notebook offers a way to make space locally',async t=>{
  const {launch,enter} = fixture(t);
  const {memory} = launch('one',async function*(){ assert.fail(); });
  for (let i=0; i<16; i++) memory.remember('entry '+i);
  assert.match(await enter('/remember new'),/Notes full.*\/forget/);
  await enter('/forget 1');
  await enter('/confirm');
  assert.match(await enter('/remember new'),/Saved note/);
  assert.equal(memory.read().notes.at(-1).text,'new');
});

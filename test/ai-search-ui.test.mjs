import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {SearchBox} from '@lowtolerance/taf/ai/search-ui';
import {createView} from '@lowtolerance/taf/ui';
import {jsx} from '@lowtolerance/taf/jsx-runtime';
import {Screen} from '@lowtolerance/taf/term/screen';

const hit = (id=0) => ({app:'Mail',id:String(id),kind:'message',title:'Topic '+id,
  snippet:'Excerpt '+id,score:1});
const page = (hits=[hit()],mode='hybrid') => ({mode,hits});

function fixture(t,{query,resolve=hit=>hit,cols=40,rows=14}) {
  const view = createView(), screen = new Screen(cols,rows);
  const lease = new AbortController();
  let search = {signal:lease.signal,query,resolve};
  const opened = [];
  function draw(next=search) {
    search = next;
    screen.clear();
    view.draw(screen,jsx(SearchBox,{search,onSelect:item=>{opened.push(item);}}));
    return screen.ch.join('');
  }
  async function key(name,ch) {
    await view.dispatch({name,ch});
    await tick();
    return draw();
  }
  async function submit(text) {
    for (const ch of text) await key('char',ch);
    return key('enter');
  }
  t.after(()=>view.dispose());
  draw();
  return {screen,view,lease,draw,key,submit,opened};
}

for (const [cols,rows] of [[40,14],[80,25]]) {
  test('search navigation, selection and ANSI 16 at '+cols+'x'+rows,async t=>{
    const hits = Array.from({length:10},(_,i)=>hit(i));
    const {screen,submit,opened,key} = fixture(t,{cols,rows,query:async text=>{
      assert.equal(text,'query');
      return page(hits);
    }});
    assert.match(await submit('query'),/Hybrid.*1 of 10.*> \[message\] Topic 0.*Mail.*Excerpt 0/);
    for (let i=1;i<9;i++) await key('down');
    assert.match(await key('down'),/10 of 10.*> \[message\] Topic 9.*Excerpt 9/);
    assert.ok([...screen.fg,...screen.bg].every(n=>n>=-1 && n<=15));
    assert.match(await key('up'),/9 of 10.*Excerpt 8/);
    await key('enter');
    assert.deepEqual(opened,[hits[8]]);
    assert.doesNotMatch(await key('escape'),/Topic|Excerpt/);
  });
}

test('local search states, errors and printable results do not echo untrusted controls',async t=>{
  const {key,submit} = fixture(t,{query:async text=>{
    if (text === 'a') return page([],'keyword');
    if (text === 'ab') throw new Error('sensitive internal error');
    return page([{...hit(),title:'\x1b[5m',snippet:'a\nb\u202e'}],'fallback');
  }});
  assert.match(await submit('a'),/Keyword.*No results/);
  const error = await submit('b');
  assert.match(error,/Search failed/);
  assert.doesNotMatch(error,/sensitive/);
  const frame = await submit('c');
  assert.match(frame,/Keyword fallback.*\?\[5m.*a b\?/);
  assert.match(frame,/^[ -~]+$/);
  assert.doesNotMatch(await key('backspace'),/fallback/);
});

test('cancelled or superseded requests cannot overwrite the next query',async t=>{
  const calls = [];
  const {submit,key,draw} = fixture(t,{query:(text,{signal})=>{
    const job = Promise.withResolvers();
    calls.push({signal,...job});
    return job.promise;
  }});
  assert.match(await submit('a'),/Searching.*Esc cancels/);
  assert.match(await key('escape'),/cancelled/);
  assert.equal(calls[0].signal.aborted,true);
  await submit('b');
  await submit('c');
  assert.equal(calls[1].signal.aborted,true);
  calls[2].resolve(page([hit(2)]));
  await tick();
  calls[1].reject(new Error('late'));
  calls[0].resolve(page([hit(0)]));
  await tick();
  assert.match(draw(),/Topic 2/);
  assert.doesNotMatch(draw(),/failed|Topic 0/);
});

test('permission withdrawal hides rows on redraw and prevents selection between frames',async t=>{
  let granted = true;
  const {draw,submit,key,opened,view} = fixture(t,{
    query:async()=>page(),resolve:hit=>granted ? hit : undefined
  });
  await submit('a');
  granted = false;
  const frame = await key('enter');
  assert.match(frame,/Results changed/);
  assert.deepEqual(opened,[]);
  granted = true;
  assert.match(await key('enter'),/Topic 0/);
  granted = false;
  assert.doesNotMatch(draw(),/Topic|Excerpt/);
  assert.doesNotMatch(JSON.stringify(view.describe()),/Topic|Excerpt/);
});

test('switching callers and revoking a session drop queries and abort pending work',async t=>{
  const pending = Promise.withResolvers();
  let first,second;
  const {draw,submit,view} = fixture(t,{query:(text,{signal})=>{first=signal;return pending.promise;}});
  await submit('private');
  const lease = new AbortController();
  draw({signal:lease.signal,query:(text,{signal})=>{second=signal;return pending.promise;},resolve:hit=>hit});
  assert.ok(first.aborted);
  assert.doesNotMatch(draw(),/private/);
  await submit('another');
  lease.abort();
  assert.ok(second.aborted);
  pending.resolve(page());
  await tick();
  assert.match(draw(),/Session ended/);
  assert.doesNotMatch(draw()+JSON.stringify(view.describe()),/private|another|Topic|Excerpt/);
});

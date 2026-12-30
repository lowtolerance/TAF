import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {createInvocation} from '@lowtolerance/taf/host';
import {createView} from '@lowtolerance/taf/ui';
import {jsx} from '@lowtolerance/taf/jsx-runtime';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createApprovalChannel, AgentAssistant} from '@lowtolerance/taf/ai/approval';

const request = {name:'color.set',effect:'write',description:'Set color',args:{theme:'amber'}};
const challenge = frame => frame.match(/Type (YES \d+) and Enter/)?.[1];

function fixture(t,cols=40,rows=14) {
  const approvals = createApprovalChannel();
  const view = createView({pointer:true});
  const screen = new Screen(cols,rows);
  t.after(()=>view.dispose());
  const calls = [];
  let ai = {available:true,async *stream(messages,{signal}) {
    calls.push(messages);
    yield 'private text';
    const approved = await approvals.approve(request,{signal});
    yield approved ? ' accepted' : ' declined';
  }};
  function draw(next=ai) {
    ai = next;
    screen.clear();
    view.draw(screen,jsx(AgentAssistant,{ai,approvals}));
    return screen.ch.join('');
  }
  async function key(name,ch) {
    await view.dispatch({name,ch});
    await turn();
    return draw();
  }
  async function type(value) {
    for (const ch of value) await key('char',ch);
  }
  function ask(value=request,signal=new AbortController().signal) {
    return approvals.approve(value,{signal});
  }
  draw();
  return {approvals,draw,view,screen,type,key,ask,calls};
}

for (const [cols,rows] of [[40,14],[80,25]]) {
  test('modal keeps chat mounted and requires explicit confirmation at '+cols,async t=>{
    const {draw,view,screen,type,key,calls} = fixture(t,cols,rows);
    await type('my request');
    const frame = await key('enter');
    assert.match(frame,/Tool approval.*color.set.*write.*Set color.*"theme" = "amber"/);
    assert.doesNotMatch(frame,/private text|my request|Ask AI/);
    assert.doesNotMatch(JSON.stringify(view.describe()),/private text|my request/);
    assert.ok([...screen.fg,...screen.bg].every(n=>n>=-1 && n<=15));
    assert.ok(challenge(frame));
    await type(challenge(frame));
    assert.match(draw(),/Tool approval/);
    assert.match(await key('enter'),/You> my request.*AI> private text accepted/);
    await type('again');
    await key('enter');
    assert.match(await key('escape'),/You> again.*AI> private text declined/);
    assert.equal(calls.length,2);
    assert.doesNotMatch(JSON.stringify(calls),/YES|approval/);
  });
}

test('blank Enter, replay, partial answers, extra text, and simultaneous requests fail closed',async t=>{
  const {ask,draw,type,key} = fixture(t);
  const first = ask();
  const old = challenge(draw());
  assert.equal(await ask(),false);
  await key('enter');
  assert.equal(await first,false);
  for (const text of [old,'YES','N']) {
    const next = ask();
    assert.notEqual(challenge(draw()),old);
    await type(text);
    if (text !== 'N') await key('enter');
    assert.equal(await next,false);
  }
  const extra = ask();
  await type(challenge(draw())+'!');
  await key('enter');
  assert.equal(await extra,false);
});

test('ASCII review escapes controls and UTF-16, requires every page and restarts after resize',async t=>{
  const {ask,draw,screen,type,key} = fixture(t);
  const long = {...request,args:{name:'\x1b\n\u202e🏡',body:'a'.repeat(700)+'end'}};
  const first = ask(long);
  const frame = draw();
  assert.ok(frame.includes('\\u001b\\n\\u202e\\ud83c\\udfe1'));
  assert.match(frame,/^[ -~]+$/);
  assert.equal(challenge(frame),undefined);
  await key('enter');
  assert.equal(await first,false);
  const next = ask(long);
  draw();
  assert.match(await key('right'),/Tool approval  2\//);
  screen.resize(42,14);
  assert.match(draw(),/Tool approval  1\//);
  let page = draw();
  for (let i=0;i<4 && !challenge(page);i++) page = await key('right');
  assert.match(page,/end"/);
  await type(challenge(page));
  await key('enter');
  assert.equal(await next,true);
});

test('revocation, caller changes, pending unmount, no host and insufficient space deny',async t=>{
  const {ask,draw,key,type,view,screen} = fixture(t);
  const controller = new AbortController();
  const pending = ask(request,controller.signal);
  await type(challenge(draw()));
  controller.abort();
  assert.equal(await pending,false);
  const second = ask();
  // The event still targets the old control until the next frame.
  await key('enter');
  assert.match(draw(),/Tool approval/);
  draw({available:true});
  assert.equal(await second,false);
  const tiny = ask();
  screen.resize(28,9);
  draw();
  assert.equal(await tiny,false);
  screen.resize(40,14);
  const last = ask();
  draw();
  view.dispose();
  assert.equal(await last,false);
  assert.equal(await ask(),false);
});

test('agent runs only a reviewed write and loses its pending modal on host disposal',async t=>{
  const {approvals,draw,type,key} = fixture(t);
  const session = createInvocation({tenant:'board',app:'help',user:'caller',generation:1});
  t.after(session.dispose);
  const effects = [];
  const ai = createAgent({
    enabled:true,identity:session.identity,authorize:()=>true,approve:approvals.approve,
    tools:[{name:request.name,description:request.description,effect:'write',
      parameters:{theme:'string'},execute:args=>{effects.push(args.theme);return 'updated';}}],
    async *provider(messages) {
      yield messages.at(-1).content==='change'
        ? JSON.stringify({tool:request.name,args:request.args})
        : JSON.stringify({answer:'Theme changed.'});
    }
  });
  draw(ai);
  await type('change');
  const page = await key('enter');
  assert.match(page,/color.set/);
  assert.deepEqual(effects,[]);
  await type(challenge(page));
  assert.match(await key('enter'),/Theme changed/);
  await type('change');
  await key('enter');
  assert.match(await key('escape'),/Tool denied/);
  await type('change');
  assert.match(await key('enter'),/Tool approval/);
  session.dispose();
  await turn();
  assert.match(draw(),/Session ended/);
  assert.deepEqual(effects,['amber']);
});

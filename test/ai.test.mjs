import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setImmediate as turn} from 'node:timers/promises';
import {createAI} from '@lowtolerance/taf/ai';
import {ollama,llamaCpp} from '@lowtolerance/taf/ai/local';
import {Assistant} from '@lowtolerance/taf/ai/ui';
import {createView} from '@lowtolerance/taf/ui';
import {jsx} from '@lowtolerance/taf/jsx-runtime';
import {Screen} from '@lowtolerance/taf/term/screen';

const input = [{role:'user',content:'hello'}];
test('disabled never invokes provider',async()=>{
  const ai = createAI({provider:()=>assert.fail()});
  assert.equal(ai.available,false);
  assert.equal(await ai.complete(input),'AI is off.');
});
test('limits, pre-abort and uncooperative providers',async()=>{
  const ai = createAI({enabled:true,timeoutMs:20,provider:async function*(){
    yield 'a';
    await new Promise(()=>{});
  }});
  await assert.rejects(ai.complete([]),RangeError);
  await assert.rejects(ai.complete(input,{signal:AbortSignal.abort()}),{name:'AbortError'});
  await assert.rejects(ai.complete(input),{name:'TimeoutError'});
  const big = createAI({enabled:true,provider:async function*(){ yield 'x'.repeat(8193); }});
  await assert.rejects(big.complete(input),RangeError);
});
for (const adapter of [ollama,llamaCpp]) test(adapter.name+' loopback framing',async t=>{
  const native = adapter === ollama;
  const record = native ? '{"message":{"content":"café"}}' : 'data: {"choices":[{"delta":{"content":"café"}}]}';
  const end = native ? '{"done":true}' : 'data: [DONE]';
  let mode = 'ok';
  const server = createServer(async(req,res)=>{
    let body = '';
    for await (const part of req) body += part;
    assert.deepEqual(JSON.parse(body),{messages:input,model:'test',stream:true});
    assert.equal(req.url,native ? '/api/chat' : '/v1/chat/completions');
    if (mode === 'http') return res.writeHead(503).end('private');
    if (mode === 'bad') return res.end('data: invalid\n');
    const bytes = Buffer.from(record+'\r\n\r\n');
    const pos = bytes.indexOf(195)+1;
    res.write(bytes.subarray(0,pos));
    await turn();
    res.end(Buffer.concat([bytes.subarray(pos),Buffer.from(mode==='ok'?end:'')]));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections();});
  const ai = createAI({enabled:true,provider:adapter({model:'test',port:server.address().port})});
  assert.equal(await ai.complete(input),'café');
  mode='short';
  await assert.rejects(ai.complete(input),/Incomplete/);
  mode='http';
  await assert.rejects(ai.complete(input),/HTTP 503/);
  mode='bad';
  await assert.rejects(ai.complete(input),/Malformed/);
});
for (const [cols,rows] of [[40,14],[80,25]]) test('chat '+cols,async t=>{
  const screen = new Screen(cols,rows);
  const view = createView();
  t.after(()=>view.dispose());
  const calls = [];
  let resume,active;
  const ai = createAI({enabled:true,provider:async function*(messages,{signal}){
    calls.push(messages);
    active = signal;
    yield 'first';
    await new Promise(resolve=>{resume=resolve;});
    yield ' last\x1b';
  }});
  function draw(){
    view.draw(screen,jsx(Assistant,{ai}));
    return screen.ch.join('');
  }
  async function ask(){
    draw();
    await view.dispatch({name:'char',ch:'x'});
    draw();
    await view.dispatch({name:'enter'});
    await turn();
    return draw();
  }
  assert.match(await ask(),/AI> first/);
  resume();
  await turn();
  assert.match(draw(),/first last\?/);
  assert.ok(Array.from(screen.fg).every(n=>n<16));
  await ask();
  assert.equal(calls[1].length,3);
  await view.dispatch({name:'escape'});
  await turn();
  assert.match(draw(),/Cancelled/);
  await ask();
  assert.equal(calls[2].length,3);
  view.draw(screen,jsx('text',{children:'done'}));
  assert.ok(active.aborted);
});

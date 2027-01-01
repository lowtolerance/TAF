import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {createAI} from '@lowtolerance/taf/ai';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {ollama,llamaCpp} from '@lowtolerance/taf/ai/local';

const question=[{role:'user',content:'Where is the desk?'}];
const plan='{"tool":"save","args":{}}';

for (const adapter of [ollama,llamaCpp]) {
  const native=adapter===ollama;
  const frame=(content,reason)=>native
    ? JSON.stringify({message:{content},done:!!reason,done_reason:reason})+'\n'
    : 'data: '+JSON.stringify({choices:[{delta:{content},finish_reason:reason}]})+'\n\n';
  const end=native?'{"done":true}':'data: [DONE]';
  const suffix=native?'':end;

  function fixture(t) {
    const host=createInvocation({tenant:'test',user:'visitor',app:'reader',generation:1});
    t.after(host.dispose);
    const memory=createMemoryStore().open(host.identity);
    const provider=adapter({model:'fixture'});
    const ai=createAI({enabled:true,provider,memory});
    const fetch=t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected request');});
    const send=body=>fetch.mock.mockImplementationOnce(async()=>new Response(body));
    return {ai,memory,identity:host.identity,provider,send,fetch};
  }

  test(adapter.name+' only saves a fully terminated turn, including after a length stop',async t=>{
    const {ai,memory,send}=fixture(t);
    send(frame('Near ')+frame('the door','length')+suffix);
    const stream=ai.stream(question);
    try {
      assert.deepEqual(await stream.next(),{done:false,value:'Near '});
      await assert.rejects(stream.next(),{code:'AI_TRUNCATED'});
    } finally { await stream.return(); }
    for (const [raw,code] of [
      [frame('Secret','length')+suffix,'AI_TRUNCATED'],
      [frame('Secret','content_filter')+suffix,'AI_STOPPED'],
      [frame('Secret'),'AI_INCOMPLETE'],
      [frame('Secret').replace('"content":','"content":"lost","content":')+end,'AI_MALFORMED'],
    ]) {
      send(raw);
      await assert.rejects(ai.complete(question),error=>error.code===code && !error.message.includes('Secret'));
    }
    assert.equal(memory.read().revision,0);
    send(frame('Lobby','stop')+suffix);
    assert.equal(await ai.complete(question),'Lobby');
    assert.deepEqual(memory.read().messages,[...question,{role:'assistant',content:'Lobby'}]);
    const meta=native?'':': keepalive\nid: 3\nretry: 5000\nevent: message\n';
    send(meta+frame('Desk')+end);
    assert.equal(await ai.complete(question),'Desk');
  });

  test(adapter.name+' refuses a complete tool decision followed by a length stop before approval',async t=>{
    const {identity,memory,provider,send,fetch}=fixture(t);
    const calls=[];
    const agent=createAgent({enabled:true,identity,memory,provider,
      authorize:()=>true,approve(){calls.push('approval');return true;},
      tools:[{name:'save',description:'Save note',effect:'write',parameters:{},
        execute(){calls.push('write');return 'ok';}}]});
    send(frame(plan)+frame('','length')+suffix);
    await assert.rejects(agent.complete(question),{code:'AI_TRUNCATED'});
    assert.deepEqual(calls,[]);
    assert.equal(fetch.mock.callCount(),1);
    assert.equal(memory.read().revision,0);
  });

  test(adapter.name+' bounds bytes across chunks and rejects malformed UTF-8',async t=>{
    const {ai,memory,send}=fixture(t);
    const bytes=Buffer.from(frame('private')+end);
    bytes[bytes.indexOf('private')]=0xff;
    send(bytes);
    await assert.rejects(ai.complete(question),{code:'AI_MALFORMED'});
    send(' '.repeat(65537)+'\n'+frame('ok')+end);
    await assert.rejects(ai.complete(question),{code:'AI_LIMIT'});
    // Each line fits the record limit. Multibyte whitespace keeps the
    // character count below 1 MiB while the wire bytes exceed that budget.
    let count=0,cancelled=false;
    const chunk=Buffer.from('\u3000'.repeat(4096)+'\n');
    send(new ReadableStream({
      pull(controller) {
        if (++count<=90) controller.enqueue(chunk);
        else {controller.enqueue(Buffer.from(frame('ok')+end));controller.close();}
      },
      cancel(){cancelled=true;}
    }));
    await assert.rejects(ai.complete(question),{code:'AI_LIMIT'});
    assert.equal(cancelled,true);
    assert.ok(count<90);
    assert.equal(memory.read().revision,0);
  });
}

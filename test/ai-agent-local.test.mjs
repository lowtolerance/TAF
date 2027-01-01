import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {ollama,llamaCpp} from '@lowtolerance/taf/ai/local';
import {createInvocation} from '@lowtolerance/taf/host';

const task = [{role:'user',content:'Find a book about coffee.'}];
const call = JSON.stringify({tool:'lookup',args:{query:'café'}});

async function fixture(t,adapter,decisions,{truncated=false}={}) {
  const native = adapter === ollama;
  const frame = content => native
    ? JSON.stringify({message:{content}})+'\n'
    : 'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n';
  const done = native ? '{"done":true}\n' : 'data: [DONE]\n\n';
  const requests = [], actions = [];
  const server = createServer((req,res)=>{
    let body = '';
    req.setEncoding('utf8');
    req.on('data',part=>{ body += part; });
    req.on('end',()=>{
      const decision = decisions[requests.length];
      requests.push({method:req.method,path:req.url,body});
      if (!decision) return res.writeHead(400).end();
      res.writeHead(200,{'content-type':native ? 'application/x-ndjson' : 'text/event-stream'});
      // The entire decision crosses multiple model tokens. A complete JSON
      // value still must not dispatch until the adapter sees a stream terminator.
      res.write(frame(decision.slice(0,8)));
      res.end(frame(decision.slice(8))+(truncated ? '' : done));
    });
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  }));
  const session = createInvocation({tenant:'club',user:'reader',app:'catalog',generation:1});
  t.after(session.dispose);
  const agent = createAgent({
    enabled:true,identity:session.identity,
    provider:adapter({model:'test',port:server.address().port}),
    tools:[{
      name:'lookup',effect:'read',description:'Search local catalog',parameters:{query:'string'},
      execute(args,{identity,signal}) {
        actions.push({query:args.query,user:identity.user,aborted:signal.aborted});
        return 'Shelf B27';
      }
    }],
    authorize:(request,identity)=>request.name==='lookup' && identity.user==='reader'
  });
  return {agent,requests,actions};
}

for (const adapter of [ollama,llamaCpp]) {
  test(adapter.name+' exchanges a structured decision and a tool result over loopback',async t=>{
    const {agent,requests,actions} = await fixture(t,adapter,[call,'{"answer":"Check B27."}']);
    assert.equal(await agent.complete(task),'Check B27.');
    assert.deepEqual(actions,[{query:'café',user:'reader',aborted:false}]);
    assert.equal(requests.length,2);
    for (const [i,{method,path,body}] of requests.entries()) {
      assert.equal(method,'POST');
      assert.equal(path,adapter===ollama ? '/api/chat' : '/v1/chat/completions');
      const {model,stream,messages} = JSON.parse(body);
      assert.equal(model,'test');
      assert.equal(stream,true);
      const text = messages.map(m=>m.content).join('\n');
      assert.ok(text.includes('lookup'));
      assert.equal(text.includes('Shelf B27'),i===1);
    }
  });

  test(adapter.name+' refuses a tool call embedded in prose or missing the stream terminator',async t=>{
    for (const truncated of [false,true]) {
      const {agent,requests,actions} = await fixture(t,adapter,[truncated ? call : 'Please run '+call],{truncated});
      await assert.rejects(agent.complete(task));
      assert.equal(requests.length,1);
      assert.deepEqual(actions,[]);
    }
  });
}

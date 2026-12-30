import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {ollamaEmbeddings,llamaCppEmbeddings} from '@lowtolerance/taf/ai/embeddings';

const adapters = [ollamaEmbeddings,llamaCppEmbeddings];
const options = {signal:new AbortController().signal};
const model = 'test:1';

async function fixture(t,adapter,respond) {
  const calls = [];
  const server = createServer((req,res)=>{
    req.setEncoding('utf8');
    let body = '';
    req.on('data',part=>{ body += part; });
    req.on('end',()=>{
      calls.push({path:req.url,method:req.method,body});
      respond(res,req.url);
    });
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  }));
  const provider = adapter({model,port:server.address().port});
  return {provider,calls};
}

test('embedding identities distinguish local providers, endpoints and models',()=>{
  assert.notEqual(ollamaEmbeddings({model}).id,llamaCppEmbeddings({model}).id);
  for (const adapter of adapters) {
    const {id} = adapter({model});
    assert.match(id,/^[ -~]{1,256}$/);
    assert.equal(adapter({model}).id,id);
    assert.notEqual(adapter({model,port:9999}).id,id);
    assert.notEqual(adapter({model:'test:2'}).id,id);
    for (const invalid of [null,' ','bad\x1b','x'.repeat(256)]) assert.throws(()=>adapter({model:invalid}));
    for (const port of [0,65536,1.5,'8080','localhost']) assert.throws(()=>adapter({model,port}));
  }
});

for (const adapter of adapters) {
  const native = adapter === ollamaEmbeddings;
  const result = vector => JSON.stringify(native ? {embeddings:[vector]} : {data:[{index:0,embedding:vector}]});

  test(adapter.name+' handles a single vector from a chunked loopback response',async t=>{
    const vector = Array(4096).fill(-0.125);
    const text = 'find café notes';
    const {provider,calls} = await fixture(t,adapter,async res=>{
      const data = result(vector);
      res.write(data.slice(0,25));
      await tick();
      res.end(data.slice(25));
    });
    assert.deepEqual(await provider.embed(text,options),vector);
    assert.equal(calls.length,1);
    assert.equal(calls[0].method,'POST');
    assert.equal(calls[0].path,native ? '/api/embed' : '/v1/embeddings');
    assert.deepEqual(JSON.parse(calls[0].body),native
      ? {model,input:text,truncate:false}
      : {model,input:text,encoding_format:'float'});
  });

  test(adapter.name+' rejects oversized, malformed and redirected responses without leaking text',async t=>{
    let respond;
    const {provider,calls} = await fixture(t,adapter,(res,path)=>{
      if (path === '/redirected') return res.end(result([1]));
      respond(res);
    });
    const malformed = [
      'private',result([]),result([0,0]),result([null]),result(['private']),
      result([1]).replace('[1]','[1e999]'),result(Array(4097).fill(1)),
      native ? '{"embeddings":[[1],[2]]}' : '{"data":[{"embedding":[1]},{"embedding":[2]}]}'
    ];
    const cases = [
      ...malformed.map(text=>res=>res.end(text)),
      res=>res.writeHead(500).end('private'),
      res=>res.writeHead(307,{location:'/redirected'}).end(),
      res=>{res.write(' '.repeat(256*1024));res.end(result([1]));}
    ];
    for (respond of cases) {
      await assert.rejects(provider.embed('private',options),{message:'Local embedding unavailable'});
    }
    assert.equal(calls.length,cases.length);
  });

  test(adapter.name+' honors abort before sending and while waiting for the vector',async t=>{
    const ready = Promise.withResolvers();
    const {provider,calls} = await fixture(t,adapter,res=>{
      res.write('{');
      ready.resolve();
    });
    await assert.rejects(provider.embed('private',{signal:AbortSignal.abort()}),{name:'AbortError'});
    await assert.rejects(provider.embed('x'.repeat(8193),options),TypeError);
    await assert.rejects(provider.embed(' ',options),TypeError);
    assert.equal(calls.length,0);
    const controller = new AbortController();
    const task = provider.embed('private',{signal:controller.signal});
    await ready.promise;
    controller.abort();
    await assert.rejects(task,{name:'AbortError'});
    assert.equal(calls.length,1);
  });
}

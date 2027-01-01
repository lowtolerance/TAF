import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createAI} from '@lowtolerance/taf/ai';
import {ollamaVision,llamaCppVision} from '@lowtolerance/taf/ai/vision-local';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';
const image = Buffer.from(png,'base64');
const messages = Object.freeze([
  Object.freeze({role:'system',content:'Answer briefly'}),
  Object.freeze({role:'user',content:'What color?'})
]);

async function fixture(t,adapter,respond) {
  const native=adapter===ollamaVision;
  const frame=(text,reason)=>native ?
    JSON.stringify({message:{content:text},done:!!reason,done_reason:reason})+'\r\n' :
    'data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:reason}]})+'\r\n\r\n';
  const end=native ? '{"done":true}' : 'data: [DONE]';
  const requests=[];
  const server=createServer(async(req,res)=>{
    let raw='';
    req.setEncoding('utf8');
    for await (const chunk of req) raw+=chunk;
    requests.push({method:req.method,url:req.url,body:JSON.parse(raw)});
    res.setHeader('Content-Type',native ? 'application/x-ndjson' : 'text/event-stream');
    await respond(res,frame,end,requests.length);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  }));
  const provider=adapter({model:'lens',port:server.address().port});
  return {native,requests,provider};
}

for (const adapter of [ollamaVision,llamaCppVision]) {
  test(adapter.name+' puts one PNG only on the final user turn, then sends text alone',async t=>{
    const {native,requests,provider}=await fixture(t,adapter,async(res,frame,end)=>{
      const first=Buffer.from(frame('blå'));
      const split=first.indexOf(0xc3)+1;
      res.write(first.subarray(0,split));
      await turn();
      res.write(first.subarray(split));
      res.end(frame(' sky')+end);
    });
    const input=[{...messages[0],images:['stale']},{role:'user',content:'Earlier',images:['private']},
      {role:'assistant',content:'OK'},messages[1]];
    const chunks=await Array.fromAsync(provider(input,{signal:new AbortController().signal,image}));
    assert.deepEqual(chunks,['blå',' sky']);
    const text=createAI({enabled:true,provider});
    assert.equal(await text.complete(messages),'blå sky');
    const path=native ? '/api/chat' : '/v1/chat/completions';
    const last=native ? {...messages[1],images:[png]} : {role:'user',content:[
      {type:'text',text:'What color?'},{type:'image_url',image_url:{url:'data:image/png;base64,'+png}}
    ]};
    assert.deepEqual(requests,[
      {method:'POST',url:path,body:{model:'lens',stream:true,messages:[
        messages[0],{role:'user',content:'Earlier'},input[2],last
      ]}},
      {method:'POST',url:path,body:{model:'lens',stream:true,messages}}
    ]);
    assert.equal(image.toString('base64'),png);
  });

  test(adapter.name+' rejects redirects, malformed and incomplete streams without exposing private data',async t=>{
    const {provider,requests}=await fixture(t,adapter,(res,frame,end,i)=>{
      if (i===1) return res.writeHead(307,{location:'/no-redirect'}).end();
      if (i===2) return res.writeHead(503).end('private');
      if (i===3) return res.end(frame('partial'));
      if (i===4) return res.end(frame('too short','length')+end);
      if (i===5) return res.end('private-invalid-data\n'+end);
      if (i===6) return res.end(frame('x'.repeat(8192))+frame('x')+end);
      if (i===7) return res.end(frame('x')+' '.repeat(65537)+'\n'+end);
      if (i===8) return res.end(frame('private').replace('"content":','"content":"bad","content":')+end);
      if (i===9) return res.end(frame('private').replace('"content":','"tool_calls":[{}],"content":')+end);
      res.end(' '.repeat(1023).concat('\n').repeat(1024)+frame('x')+end);
    });
    const ai=createAI({enabled:true,provider:(m,o)=>provider(m,{...o,image})});
    for (let i=1;i<=10;i++) {
      await assert.rejects(ai.complete(messages),{message:'Local vision unavailable'});
      assert.equal(requests.length,i);
    }
  });

  test(adapter.name+' skips disabled and invalid requests, stops a pending reply on abort',async t=>{
    const {provider,requests}=await fixture(t,adapter,(res,frame)=>res.write(frame('first')));
    assert.throws(()=>adapter({model:'x',port:0}),RangeError);
    assert.throws(()=>adapter({model:''}),TypeError);
    assert.equal(await createAI({provider}).complete(messages),'AI is off.');
    const {signal}=new AbortController();
    await assert.rejects(provider(messages,{signal:AbortSignal.abort(),image}).next(),{name:'AbortError'});
    await assert.rejects(provider([messages[0]],{signal,image}).next(),TypeError);
    await assert.rejects(provider(messages,{signal,image:'http://invalid/'}).next(),TypeError);
    assert.equal(requests.length,0);
    const controller=new AbortController();
    const stream=provider(messages,{signal:controller.signal,image});
    assert.equal((await stream.next()).value,'first');
    const pending=stream.next();
    controller.abort();
    await assert.rejects(pending,{name:'AbortError'});
    assert.equal(requests.length,1);
  });
}

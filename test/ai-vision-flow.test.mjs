import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {createInvocation} from '@lowtolerance/taf/host';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createVision} from '@lowtolerance/taf/ai/vision';
import {inspectImage} from '@lowtolerance/taf/ai/vision-image';
import {ollamaVision,llamaCppVision} from '@lowtolerance/taf/ai/vision-local';

async function desk(t,adapter,reply) {
  const host=createInvocation({tenant:'hiddenBoard',app:'hiddenApp',user:'hiddenCaller',generation:1});
  const grant=new AbortController();
  t.after(host.dispose);
  const requests=[];
  const native=adapter===ollamaVision;
  const server=createServer(async(req,res)=>{
    let body='';
    for await (const part of req) body+=part;
    requests.push(JSON.parse(body));
    const {answer,refs,hold,truncate,raw}=reply(requests.length);
    const text=raw ?? JSON.stringify({answer,refs});
    const frame=content=>native ? JSON.stringify({message:{content}})+'\n' :
      'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n';
    res.writeHead(200,{'Content-Type':native ? 'application/x-ndjson' : 'text/event-stream'});
    res.write(frame(text.slice(0,8)));
    if (hold) return hold(res);
    res.end(frame(text.slice(8))+(truncate ? '' : native ? '{"done":true}\n' : 'data: [DONE]\n\n'));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  }));
  const provider=adapter({model:'desk',port:server.address().port});
  const vision=createVision({enabled:true,identity:host.identity,grant:grant.signal,provider});
  return {vision,requests,grant,host,native};
}

for (const adapter of [ollamaVision,llamaCppVision]) {
  test(adapter.name+' sees only the exact reviewed image, current screen crop or document excerpts',async t=>{
    const replies=[
      {answer:'A red light.',refs:['IMG','L1']},
      {answer:'The ferry arrived.',refs:['R3']},
      {answer:'Pier six.',refs:['L9']}
    ];
    const {vision,requests,native}=await desk(t,adapter,n=>replies[n-1]);
    async function send(review) {
      const n=requests.length;
      await assert.rejects(vision.explain(review),{code:'VISION_CONFIRM'});
      assert.equal(requests.length,n);
      const result=await vision.explain(review,{confirm:true});
      assert.deepEqual(result,{mode:'generated',...replies[n]});
      assert.equal(requests.length,n+1);
      const {messages}=requests[n];
      assert.deepEqual(messages.map(m=>m.role),['system','user']);
      const content=messages[1].content;
      const prompt=typeof content==='string' ? content : content[0].text;
      const {kind,question,summary,evidence}=review;
      assert.deepEqual(JSON.parse(prompt),{kind,question,summary,evidence});
      return messages[1];
    }

    const rgba=Uint8Array.of(255,0,0,255,22,33,44,0);
    const photograph=vision.inspect({kind:'image',image:{width:2,height:1,rgba},text:'Beacon 41'},'Which beacon?');
    rgba.fill(255);
    const attachment=await send(photograph);
    const encoded=native ? attachment.images[0] : attachment.content[1].image_url.url.split(',')[1];
    const visible=inspectImage({width:2,height:1,rgba:Uint8Array.of(255,0,0,255,0,0,0,255)});
    assert.equal(encoded,Buffer.from(visible.png).toString('base64'));

    const frame=new Screen(40,14);
    frame.put(0,0,'offscreen');
    frame.put(0,2,'hiddenOldFrame');
    const previous=frame.snapshot();
    frame.put(0,2,'Ferry arrived. PIN 13579');
    frame.showCursor(20,2);
    const crop=vision.inspect({kind:'screen',frame,previous,
      region:{x:0,y:2,width:30,height:1},redact:[{x:19,y:2,width:5,height:1}]},'What changed?');
    frame.put(0,2,'unreviewedFrame');
    assert.deepEqual(crop.evidence,[{ref:'R3',text:'Ferry arrived. PIN #####',changed:true}]);
    const screen=await send(crop);
    assert.equal(typeof screen.content,'string');
    assert.doesNotMatch(JSON.stringify(requests[1]),/Beacon 41|Cursor|image_url|"images"/);

    const doc=vision.inspect({kind:'document',text:'Notice\n'.repeat(7)+'omittedLine\nPier six.'},'Which pier?');
    assert.equal(doc.evidence[0].ref,'L9');
    assert.equal(typeof (await send(doc)).content,'string');
    assert.doesNotMatch(JSON.stringify(requests[2]),/Beacon 41|Ferry arrived|image_url|"images"/);
    assert.doesNotMatch(JSON.stringify(requests),/hiddenBoard|hiddenCaller|hiddenApp|hiddenOldFrame|offscreen|13579|unreviewedFrame|omittedLine/);
  });

  test(adapter.name+' drops stale citations, interrupted answers and malformed model JSON',async t=>{
    const replies=[
      {answer:'Old dock',refs:['L2']},
      {answer:'Wrong source',refs:['L2']},
      {answer:'Incomplete',refs:['L1'],truncate:true},
      {raw:'{"answer":"Bad","answer":"Duplicate","refs":["L1"]}'}
    ];
    const {vision,requests}=await desk(t,adapter,n=>replies[n-1]);
    const first=vision.inspect({kind:'document',text:'Notice\nOld dock'});
    assert.equal((await vision.explain(first,{confirm:true})).mode,'generated');
    for (let i=1;i<replies.length;i++) {
      const next=vision.inspect({kind:'document',text:'New dock'});
      assert.deepEqual(await vision.explain(next,{confirm:true}),{
        mode:'fallback',answer:next.summary,refs:['L1']
      });
    }
    assert.equal(requests.length,replies.length);
    assert.doesNotMatch(JSON.stringify(requests.slice(1)),/Old dock/);
  });

  test(adapter.name+' closes in-flight HTTP on grant withdrawal and caller disposal',{timeout:30000},async t=>{
    for (const logout of [false,true]) {
      const {promise,resolve}=Promise.withResolvers();
      const {vision,requests,grant,host}=await desk(t,adapter,()=>({answer:'Late reply',refs:['L1'],hold:resolve}));
      const review=vision.inspect({kind:'document',text:'Notice'});
      const pending=vision.explain(review,{confirm:true});
      const response=await promise;
      const closed=once(response,'close',{signal:AbortSignal.timeout(10000)});
      if (logout) host.dispose(); else grant.abort();
      await assert.rejects(pending,{name:'AbortError'});
      await closed;
      assert.equal(vision.available,false);
      assert.equal(host.identity.signal.aborted,logout);
      assert.throws(()=>vision.inspect({kind:'document',text:'No further request'}),{name:'AbortError'});
      assert.equal(requests.length,1);
    }
  });
}

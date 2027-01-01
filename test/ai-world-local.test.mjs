import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {createInvocation} from '@lowtolerance/taf/host';
import {ollama,llamaCpp} from '@lowtolerance/taf/ai/local';
import {createStoryWorld} from '@lowtolerance/taf/ai/world';

function setting() {
  return {
    id:'signal',seed:41,
    characters:[
      {id:'linn',name:'Linn',personality:'Wary',goal:'Restore the lamps',greeting:'Watch the tide.'},
      {id:'teal',name:'Teal',personality:'Cheerful',goal:'Deliver the mail',greeting:'Any news?'}
    ],
    quests:[
      {id:'wick',title:'Gather wicks',objective:'Collect a wick',required:2,reward:8},
      {id:'post',title:'Sort letters',objective:'Stamp a letter',required:1,reward:4}
    ],
    events:[
      {id:'fog',title:'Thick fog',description:'The bank is hidden.',quest:'wick',bonus:3},
      {id:'ferry',title:'Ferry arrives',description:'Mail bags arrive.',quest:'post',bonus:1}
    ]
  };
}

function identity(t,user) {
  const host = createInvocation({tenant:'privateBoard',app:'privateDoor',user,generation:1});
  t.after(host.dispose);
  return host.identity;
}

async function fixture(t,adapter,respond,enabled=true) {
  const native = adapter===ollama;
  const frame = content => native
    ? JSON.stringify({message:{content}})+'\n'
    : 'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n';
  const end = native ? '{"done":true}\n' : 'data: [DONE]\n\n';
  const requests = [];
  const server = createServer((req,res)=>{
    let body = '';
    req.setEncoding('utf8');
    req.on('data',chunk=>{body+=chunk;});
    req.on('end',()=>{
      try {
        const {model,stream,messages} = JSON.parse(body);
        const prompt = JSON.parse(messages.at(-1).content);
        requests.push({body,model,stream,prompt,method:req.method,path:req.url});
        const {value,truncated,status} = respond(prompt,requests.length);
        if (status) return res.writeHead(status).end('private failure');
        const decision = JSON.stringify(value);
        res.writeHead(200,{'content-type':native ? 'application/x-ndjson' : 'text/event-stream'});
        res.write(frame(decision.slice(0,6)));
        res.end(frame(decision.slice(6))+(truncated ? '' : end));
      } catch {
        res.writeHead(400).end();
      }
    });
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  }));
  const provider = adapter({model:'story',port:server.address().port});
  return {requests,world:createStoryWorld({...setting(),enabled,provider})};
}

for (const adapter of [ollama,llamaCpp]) {
  test(adapter.name+' generates dialogue, a quest and a shared event without exposing another caller',async t=>{
    const {requests,world} = await fixture(t,adapter,({action,choices},index)=>{
      if (action==='talk') return {value:{line:index===1 ? 'Secret driftwood.' : 'Watch for sparks.'}};
      if (action==='offer') return {value:{quest:choices.at(-1),title:'A quiet errand'}};
      return {value:{event:choices.at(-1),description:'The beacon blinks twice.'}};
    });
    const alice = identity(t,'privateAlice'), bob = identity(t,'privateBob');
    const first = world.open(alice), second = world.open(bob);
    const note = 'Unrelated parcel';
    const spoken = await first.talk('linn',note);
    assert.equal(spoken.mode,'generated');
    assert.equal(spoken.characters.find(c=>c.id==='linn').lastLine,'Secret driftwood.');
    const reply = await second.talk('linn','Where is the fire?');
    assert.equal(reply.characters.find(c=>c.id==='linn').lastLine,'Watch for sparks.');
    const job = await second.offer('linn');
    assert.equal(job.mode,'generated');
    assert.equal(job.quest.status,'offered');
    assert.equal(job.quest.title,'A quiet errand');
    assert.equal(first.read().quest,null);
    const next = await world.director(bob).advance();
    assert.equal(next.event.mode,'generated');
    assert.equal(next.event.description,'The beacon blinks twice.');
    assert.equal(first.read().day,2);
    assert.deepEqual(first.read().event,next.event);
    assert.deepEqual(requests.map(r=>r.prompt.action),['talk','talk','offer','event']);
    assert.equal(job.quest.template,requests[2].prompt.choices.at(-1));
    assert.equal(next.event.id,requests[3].prompt.choices.at(-1));
    for (const {method,path,model,stream,body} of requests) {
      assert.equal(method,'POST');
      assert.equal(path,adapter===ollama ? '/api/chat' : '/v1/chat/completions');
      assert.equal(model,'story');
      assert.equal(stream,true);
      assert.doesNotMatch(body,/privateAlice|privateBob|privateBoard|privateDoor/);
    }
    assert.ok(requests[0].body.includes(note));
    for (const {body} of requests.slice(1)) assert.doesNotMatch(body,/Unrelated parcel|Secret driftwood/);
    assert.doesNotMatch(requests.at(-1).body,/Where is the fire|Watch for sparks|A quiet errand/);
  });

  test(adapter.name+' falls back after interrupted streams, invalid choices and HTTP failures',async t=>{
    const {requests,world} = await fixture(t,adapter,({action})=>{
      if (action==='talk') return {value:{line:'Never publish this.'},truncated:true};
      if (action==='offer') return {value:{quest:'unlisted',title:'Invented job'}};
      return {status:503};
    });
    const caller = identity(t,'privateAlice');
    const player = world.open(caller);
    const reply = await player.talk('linn','Any news?');
    assert.equal(reply.mode,'fallback');
    assert.doesNotMatch(JSON.stringify(reply),/Never publish this/);
    const job = await player.offer('linn');
    assert.equal(job.mode,'fallback');
    assert.ok(setting().quests.some(item=>item.id===job.quest.template));
    assert.notEqual(job.quest.title,'Invented job');
    const next = await world.director(caller).advance();
    assert.equal(next.day,2);
    assert.equal(next.event.mode,'fallback');
    assert.doesNotMatch(JSON.stringify(next),/private failure/);
    assert.deepEqual(requests.map(r=>r.prompt.action),['talk','offer','event']);
  });

  test(adapter.name+' receives no traffic when world AI is disabled',async t=>{
    const {requests,world} = await fixture(t,adapter,()=>({status:500}),false);
    const caller = identity(t,'privateAlice');
    const player = world.open(caller);
    assert.equal((await player.talk('linn')).mode,'offline');
    assert.equal((await player.offer('linn')).mode,'offline');
    assert.equal((await world.director(caller).advance()).event.mode,'offline');
    assert.equal(requests.length,0);
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {createAI} from '@lowtolerance/taf/ai';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {createSearchIndex} from '@lowtolerance/taf/ai/search';
import {createStoryWorld} from '@lowtolerance/taf/ai/world';
import {createVision} from '@lowtolerance/taf/ai/vision';
import {createCopilot} from '@lowtolerance/taf/ai/copilot';
import {createBoard} from '@lowtolerance/taf/ai/board';
import {createGuide} from '@lowtolerance/taf/ai/guide';
import {createAsk} from '@lowtolerance/taf/ai/ask';

const question=[{role:'user',content:'hello'}];
const doc={id:'ticket',title:'Seat',kind:'document',text:'Row seven.'};

function caller(t) {
  const host=createInvocation({tenant:'demo',user:'reader',app:'theater',generation:1});
  t.after(host.dispose);
  return host.identity;
}

test('disabled services do not resolve a lazy provider, including offline worlds and developer tools',async t=>{
  const identity=caller(t);
  const options={identity,enabled:false,get provider(){assert.fail('loaded disabled model');},
    items:[{id:'desk',kind:'help',title:'Help',summary:'See the desk.'}],authorize:()=>true,
    id:'port',seed:1,
    characters:[{id:'jay',name:'Jay',personality:'Kind',goal:'Find a boat.',greeting:'Hello.'}],
    quests:[{id:'map',title:'Map',objective:'Draw a map',required:1,reward:10}],
    events:[{id:'fog',title:'Fog',description:'Visibility drops.',quest:'map',bonus:1}]};
  for (const create of [createAI,createAgent]) {
    assert.equal(await create(options).complete(question),'AI is off.');
    assert.equal(create({get provider(){assert.fail('implicit off');}}).available,false);
  }
  const search=createSearchIndex(options);
  await search.writer(identity).put(doc);
  const {mode,hits}=await search.open(identity).query('Seat');
  assert.equal(mode,'keyword');
  assert.equal(hits[0].snippet,doc.text);
  assert.equal(createStoryWorld(options).open(identity).read().mode,'offline');
  for (const create of [createVision,createCopilot,createBoard,createGuide,createAsk]){
    const service=create(options);
    assert.equal(service.available,false,create.name);
    service.dispose?.();
  }
});

test('drained streams are not closed twice and cleanup cannot replace the original failure',async t=>{
  const memory=createMemoryStore().open(caller(t));
  let closes=0;
  const service=createAI({enabled:true,memory,provider:()=>{
    let sent=false;
    return {[Symbol.asyncIterator](){return this;},
      next(){if(sent)return {done:true};sent=true;return {done:false,value:'Hello'};},
      return(){closes++;throw Error('synchronous cleanup');}};
  }});
  assert.equal(await service.complete(question),'Hello');
  assert.equal(closes,0);
  assert.equal(memory.read().messages.length,2);
  const stream=service.stream(question);
  await stream.next();
  await stream.return();
  assert.equal(closes,1);
  const broken=createAI({enabled:true,memory,provider:()=>({
    [Symbol.asyncIterator](){return this;},
    next(){throw Error('primary failure');},
    return(){throw Error('synchronous cleanup');}
  })});
  await assert.rejects(broken.complete(question),/primary failure/);
  assert.equal(memory.read().messages.length,2);
});

test('Unicode across excerpt and embedding boundaries remains well formed within the original limits',async t=>{
  const identity=caller(t),parts=[];
  const index=createSearchIndex({enabled:true,provider:{id:'fixture',embed:async text=>{
    parts.push(text);return [1,0];
  }}});
  const writer=index.writer(identity),reader=index.open(identity);
  const row='seating '+'a'.repeat(191)+'🚀';
  await writer.put({...doc,text:row});
  const hit=(await reader.query('seating')).hits[0];
  assert.ok(hit.snippet.isWellFormed());
  assert.ok(hit.snippet.length<=204);
  // The 2048-unit passages overlap. Both cuts and both ends of the
  // abbreviated dense preview should avoid isolated surrogates.
  const text=Array(3800).fill('x');
  for(const i of [1791,2047,1792+1+94,3800-101]) text.splice(i,2,'\ud83d','\ude80');
  await writer.put({...doc,text:text.join('')});
  assert.ok((await reader.query('synonym')).hits[0].snippet.isWellFormed());
  assert.ok(parts.every(p=>p.isWellFormed() && p.length<=2053));
});

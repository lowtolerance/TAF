import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createInvocation} from '@lowtolerance/taf/host';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {createSearchIndex,searchTool} from '@lowtolerance/taf/ai/search';
import {corpusEmbeddings} from '@lowtolerance/taf/ai/embeddings';
import {createDemo} from '../examples/ai-search/app.js';

const session = (t,options={})=>{
  const host = createInvocation({tenant:'board',app:'docs',user:'alice',generation:1,...options});
  t.after(host.dispose);
  return host;
};
const doc = {id:'faq',kind:'document',title:'Login',text:'Reset your password'};
const embedding = {id:'test-v1',async embed(){return [3,4];}};

test('offline corpus retrieves six paraphrases with no shared terms, keyword mode stays independent',async t=>{
  const hybrid = await createDemo(), basic = await createDemo(false);
  t.after(hybrid.dispose);
  t.after(basic.dispose);
  for (const [query,id] of Object.entries({
    'lost credentials':'account',music:'fm',friends:'party',pictures:'gallery',letters:'mail',backups:'backup'
  })) {
    const response = await hybrid.search.query(query);
    assert.equal(response.mode,'hybrid');
    assert.deepEqual(response.hits.map(h=>h.id),[id]);
    assert.deepEqual(await basic.search.query(query),{mode:'keyword',hits:[]});
  }
  assert.equal((await basic.search.query('password')).hits[0].id,'account');
  assert.equal((await hybrid.search.query('nightline')).mode,'fallback');
  assert.throws(()=>corpusEmbeddings({id:'v1',passages:['single']}),TypeError);
});

test('default keyword ranking weights titles, handles accents, long snippets, filters and stable ties',async t=>{
  const {identity} = session(t);
  const index = createSearchIndex({provider:{get embed(){assert.fail('disabled');}}});
  const writer = index.writer(identity);
  const search = index.open(identity);
  for (const id of ['b','a']) await writer.put({...doc,id,text:'Café notes'});
  await writer.put({...doc,id:'z',kind:'file',title:'Cafe',text:'Weekly news'});
  const result = await search.query('CAFE');
  assert.equal(result.mode,'keyword');
  assert.deepEqual(result.hits.map(h=>h.id),['z','a','b']);
  assert.equal((await search.query('cafe',{kind:'document',limit:1})).hits[0].id,'a');
  await writer.put({...doc,text:'news '.repeat(5200)+'needle\x1b[5m\n\u202e test'});
  const {snippet} = (await search.query('needle')).hits[0];
  assert.match(snippet,/needle/);
  assert.doesNotMatch(snippet,/[\x1b\n\u202e]/);
  assert.ok(snippet.length<=208);
});

test('passage vectors rank the closest section and incompatible dimensions fall back safely',async t=>{
  const {identity} = session(t);
  let wrong=false;
  const provider={id:'vectors',async embed(text) {
    if (wrong) return [1,2,3];
    return /night|moon/.test(text) ? [0,100] : [1,0];
  }};
  const index = createSearchIndex({enabled:true,provider});
  const writer = index.writer(identity), search = index.open(identity);
  await writer.put({...doc,text:'day '.repeat(920)+'moon shines'});
  await writer.put({...doc,id:'sun',text:'day time'});
  const result = await search.query('night');
  assert.equal(result.mode,'hybrid');
  assert.deepEqual(result.hits.map(h=>h.id),['faq']);
  assert.match(result.hits[0].snippet,/moon/);
  assert.ok(Number.isFinite(result.hits[0].score));
  wrong=true;
  const fallback = await search.query('moon');
  assert.equal(fallback.mode,'fallback');
  assert.equal(fallback.hits[0].id,'faq');
});

test('indexes separate tenants, users and apps, with explicit grants across apps',async t=>{
  const index = createSearchIndex();
  const {identity} = session(t);
  const bob = session(t,{user:'bob'}).identity;
  const mail = session(t,{app:'mail'}).identity;
  const foreign = session(t,{tenant:'foreign'}).identity;
  for (const [id,label] of [[identity,'alice'],[bob,'bob'],[mail,'mail'],[foreign,'foreign']])
    await index.writer(id).put({...doc,title:label});
  await index.writer(identity,{scope:'app'}).put({...doc,title:'public'});
  const titles = async search=>(await search.query('reset')).hits.map(hit=>hit.title).sort();
  assert.deepEqual(await titles(index.open(identity)),['alice','public']);
  assert.deepEqual(await titles(index.open(bob)),['bob','public']);
  assert.deepEqual(await titles(index.open(foreign)),['foreign']);
  assert.deepEqual(await titles(index.open(identity,{apps:['mail']})),[]);
  const apps = ['docs','mail'];
  const opts = {apps,authorize:(source,caller)=>caller.app==='docs' && source.scope==='user'};
  const granted = index.open(identity,opts);
  apps.pop();
  assert.deepEqual(await titles(granted),['alice','mail']);
  for (const authorize of [()=>false,()=>1,async()=>true,()=>{throw Error('denied');}])
    assert.deepEqual(await titles(index.open(identity,{authorize})),[]);
  assert.equal(index.writer(identity).clear(),1);
  assert.deepEqual(await titles(index.open(identity)),['public']);
});

test('selection requires the original unmodified record, session and current policy',async t=>{
  const host = session(t), index = createSearchIndex();
  const writer = index.writer(host.identity);
  let allow = true;
  const search = index.open(host.identity,{authorize:()=>allow});
  await writer.put(doc);
  const [hit] = (await search.query('reset')).hits;
  assert.ok(Object.isFrozen(hit));
  assert.equal(search.resolve(hit),hit);
  assert.equal(search.resolve({...hit}),undefined);
  assert.equal(index.open(host.identity).resolve(hit),undefined);
  allow = false;
  assert.equal(search.resolve(hit),undefined);
  allow = true;
  await writer.put({...doc,title:'New'});
  assert.equal(search.resolve(hit),undefined);
  const [next] = (await search.query('reset')).hits;
  writer.remove(doc.id);
  assert.equal(search.resolve(next),undefined);
  host.dispose();
  assert.equal(search.resolve(next),undefined);
  assert.throws(()=>writer.clear(),{name:'AbortError'});
  await assert.rejects(search.query('login'),{name:'AbortError'});
});

test('no embedding requests for opted-out writes, keyword sessions or denied documents',async t=>{
  let calls=0;
  const provider = {id:'counter',async embed(){calls++;return [1,0];}};
  const index = createSearchIndex({enabled:true,provider});
  const {identity} = session(t);
  const writer = index.writer(identity);
  assert.equal((await writer.put(doc,{semantic:false})).mode,'keyword');
  await index.open(identity).query('login');
  assert.equal(calls,0);
  await writer.put(doc);
  assert.equal(calls,1);
  const keyword = await index.open(identity,{semantic:false}).query('login');
  assert.equal(keyword.mode,'keyword');
  await index.open(identity,{authorize:()=>false}).query('login');
  assert.equal(calls,1);
});

test('failed, invalid and timed-out providers degrade without persisting stale vectors',async t=>{
  const {identity} = session(t);
  let failure;
  const provider = {id:'test',embed(text,{signal}){return failure ? failure(signal) : [1,0];}};
  const index = createSearchIndex({enabled:true,provider,timeoutMs:30});
  const writer = index.writer(identity), search = index.open(identity);
  await writer.put(doc);
  for (const fn of [()=>{throw Error('private');},()=>[0,0],()=>[Infinity],()=>Array(4097).fill(1),
    ()=>new Promise(()=>{})]) {
    failure=fn;
    const fallback = await search.query('login');
    assert.equal(fallback.mode,'fallback');
    assert.equal(fallback.hits[0].id,'faq');
  }
  assert.equal((await writer.put({...doc,text:'new content'})).mode,'fallback');
  failure = null;
  assert.deepEqual(await search.query('old'),{mode:'fallback',hits:[]});
  assert.equal((await search.query('new')).hits[0].id,doc.id);
});

test('concurrent edit, remove and clear take priority over a pending first insert',async t=>{
  for (const op of ['edit','remove','clear']) {
    const {identity} = session(t);
    const pending = Promise.withResolvers();
    const index = createSearchIndex({enabled:true,provider:{id:'slow',embed:()=>pending.promise}});
    const writer = index.writer(identity);
    const put = writer.put(doc);
    if (op==='edit') await writer.put({...doc,text:'new'},{semantic:false});
    if (op==='remove') writer.remove(doc.id);
    if (op==='clear') writer.clear();
    pending.resolve([1,0]);
    await assert.rejects(put,{code:'SEARCH_CONFLICT'});
    assert.deepEqual((await index.open(identity).query('reset')).hits,[]);
  }
});

test('revocation, deletion and cancellation during embedding cannot release stale data',async t=>{
  for (const op of ['withdraw','delete','cancel','logout']) {
    const host = session(t);
    const pending = Promise.withResolvers();
    const controller = new AbortController();
    let visible = true;
    const index = createSearchIndex({enabled:true,provider:{
      id:'slow',embed:text=>text==='reset'?pending.promise:[1,0]
    }});
    const writer = index.writer(host.identity);
    await writer.put(doc);
    const search = index.open(host.identity,{authorize:()=>visible});
    const result = search.query('reset',{signal:controller.signal});
    if (op==='withdraw') visible=false;
    if (op==='delete') writer.remove(doc.id);
    if (op==='cancel') controller.abort();
    if (op==='logout') host.dispose();
    pending.resolve([1,0]);
    if (op==='cancel'||op==='logout') await assert.rejects(result,{name:'AbortError'});
    else assert.deepEqual((await result).hits,[]);
  }
});

test('aborted indexing never commits a fallback document',async t=>{
  const host = session(t);
  const index = createSearchIndex({enabled:true,provider:{
    id:'slow',embed:()=>new Promise(()=>{})
  }});
  const task = index.writer(host.identity).put(doc);
  await turn();
  host.dispose();
  await assert.rejects(task,{name:'AbortError'});
  assert.deepEqual((await index.open(session(t).identity).query('reset')).hits,[]);
});

test('agent search is a scoped read and cannot change user or request raw records',async t=>{
  const {identity} = session(t);
  const index = createSearchIndex();
  await index.writer(identity).put({...doc,text:'password '.repeat(60)+'unreleased tail'});
  const tool = searchTool(index.open(identity));
  const provider = async function*(messages) {
    if (messages.at(-1).content==='lookup') yield '{"tool":"search","args":{"query":"password"}}';
    else {
      const {result} = JSON.parse(messages.at(-1).content);
      assert.doesNotMatch(result,/unreleased tail/);
      yield JSON.stringify({answer:JSON.parse(result)[0].title});
    }
  };
  const options = {enabled:true,identity,tools:[tool],provider,authorize:()=>true};
  const task = [{role:'user',content:'lookup'}];
  assert.equal(await createAgent(options).complete(task),'Login');
  await assert.rejects(createAgent({...options,identity:session(t).identity}).complete(task),{code:'AGENT_TOOL_FAILED'});
  await assert.rejects(createAgent({...options,authorize:()=>false}).complete(task),{code:'AGENT_DENIED'});
  assert.throws(()=>searchTool({}),TypeError);
});

test('bounded inputs and record IDs',async t=>{
  const {identity} = session(t);
  const index = createSearchIndex();
  const writer=index.writer(identity), search=index.open(identity);
  assert.throws(()=>createSearchIndex({enabled:true}),TypeError);
  assert.throws(()=>index.writer(identity,{scope:'board'}),TypeError);
  assert.throws(()=>index.open(identity,{apps:['a','a']}),TypeError);
  await assert.rejects(writer.put({...doc,text:'x'.repeat(32769)}),TypeError);
  await assert.rejects(writer.put({...doc,id:'../other'}),TypeError);
  await assert.rejects(search.query('x'.repeat(257)),TypeError);
  await assert.rejects(search.query('query',{limit:51}),TypeError);
  await assert.rejects(search.query('query',{kind:'invalid'}),TypeError);
});

test('200 interleaved sessions share app results without disclosing private matches',async t=>{
  const index = createSearchIndex({enabled:true,provider:{id:'slow',async embed(){await turn();return [1,2];}}});
  const callers = Array.from({length:200},(_,i)=>session(t,{
    tenant:'board'+i%2,app:'desk'+i%5,user:'user'+Math.floor(i/10)
  }));
  await Promise.all(callers.slice(0,10).map(({identity},i)=>
    index.writer(identity,{scope:'app'}).put({...doc,title:'shared-'+i})));
  await Promise.all(callers.map(({identity},i)=>index.writer(identity).put({...doc,title:'private-'+i})));
  const jobs = callers.map(({identity},i)=>{
    const search=index.open(identity);
    const result=search.query('sign in').then(({hits})=>hits.map(hit=>hit.title).sort(),error=>error.name);
    if (i%4===0) callers[i].dispose();
    else if (i%4===1) index.writer(identity).clear();
    return result;
  });
  (await Promise.all(jobs)).forEach((result,i)=>{
    const shared='shared-'+i%10;
    assert.deepEqual(result,i%4===0?'AbortError':i%4===1?[shared]:['private-'+i,shared]);
  });
});

test('SQLite reopen uses only matching embedding models and never mixes revisions',async t=>{
  const {DatabaseSync} = await import('node:sqlite').catch(error=>{
    if (error.code!=='ERR_UNKNOWN_BUILTIN_MODULE') throw error;
    return {};
  });
  if (!DatabaseSync) return t.skip('Requires node:sqlite');
  const database = new DatabaseSync(':memory:');
  t.after(()=>database.close());
  const {identity} = session(t);
  const one = createSearchIndex({database,enabled:true,provider:embedding});
  await one.writer(identity).put(doc);
  const stored = createSearchIndex({database,enabled:true,provider:embedding}).open(identity);
  const {hits} = await stored.query('unrelated');
  assert.equal(hits.length,1);
  const two = createSearchIndex({database,enabled:true,provider:{...embedding,id:'test-v2'}});
  assert.deepEqual(await two.open(identity).query('unrelated'),{mode:'fallback',hits:[]});
  assert.equal((await two.open(identity).query('reset')).hits.length,1);
  await two.writer(identity).put({...doc,text:'new record'});
  assert.equal(stored.resolve(hits[0]),undefined);
  assert.deepEqual((await stored.query('unrelated')).hits,[]);
});

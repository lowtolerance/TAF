import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvocation} from '@lowtolerance/taf/host';
import {createBoard} from '@lowtolerance/taf/ai/board';

const items=[
  {id:'article-11',kind:'post',title:'New ferry',summary:'The dawn boat arrives at six.',priority:100},
  {id:'article-12',kind:'post',title:'Tide report',summary:'Dawn ferry moved to Pier 6.',priority:99},
  {id:'game',kind:'app',title:'Dawn patrol',summary:'Race the ferry across the bay.',priority:45},
  {id:'guide',kind:'help',title:'Using the board',summary:'Pick an area to start.'},
  {id:'map',kind:'file',title:'PIER.MAP',summary:'A guide for the port.',priority:40},
  {id:'sail',kind:'event',title:'Dawn ferry',summary:'At the east dock.',priority:10}
];
const confirm={confirm:true};
const valid='{"answer":"Arrives at six.","refs":["L2"]}';
const ids=async (board,query)=>(await board.search(query)).map(x=>x.id);
function host(t,user='visitor') {
  const invocation=createInvocation({tenant:'town',app:'harbor',user,generation:2});
  t.after(invocation.dispose);
  return invocation;
}
function session(t,options={}) {
  const board=createBoard({identity:host(t).identity,items,authorize:()=>true,...options});
  t.after(board.dispose);
  return board;
}

test('offline workers interleave areas and rank complete matches before partial title hits',async t=>{
  const board=createBoard({identity:host(t).identity,items,authorize:()=>true,
    get provider(){assert.fail('provider touched');}});
  t.after(board.dispose);
  assert.equal(board.available,false);
  assert.deepEqual(await ids(board),['article-11','game','map','sail','guide','article-12']);
  assert.deepEqual(await ids(board,' DAWN ferry '),['sail','article-11','game','article-12']);
  assert.deepEqual(await ids(board,'app ferry'),['game']);
  assert.deepEqual(await ids(board,'game'),[]);
  assert.deepEqual(await ids(board,'  '),await ids(board));
  assert.equal((await board.explain(board.inspect('article-11'))).mode,'offline');
});

test('authorization runs per caller before reading fields and again before returning results',async t=>{
  let hiddenReads=0;
  const hidden={id:'hidden',get title(){hiddenReads++;return 'Locked';}};
  const authorize=(id,owner)=>{
    if (id==='game') throw Error('denied');
    if (id==='guide') return Promise.resolve(true);
    if (id==='map') return 'yes';
    return id!=='hidden' && owner.user==='visitor' && owner.generation===2;
  };
  const one=session(t,{authorize,items:[...items,hidden]});
  const two=session(t,{authorize,items:[...items,hidden],identity:host(t,'other').identity});
  assert.deepEqual(await ids(one),['article-11','sail','article-12']);
  assert.deepEqual(await ids(two),[]);
  assert.equal(two.read('article-11'),null);
  assert.equal(one.read('hidden'),null);
  assert.throws(()=>one.inspect('hidden'),{code:'BOARD_DENIED'});
  assert.equal(hiddenReads,0);
  let checks=0;
  const changing=session(t,{items:items.slice(0,1),authorize:()=>++checks<3});
  assert.deepEqual(await ids(changing),[]);
  assert.equal(checks,3);
});

test('detached board snapshots never expose extra fields or retroactively grant an entry',async t=>{
  const entry={...items[0],email:'private'};
  let visible=false;
  const board=session(t,{items:[entry,items[1]],authorize:id=>id===entry.id || visible});
  entry.summary='replaced';
  visible=true;
  const output=await board.search();
  assert.deepEqual(output,[items[0]]);
  assert.throws(()=>{output[0].summary='edit';},TypeError);
  assert.throws(()=>output.pop(),TypeError);
  assert.equal(board.read('article-12'),null);
});

test('bounded board validates display fields and handles a full area of matching records',async t=>{
  const identity=host(t).identity;
  const open=items=>createBoard({identity,items,authorize:()=>true});
  const batch=Array.from({length:256},(_,i)=>({...items[0],id:String(i)}));
  const full=session(t,{items:batch});
  assert.deepEqual(await ids(full,'ferry'),batch.map(x=>x.id));
  assert.throws(()=>open([...batch,items[1]]),{code:'BOARD_CONFIG'});
  assert.throws(()=>open([items[0],items[0]]),{code:'BOARD_ID'});
  assert.throws(()=>open([{...items[0],id:'../outside'}]),{code:'BOARD_ID'});
  for (const diff of [{kind:'mail'},{title:'\x1b[2J'},{summary:'\u202edirection'},{title:'\ud800'},
    {title:' '},{summary:'x'.repeat(385)},{priority:101},{priority:-1},{priority:0.5}])
    assert.throws(()=>open([{...items[0],...diff}]),{code:'BOARD_ITEM'});
  for (const query of ['x'.repeat(81),'\n',null]) await assert.rejects(full.search(query),{code:'BOARD_QUERY'});
});

test('explanations require this caller’s current review and send only visible evidence once',async t=>{
  const calls=[];
  async function* provider(messages,opts) {
    calls.push({messages,opts});
    yield valid;
  }
  const board=session(t,{provider,enabled:true}), other=session(t,{provider,enabled:true});
  const [record]=await board.search('boat dawn');
  const review=board.inspect(record.id);
  assert.deepEqual(review.evidence,[{ref:'L1',text:'post / New ferry'},{ref:'L2',text:record.summary}]);
  assert.throws(()=>{review.evidence[0].text='altered';},TypeError);
  await assert.rejects(board.explain(review),{code:'BOARD_CONFIRM'});
  await assert.rejects(board.explain({...review},confirm),{code:'BOARD_STALE'});
  await assert.rejects(other.explain(review,confirm),{code:'BOARD_STALE'});
  assert.equal(calls.length,0);
  assert.deepEqual(await board.explain(review,confirm),{mode:'generated',answer:'Arrives at six.',refs:['L2']});
  await assert.rejects(board.explain(review,confirm),{code:'BOARD_STALE'});
  assert.equal(calls.length,1);
  const [{messages,opts}]=calls;
  assert.deepEqual(Object.keys(opts),['signal']);
  assert.deepEqual(messages.map(m=>m.role),['system','user']);
  assert.deepEqual(JSON.parse(messages[1].content),{kind:'document',question:'',summary:review.summary,evidence:review.evidence});
  assert.doesNotMatch(JSON.stringify(messages),/boat dawn|article-11|visitor|Dawn patrol|priority|Pier 6/);
});

test('changes to authorization, searches and replacement reviews invalidate consent',async t=>{
  let allowed=true,calls=0;
  const board=session(t,{enabled:true,authorize:()=>allowed,provider:async function*(){calls++;yield valid;}});
  const original=board.inspect('game');
  const replacement=board.inspect('map');
  await assert.rejects(board.explain(original,confirm),{code:'BOARD_STALE'});
  await board.search('ferry');
  await assert.rejects(board.explain(replacement,confirm),{code:'BOARD_STALE'});
  const revoked=board.inspect('sail');
  allowed=false;
  await assert.rejects(board.explain(revoked,confirm),{code:'BOARD_DENIED'});
  allowed=true;
  await assert.rejects(board.explain(revoked,confirm),{code:'BOARD_STALE'});
  assert.equal(calls,0);
});

test('invalid references, extra actions and terminal controls leave only local details',async t=>{
  for (const response of ['{"answer":"Ok","refs":["L3"]}',
    '{"answer":"Ok","refs":["L1"],"open":"game"}',JSON.stringify({answer:'\x1b[2J',refs:['L2']})]) {
    const board=session(t,{enabled:true,provider:async function*(){yield response;}});
    const review=board.inspect('article-11');
    const result=await board.explain(review,confirm);
    assert.equal(result.mode,'fallback');
    assert.equal(result.answer,review.summary);
    assert.deepEqual(result.refs,['L1','L2']);
  }
});

test('permission disappearing during a turn withholds a valid reply',async t=>{
  let allowed=true;
  const board=session(t,{enabled:true,authorize:()=>allowed,provider:async function*(){allowed=false;yield valid;}});
  await assert.rejects(board.explain(board.inspect('game'),confirm),{code:'BOARD_DENIED'});
});

test('discard, request abort, grant loss and disposal all cancel a blocked provider',async t=>{
  for (const reason of ['discard','request','grant','caller','dispose']) {
    const caller=host(t),grant=new AbortController(),request=new AbortController();
    let active;
    const board=session(t,{identity:caller.identity,grant:grant.signal,enabled:true,provider:async function*(_,{signal}){
      active=signal;
      await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
      yield valid;
    }});
    const pending=board.explain(board.inspect('game'),{confirm:true,signal:request.signal});
    assert.equal(active.aborted,false);
    const cancel={discard:board.discard,request:()=>request.abort(),grant:()=>grant.abort(),
      caller:caller.dispose,dispose:board.dispose};
    cancel[reason]();
    await assert.rejects(pending,{name:'AbortError'});
    assert.equal(active.aborted,true);
    if (reason==='discard'||reason==='request') assert.equal(board.read('game').kind,'app');
    else {
      assert.equal(board.available,false);
      assert.throws(()=>board.read('game'),{name:'AbortError'});
      await assert.rejects(board.search(),{name:'AbortError'});
    }
  }
});

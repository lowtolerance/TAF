import test from 'node:test';
import assert from 'node:assert/strict';
import {createCompetition,restoreCompetition,createGhost,sampleGhost}
  from '@lowtolerance/taf/game/competition';
import {createGameServer,replayGame} from '@lowtolerance/taf/game/multiplayer';

const challenge={game:'relay/2',season:'winter',seed:17};
const board=(board,options)=>createCompetition({...challenge,board,...options});
const wire=data=>JSON.parse(JSON.stringify(data));
const path=()=>({game:challenge.game,seed:17,points:[
  {tick:3,x:0,y:2},{tick:5,x:4,y:8},{tick:12,x:4,y:1},
]});

test('ghost samples work at fractional ticks and expire cleanly for a delayed viewer',()=>{
  const source=path(),ghost=createGhost(source);
  source.points[1].x=60;
  assert.equal(sampleGhost(ghost,2.99),null);
  assert.deepEqual(sampleGhost(ghost,3),{tick:3,x:0,y:2});
  assert.deepEqual(sampleGhost(ghost,3.5),{tick:3.5,x:1,y:3.5});
  assert.deepEqual(sampleGhost(ghost,5),{tick:5,x:4,y:8});
  assert.deepEqual(sampleGhost(wire(ghost),10),{tick:10,x:4,y:3});
  assert.deepEqual(sampleGhost(ghost,12),{tick:12,x:4,y:1});
  assert.equal(sampleGhost(ghost,12.01),null);
  assert.throws(()=>{sampleGhost(ghost,3).x=77;});
  assert.throws(()=>{ghost.points.push(source.points[1]);});
  const one=createGhost({...path(),points:[{tick:1000,x:0,y:-42}]});
  assert.deepEqual(sampleGhost(one,1000),one.points[0]);
  const three=createGhost({...path(),points:path().points.map((p,i)=>({...p,z:-i*4}))});
  assert.equal(sampleGhost(three,4.5).z,-3);
});

test('ghost payload rejects extra actor fields, nonphysical coordinates and malformed paths',()=>{
  for (const points of [[],[{tick:-1,x:1,y:2}],[{tick:.1,x:1,y:2}],[{tick:1,x:1,y:2,hidden:1}],
      [{tick:1,x:1,y:2,z:3},{tick:2,x:1,y:2}],path().points.reverse(),[...path().points,path().points[2]],
      [{tick:1,x:1,y:Infinity}],Array.from({length:4097},(_,tick)=>({tick,x:0,y:0}))]) {
    assert.throws(()=>createGhost({...path(),points}));
  }
  for (const p of [{game:'bad game'},{seed:null},{seed:''},{seed:1.2},{inputs:[]},{seed:'a'.repeat(129)}])
    assert.throws(()=>createGhost({...path(),...p}));
  assert.throws(()=>sampleGhost(path(),NaN));
  assert.throws(()=>sampleGhost({...path(),points:[]},1));
});

test('local personal bests share only explicit trails and withdrawing a trail preserves rank',()=>{
  const a=board('alpha'), b=board('beta');
  assert.equal(a.submit('Jo',2),true);
  assert.equal(a.submit('Jo',2,path()),false);
  assert.equal(a.submit('Jo',1),false);
  assert.deepEqual(a.standings(),[{board:'alpha',player:'Jo',score:2,rank:1}]);
  assert.equal(a.withdrawGhost('Jo'),false);
  const source=path();
  assert.ok(a.submit('Jo',3,source));
  source.points[0].x=100;
  assert.equal(a.publish().results[0].ghost.points[0].x,0);
  assert.ok(b.receive('alpha',wire(a.publish())));
  assert.equal(sampleGhost(b.standings()[0].ghost,3).x,0);
  assert.ok(a.withdrawGhost('Jo'));
  assert.equal(a.withdrawGhost('Jo'),false);
  assert.ok(b.receive('alpha',a.publish()));
  assert.deepEqual(b.standings(),[{board:'alpha',player:'Jo',score:3,rank:1}]);
  assert.equal(a.publish().revision,3);
  assert.equal(b.publish().results.length,0);
  assert.equal(b.receive('alpha',a.publish()),false);
});

test('three boards converge in any delivery order with qualified IDs and deterministic shared ranks',()=>{
  const a=board('A'),b=board('B'),c=board('C');
  assert.ok(a.submit('fox',9));
  assert.ok(a.submit('crow',9));
  assert.ok(b.submit('fox',9));
  assert.ok(c.submit('crow',-5));
  for (const [local,peers] of [[c,[b,a]],[b,[a,c]],[a,[c,b]]]) {
    for (const peer of peers) {
      const packet=wire(peer.publish());
      assert.ok(local.receive(packet.board,packet));
      packet.results[0].score=100;
    }
  }
  const expected=[
    {board:'A',player:'crow',score:9,rank:1},{board:'A',player:'fox',score:9,rank:1},
    {board:'B',player:'fox',score:9,rank:1},{board:'C',player:'crow',score:-5,rank:4},
  ];
  for (const local of [a,b,c]) {
    const rows=local.standings();
    assert.deepEqual(rows,expected);
    assert.throws(()=>{rows[0].score=0;});
    assert.throws(()=>{local.publish().results.push({player:'fox',score:999});});
  }
  const x=board('X'),y=board('X');
  for (const peer of [a,b,c]) x.receive(peer.publish().board,peer.publish());
  for (const peer of [c,b,a]) y.receive(peer.publish().board,peer.publish());
  assert.deepEqual(x.snapshot(),y.snapshot());
});

test('receive requires an authenticated board match, exact rules and one complete atomic update',()=>{
  const a=board('A'),b=board('B');
  a.submit('a',10,path());
  a.submit('b',25);
  const first=wire(a.publish());
  assert.equal(b.receive('elsewhere',first),false);
  assert.equal(a.receive('A',first),false);
  assert.equal(b.receive('A',null),false);
  assert.equal(b.receive('A',board('A').publish()),false);
  let called=false;
  const getter={get player(){called=true; return 'evil';},score:30};
  for (const bad of [
    {version:0},{game:'relay/3'},{board:'B'},{season:'summer'},{seed:'17'},{revision:1},
    {revision:Infinity},{extra:1},{results:[getter]},
    {results:[...first.results].reverse()},{results:[first.results[1],first.results[1]]},
    {results:[{player:'a',score:55,board:'A'}]},
    {results:[{player:'a',score:55,ghost:{...path(),seed:18}}]},
    {results:[first.results[0],{player:'b',score:0.2}]},
  ]) assert.equal(b.receive('A',{...first,...bad}),false);
  assert.equal(called,false);
  assert.deepEqual(b.standings(),[]);
  assert.ok(b.receive('A',first));
  const before=b.snapshot();
  for (const results of [
    [{player:'b',score:26}],
    [{player:'a',score:9},{player:'b',score:27}],
    [{player:'a',score:20},{player:'b',score:27}],
    [first.results[0],{...first.results[1],ghost:path()}],
    [{...first.results[0],ghost:{...path(),points:[{tick:5,x:9,y:2}]}},first.results[1]],
    first.results,
  ]) assert.equal(b.receive('A',{...first,revision:3,results}),false);
  assert.deepEqual(b.snapshot(),before);
});

test('missing revisions recover with a full packet and high water marks survive restart',()=>{
  const a=board('A'),b=board('B');
  a.submit('pilot',3,path());
  const early=wire(a.publish());
  assert.ok(b.receive('A',early));
  a.submit('pilot',7);
  const skipped=wire(a.publish());
  a.submit('pilot',15,path());
  a.submit('chemist',14);
  assert.ok(b.receive('A',wire(a.publish())));
  assert.ok(b.submit('pilot',17,path()));
  const data=wire(b.snapshot());
  const resumed=restoreCompetition(data);
  data.peers[0].revision=99;
  assert.deepEqual(resumed.snapshot(),b.snapshot());
  for (const packet of [early,skipped,a.publish()]) assert.equal(resumed.receive('A',packet),false);
  assert.ok(resumed.submit('pilot',20));
  assert.equal(resumed.publish().revision,2);
  assert.equal(resumed.publish().results[0].ghost,undefined);
  a.submit('pilot',22);
  assert.ok(resumed.receive('A',a.publish()));
  assert.equal(resumed.standings()[0].score,22);
  assert.deepEqual(restoreCompetition(wire(resumed.snapshot())).standings(),resumed.standings());
  for (const bad of [{version:2},{local:null},{peers:[data.local]},
      {peers:[...data.peers,...data.peers]},{peers:[{...data.peers[0],season:'old'}]}])
    assert.throws(()=>restoreCompetition({...data,...bad}));
});

test('host verification is synchronous, immutable, reentrancy safe and checked again on restore',()=>{
  const a=board('A');
  a.submit('a',7);
  a.submit('b',8);
  const attempts=[];
  const b=board('B',{verify(row) {
    assert.ok(Object.isFrozen(row));
    attempts.push(b.submit('inject',1),b.receive('A',a.publish()));
    if (row.score===12) throw Error('declined');
    return row.score<8;
  }});
  assert.equal(b.submit('sky',12),false);
  assert.equal(b.submit('sky',7),true);
  assert.equal(b.receive('A',a.publish()),false);
  assert.equal(b.standings().length,1);
  assert.equal(attempts.length,8);
  assert.ok(attempts.every(result=>!result));
  assert.throws(()=>restoreCompetition(b.snapshot(),{verify:()=>false}));
  assert.equal(board('async',{verify:async()=>true}).submit('late',1),false);
});

test('bounded identities, player capacity and board capacity preserve existing scores on rejection',()=>{
  const a=board('A');
  for (const player of ['','bad\nname','x'.repeat(129),[],false]) assert.equal(a.submit(player,3),false);
  for (const score of [NaN,0.2,Number.MAX_SAFE_INTEGER+1,null,'1']) assert.equal(a.submit('Jo',score),false);
  assert.equal(a.submit('Jo',7,{...path(),game:'other'}),false);
  assert.equal(a.submit('Jo',7,{...path(),seed:4}),false);
  for (let i=1;i<=256;i++) assert.ok(a.submit('id'+i,i));
  assert.equal(a.submit('overflow',1),false);
  assert.ok(a.submit('id1',1000));
  for (let i=0;i<32;i++) {
    const remote=board('other'+i);
    remote.submit('id',1);
    assert.equal(a.receive('other'+i,remote.publish()),i<31);
  }
  assert.equal(a.standings().length,256+31);
  assert.deepEqual(restoreCompetition(wire(a.snapshot())).standings(),a.standings());
  assert.throws(()=>board('bad board'));
  assert.throws(()=>board('A',{season:1}));
});

test('G6 replay exports a single voluntary ghost without disclosing private metadata or commands',()=>{
  const rules={game:challenge.game,initial:{entities:[{id:1,x:1,y:2},{id:2,x:2,y:3}],meta:{private:9}},
    update(state,{commands}) {
      return {entities:state.entities.map(entity=>entity.id===1 ?
        {...entity,x:entity.x+commands[0].data.dx}:entity),meta:state.meta};
    }};
  const server=createGameServer(rules),player=server.join('caller');
  for (const dx of [1,1,0,-1]) {
    assert.ok(player.input(player.next,{dx}));
    server.step();
  }
  const log=server.recordingData(),points=[];
  server.close();
  function record({tick,entities}) {
    const {x,y}=entities.find(e=>e.id===1);
    points.push({tick,x,y});
  }
  record(log.initial);
  replayGame(log,{...rules,onFrame:record});
  const a=board('A'),b=board('B',{verify:({score,ghost})=>score===ghost.points.at(-1).tick});
  assert.ok(a.submit('publicAlias',4,createGhost({game:rules.game,seed:17,points})));
  assert.ok(b.receive('A',wire(a.publish())));
  assert.doesNotMatch(JSON.stringify(a.publish()),/caller|private|commands|meta|entities|dx/);
  assert.equal(sampleGhost(b.standings()[0].ghost,3.5).x,2.5);
});

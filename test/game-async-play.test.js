import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTurns,advanceTurns,playTurn,resignTurn,createMissionBoard,advanceMissions,
  postMission,claimMission,cancelMission,completeMission,
} from '@lowtolerance/taf/game/async-play';

const restore=value=>JSON.parse(JSON.stringify(value));
const match=()=>createTurns({players:['ada','ben','cal'],turnMs:10,now:100});
const board=()=>createMissionBoard({balances:{ada:10,ben:4,cal:0},now:100});
const post={player:'ada',id:1,objective:{kind:'reach',cell:{x:2,y:4}},now:101,expires:140,reward:6};
const claim={id:1,player:'ben',now:102};
const paid=(s,expected)=>{
  assert.equal(s.escrow,s.missions.reduce((sum,m)=>sum+(m.settledAt===null?m.reward:0),0));
  assert.equal(s.total,s.escrow+Object.values(s.balances).reduce((sum,n)=>sum+n,0));
  assert.deepEqual(s.balances,expected);
  assert.deepEqual(advanceMissions(restore(s),s.now),s);
};

test('resumed turns require the current player, matching token and authoritative time',()=>{
  const first=match(), move={player:'ada',turn:1,now:108};
  const second=playTurn(restore(first),move);
  assert.equal(second.current,'ben');
  assert.equal(second.turn,2);
  assert.equal(second.deadline,118);
  assert.equal(first.current,'ada');
  assert.ok(Object.isFrozen(second) && Object.isFrozen(second.players));
  assert.equal(playTurn(second,move),null);
  assert.equal(playTurn(second,{...move,turn:2,winner:'ada'}),null);
  assert.equal(playTurn(second,{player:'ben',turn:2,now:107}),null);
  assert.equal(playTurn(second,{player:'ben',turn:2,now:108,winner:'visitor'}),null);
  assert.equal(playTurn(second,{player:'ben',turn:2,now:118,winner:'ben'}),null);
  const expired=advanceTurns(second,118);
  assert.equal(expired.current,'cal');
  assert.equal(expired.deadline,128);
  const lap=advanceTurns(first,130);
  assert.equal(lap.current,'ada');
  assert.equal(playTurn(lap,{...move,now:130,winner:'ada'}),null);
  const won=playTurn(lap,{...move,turn:4,now:131,winner:'ada'});
  assert.equal(won.winner,'ada');
  assert.equal(won.current,null);
  assert.equal(won.deadline,null);
  assert.equal(playTurn(won,{player:'ada',turn:5,now:135}),null);
  assert.equal(resignTurn(won,{player:'ben',turn:5,now:135}),null);
  assert.deepEqual(advanceTurns(restore(won),999),{...won,now:999});
  const draw=playTurn(first,{...move,winner:null});
  assert.equal(draw.finished,true);
  assert.equal(draw.winner,null);
});

test('rotation catches up across a long absence with no per-turn loop or schedule drift',()=>{
  const now=8000000000000101;
  const a=advanceTurns(match(),now);
  const b=advanceTurns(advanceTurns(match(),125),now);
  assert.deepEqual(a,b);
  assert.equal(a.turn,800000000000001);
  assert.equal(a.current,'cal');
  assert.equal(a.deadline,now+9);
  for (let t=100;t<145;t++) for (let end=t;end<=151;end+=7) {
    assert.deepEqual(advanceTurns(advanceTurns(match(),t),end),advanceTurns(match(),end));
  }
});

test('resignations remove only the intended seat, invalidate stale moves and award the last seat',()=>{
  const next=playTurn(match(),{player:'ada',turn:1,now:101});
  const left=resignTurn(next,{player:'ada',turn:2,now:108});
  assert.deepEqual(left.players,['ben','cal']);
  assert.equal(left.current,'ben');
  assert.equal(left.deadline,111);
  assert.equal(playTurn(left,{player:'ben',turn:2,now:109}),null);
  assert.equal(resignTurn(left,{player:'ada',turn:3,now:109}),null);
  assert.equal(resignTurn(left,{player:'ben',turn:3,now:109}).winner,'cal');
  const end=resignTurn(advanceTurns(match(),120),{player:'cal',turn:3,now:123});
  assert.equal(end.current,'ada');
  assert.equal(end.deadline,133);
});

test('turn settings and persisted clocks reject invalid rosters, results and overflow',()=>{
  for (const players of [[],['ada'],['ada','ada'],['ada','\n'],Array.from({length:257},(_,i)=>String(i))])
    assert.throws(()=>createTurns({players,turnMs:10}));
  for (const turnMs of [-1,0,1.5,Number.MAX_SAFE_INTEGER])
    assert.throws(()=>createTurns({players:['a','b'],turnMs,now:1}));
  for (const patch of [{current:'visitor'},{turn:0},{version:2},{winner:'ada'},
    {finished:true},{deadline:100},{deadline:111},{players:['ada','ada']},{extra:true}])
    assert.throws(()=>advanceTurns({...match(),...patch},120));
  assert.throws(()=>advanceTurns(match(),99));
  assert.throws(()=>advanceTurns(match(),Number.MAX_SAFE_INTEGER));
  assert.throws(()=>playTurn({...match(),turn:Number.MAX_SAFE_INTEGER},
    {player:'ada',turn:Number.MAX_SAFE_INTEGER,now:104}));
});

test('one successful claimant receives escrow only after the host proves the objective',()=>{
  const before=board(), mutable=restore(post);
  const open=postMission(before,mutable);
  mutable.objective.cell.x=99;
  assert.equal(open.missions[0].objective.cell.x,2);
  assert.ok(Object.isFrozen(open.missions[0].objective.cell));
  paid(before,{ada:10,ben:4,cal:0});
  paid(open,{ada:4,ben:4,cal:0});
  assert.equal(postMission(open,{...post,reward:2}),null);
  assert.equal(postMission(open,{...post,id:2}),null);
  assert.equal(claimMission(open,{...claim,player:'ada'}),null);
  assert.equal(claimMission(open,{...claim,player:'new'}),null);
  const taken=claimMission(restore(open),claim);
  assert.equal(taken.missions[0].status,'claimed');
  assert.equal(taken.missions[0].assignee,'ben');
  assert.equal(claimMission(taken,{...claim,player:'cal'}),null);
  assert.equal(cancelMission(taken,{...claim,player:'ada'}),null);
  assert.equal(completeMission(taken,{...claim,player:'cal'},assert.fail),null);
  assert.equal(completeMission(taken,claim),null);
  assert.equal(completeMission(taken,claim,()=>false),null);
  assert.equal(completeMission(taken,claim,()=>1),null);
  assert.throws(()=>completeMission(taken,claim,()=>{throw Error('unavailable');}),/unavailable/);
  paid(taken,{ada:4,ben:4,cal:0});
  const finish={...claim,now:139};
  const done=completeMission(restore(taken),finish,(goal,m)=>{
    assert.ok(Object.isFrozen(m));
    return m.assignee==='ben' && goal.kind==='reach' && goal.cell.x===2 && goal.cell.y===4;
  });
  assert.equal(done.missions[0].status,'completed');
  assert.equal(done.missions[0].settledAt,139);
  assert.equal(done.escrow,0);
  assert.equal(completeMission(restore(done),finish,assert.fail),null);
  paid(advanceMissions(done,1000),{ada:4,ben:10,cal:0});
});

test('expiry precedes actions at the same instant and refunds each obligation once',()=>{
  const taken=claimMission(postMission(board(),post),claim);
  const two=postMission(taken,{...post,id:2,now:109,reward:4});
  paid(two,{ada:0,ben:4,cal:0});
  assert.equal(completeMission(two,{...claim,now:140},assert.fail),null);
  assert.equal(claimMission(two,{...claim,id:2,now:140}),null);
  const refunded=advanceMissions(restore(two),300);
  assert.deepEqual(refunded.missions.map(m=>[m.status,m.settledAt]),[['expired',140],['expired',140]]);
  paid(refunded,{ada:10,ben:4,cal:0});
  paid(advanceMissions(refunded,400),{ada:10,ben:4,cal:0});
  const reuse=postMission(two,{...post,id:3,now:140,expires:170,reward:10});
  assert.equal(reuse.escrow,10);
  assert.equal(cancelMission(reuse,{...claim,id:3,now:142}),null);
  const cancel={player:'ada',id:3,now:142};
  const cancelled=cancelMission(reuse,cancel);
  assert.equal(cancelled.missions[2].status,'cancelled');
  assert.equal(cancelMission(cancelled,cancel),null);
  paid(cancelled,{ada:10,ben:4,cal:0});
});

test('wallets are explicit accounts and untrusted mission data cannot alter balances',()=>{
  for (const balances of [null,[],{},{ada:-1},{a:0.1},{a:Number.MAX_SAFE_INTEGER,b:1}])
    assert.throws(()=>createMissionBoard({balances}));
  for (const patch of [{player:'toString'},{id:0},{now:99},{reward:0},{reward:3.2},
    {reward:11},{expires:101},{status:'completed'},{objective:'build'},
    {objective:{kind:'\x1b'}},{objective:{kind:'ok',x:NaN}},
    {objective:{kind:'visit',label:'a'.repeat(2048)}}])
    assert.equal(postMission(board(),{...post,...patch}),null);
  let touched=false;
  assert.equal(postMission(board(),{...post,get reward(){touched=true; return 5;}}),null);
  assert.equal(touched,false);
  const open=postMission(board(),post);
  for (const patch of [{version:2},{escrow:0},{total:15},{nextId:3},{now:140},
    {balances:{ada:10,ben:4,cal:0}},{missions:[]}])
    assert.throws(()=>advanceMissions({...open,...patch},200));
  for (const patch of [{status:'claimed'},{status:'expired'},{assignee:'ben'},
    {owner:'toString'},{reward:5},{id:2},{created:120},{settledAt:102}])
    assert.throws(()=>advanceMissions({...open,missions:[{...open.missions[0],...patch}]},200));
  assert.throws(()=>advanceMissions(open,50));
  const named=createMissionBoard({balances:{ada:10,toString:0}});
  const taken=claimMission(postMission(named,post),{...claim,player:'toString'});
  paid(completeMission(taken,{...claim,player:'toString'},()=>true),{ada:4,toString:6});
});

test('bounded mission history never drops a live pledge or revives a retired identifier',()=>{
  const open=postMission(createMissionBoard({balances:{ada:257,ben:0}}),{...post,reward:1});
  const missions=Array.from({length:256},(_,i)=>({...open.missions[0],id:i+1}));
  const full={...open,balances:{ada:1,ben:0},missions,escrow:256,nextId:257};
  const another={...post,reward:1,id:257};
  assert.equal(postMission(full,another),null);
  const cancelled=cancelMission(full,{player:'ada',id:3,now:101});
  const next=postMission(cancelled,another);
  assert.equal(next.missions.length,256);
  assert.equal(next.missions[0].id,1);
  assert.equal(next.missions.at(-1).id,257);
  assert.equal(claimMission(next,{...claim,id:3}),null);
  paid(advanceMissions(next,141),{ada:257,ben:0});
});

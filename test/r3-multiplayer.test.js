import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameServer,createGameReplica} from '@lowtolerance/taf/game/multiplayer';

const wire=packet=>JSON.parse(JSON.stringify(packet));
const entity=id=>({id,x:0,y:id,look:{colors:[1,7]}});
const rules={
  game:'r3/arena',historyTicks:2,
  initial:{entities:[entity(1),entity(2)],meta:{score:0}},
  update:(state,{tick})=>({
    entities:state.entities.map(row=>({...row,x:tick})),
    meta:{score:tick},
  }),
};

test('64 players share immutable rows and moves within four views and keep independent bags and revisions',()=>{
  const inventory=[];
  const game=createGameServer({...rules,capacity:64,
    initial:{entities:Array.from({length:240},(_,i)=>entity(i+1)),meta:{score:0}},
    include:({id},row)=>row.id%4===id%4,
    describe:({id},state)=>{
      inventory[0]='bag-'+id;
      return {score:state.meta.score,inventory};
    },
  });
  const peers=Array.from({length:64},(_,i)=>game.join('peer-'+i));
  const first=peers.map(peer=>peer.read());
  assert.equal(new Set(first.map(p=>p.streamId)).size,64);
  assert.equal(new Set(first.map(p=>p.entities)).size,4);
  assert.equal(new Set(first.map(p=>p.meta.inventory)).size,64);
  assert.throws(()=>first[0].entities[0].look.colors.push(0));
  assert.throws(()=>first[0].meta.inventory.push('copy'));
  for (const [i,packet] of first.entries()) {
    const peer=peers[i];
    assert.equal(packet.entities.length,60);
    assert.ok(packet.entities.every(row=>row.id%4===peer.id%4));
    assert.deepEqual(packet.meta.inventory,['bag-'+peer.id]);
    assert.ok(peer.ack(packet.revision));
  }
  // Different revision numbers can describe the same acknowledged public view.
  const repeat=peers[0].read();
  assert.ok(peers[0].ack(repeat.revision));
  assert.equal(peers[4].ack(repeat.revision),false);
  game.step();
  const next=peers.map(peer=>peer.read());
  assert.equal(next[0].base,2);
  assert.equal(next[4].base,1);
  assert.equal(next[0].moves,next[4].moves);
  assert.equal(new Set(next.map(p=>p.moves)).size,4);
  assert.throws(()=>{next[0].moves[0][1]=9;});
  assert.throws(()=>next[0].removed.push(99));
  for (const [i,packet] of next.entries()) {
    const replica=createGameReplica();
    assert.ok(replica.apply(wire(first[i])));
    if (i===0) assert.ok(replica.apply(wire(repeat)));
    assert.ok(replica.apply(wire(packet)));
    assert.deepEqual(replica.state.entities,game.state.entities.filter(row=>row.id%4===peers[i].id%4));
    assert.deepEqual(replica.state.meta,{score:1,inventory:['bag-'+peers[i].id]});
  }
  game.close();
});

test('same numbered bases with different visibility cannot leak additions, motion, removals or private metadata',()=>{
  const masks=[[9],[1,23,9],[12,3,9]];
  const game=createGameServer({...rules,spectatorDelay:1,
    initial:{entities:[1,12,23,3,9,77].map(entity),meta:{score:0,secret:'host'}},
    include:({id},row)=>masks[id].includes(row.id),
    describe:({id},state)=>({score:state.meta.score,inventory:id?['key-'+id]:[]}),
  });
  const a=game.join('a'),b=game.join('b'),observer=game.join('watch',{spectator:true});
  const first=[a,b].map(peer=>wire(peer.read()));
  assert.deepEqual(first[0].entities.map(row=>row.id),masks[1]);
  assert.deepEqual(first[1].entities.map(row=>row.id),masks[2]);
  assert.ok(a.ack(1) && b.ack(1));
  assert.equal(observer.read(),null);
  masks[1]=masks[2]=[9];
  game.step();
  const left=wire(a.read()),right=wire(b.read()),delayed=wire(observer.read());
  for (const [i,packet] of [left,right].entries()) {
    assert.deepEqual(packet.entities,[]);
    assert.deepEqual(packet.moves,[[9,1,9]]);
    assert.deepEqual(packet.removed,i===0?[1,23]:[12,3]);
    assert.deepEqual(packet.meta,{score:1,inventory:['key-'+(i+1)]});
  }
  assert.deepEqual(delayed.entities,[entity(9)]);
  assert.deepEqual(delayed.meta,{score:0,inventory:[]});
  assert.ok(a.ack(left.revision) && b.ack(right.revision));
  // Change the policy without advancing the clock. All reads must recheck it.
  masks[1]=[1,9];
  assert.deepEqual(a.read().entities,[{...entity(1),x:1}]);
  assert.deepEqual(b.read().entities,[]);
  assert.ok(a.disconnect());
  const back=game.resume('a'),fresh=wire(back.read());
  assert.notEqual(fresh.streamId,left.streamId);
  assert.equal(a.ack(3),false);
  assert.equal(a.read(),null);
  assert.equal(fresh.base,0);
  assert.deepEqual(fresh.entities.map(row=>row.id),[1,9]);
  assert.deepEqual(fresh.meta,{score:1,inventory:['key-1']});
  const replica=createGameReplica();
  assert.ok(replica.apply(fresh));
  assert.equal(replica.apply(left),false);
  assert.equal(b.read().base,right.revision);
  game.close();
});

test('a lost final ACK retries on the paused tick while stalled peers recover independently',()=>{
  const game=createGameServer(rules);
  const fast=game.join('fast'),blocked=game.join('blocked'),paused=game.join('paused');
  const peers=[fast,blocked,paused],views=peers.map(()=>createGameReplica());
  for (const [i,peer] of peers.entries()) {
    assert.ok(views[i].apply(wire(peer.read())));
    assert.ok(peer.ack(1));
  }
  let final,stale;
  for (let tick=1;tick<=20;tick++) {
    game.step();
    const packet=fast.read();
    assert.equal(packet.base,tick);
    assert.ok(views[0].apply(wire(packet)));
    if (tick<20) assert.ok(fast.ack(packet.revision));
    else final=packet; // The client applied the final packet but the ACK was lost.
    const dropped=blocked.read();
    if (tick===1) stale=dropped;
  }
  assert.equal(blocked.ack(stale.revision),false);
  const keyframe=blocked.read(),delta=paused.read(),retry=fast.read();
  assert.equal(keyframe.base,0);
  assert.equal(delta.base,1);
  assert.equal(retry.base,final.base);
  assert.equal(retry.tick,final.tick);
  assert.equal(retry.revision,final.revision+1);
  assert.equal(retry.moves,final.moves);
  for (const [i,packet] of [retry,keyframe,delta].entries()) {
    assert.ok(views[i].apply(wire(packet)));
    assert.ok(peers[i].ack(packet.revision));
    assert.deepEqual(views[i].state,game.state);
  }
  assert.equal(fast.ack(final.revision),false);
  assert.equal(views[1].apply(wire(stale)),false);
  blocked.resync();
  assert.equal(blocked.read().base,0);
  assert.equal(fast.read().base,retry.revision);
  assert.equal(paused.read().base,delta.revision);
  game.close();
});

test('different source ticks with identical revision numbers and IDs produce distinct deltas',()=>{
  const game=createGameServer({...rules,update:s=>({entities:s.entities.map(row=>({...row,x:1})),meta:null})});
  const a=game.join('a'),b=game.join('b');
  assert.ok(a.ack(a.read().revision));
  game.step();
  assert.ok(b.ack(b.read().revision));
  game.step();
  const before=a.read(),after=b.read();
  assert.equal(before.base,after.base);
  assert.deepEqual(before.moves,[[1,1,1],[2,1,2]]);
  assert.deepEqual(after.moves,[]);
  game.close();
});

test('evicting public projections does not evict a private ACK or accept malformed descriptions',()=>{
  let meta=null,called=false;
  const game=createGameServer({...rules,capacity:20,
    initial:{entities:Array.from({length:20},(_,i)=>entity(i+1)),meta:null},
    include:({id},row)=>id===row.id,describe:()=>meta,
  });
  const a=game.join('a'),first=a.read();
  for (let i=2;i<=20;i++) assert.deepEqual(game.join('p'+i).read().entities,[entity(i)]);
  const again=a.read();
  assert.notEqual(first.entities,again.entities);
  assert.deepEqual(first.entities,again.entities);
  assert.ok(a.ack(first.revision));
  const overhead=Buffer.byteLength(JSON.stringify({...game.state,meta:''}));
  const size=1024*1024-overhead;
  meta='é'.repeat(Math.floor(size/2))+'a'.repeat(size%2);
  assert.equal(a.read().meta,meta);
  meta+='x';
  assert.throws(()=>a.read(),/replication/);
  meta={get private(){called=true;return 1;}};
  assert.throws(()=>a.read(),/replication/);
  assert.equal(called,false);
  meta=null;
  const valid=a.read();
  assert.equal(valid.revision,4);
  assert.equal(valid.base,first.revision);
  game.close();
});

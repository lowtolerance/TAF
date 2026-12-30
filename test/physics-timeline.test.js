import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {createPhysicsFactory,createPhysicsTimeline,createPhysicsStream} from '@lowtolerance/taf/physics';

const wire = value => JSON.parse(JSON.stringify(value));
const action = (tick,player,sequence,x) => ({tick,player,sequence,input:{x,buttons:['jump']}});
function state(line) {
  const {worldId,revision,...snapshot} = line.model.world.snapshot();
  return {snapshot,actions:line.model.actions};
}
function advance(line,count) {
  for (let i=0; i<count; i++) assert.ok(line.advance());
}

async function scene(t,dimensions) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  const gravity = v(0,-12);
  const worldFactory = await createPhysicsFactory({dimensions,gravity});
  gravity[1] = 0;
  const recipe = {
    id:'jump-v1',
    create() {
      const world = worldFactory();
      world.box({type:'fixed',position:v(0,-.5),size:v(30,1,4)});
      const body = world.box({position:v(0,.6),size:v(1,1,1)});
      const pin = world.ball({type:'fixed',position:v(0,3),radius:.1});
      world.rope(pin,body,{length:3});
      return {world,body,actions:[]};
    },
    validate: input => Number.isFinite(input?.x) && input.buttons?.[0]==='jump',
    step({world,body,actions},commands) {
      for (const {tick,player,sequence,input} of commands) {
        actions.push([tick,player,sequence,input.x]);
        body.applyImpulse(v(input.x,2),v(.2,1,.1));
      }
      world.step();
    }
  };
  return options => {
    const line = createPhysicsTimeline({...recipe,...options});
    t.after(() => line.free());
    return line;
  };
}

for (const dimensions of [2,3]) {
  test(dimensions+'D • predictions settle once in tick, player and sequence order', async t => {
    const setup = await scene(t,dimensions), line = setup();
    const before = line.model;
    assert.equal(before.world.gravity[1],-12);
    const cmd = action(2,1,2,1);
    assert.ok(line.predict(cmd));
    cmd.input.x = 0;
    cmd.input.buttons.pop();
    assert.ok(line.predict(action(2,1,1,-1)));
    assert.ok(line.confirm(action(2,2,1,3)));
    assert.ok(line.confirm(action(2,1,1,2))); // changed before it was applied
    assert.equal(line.pending,1);
    advance(line,4);
    assert.deepEqual(line.model.actions,[[2,1,1,2],[2,1,2,1],[2,2,1,3]]);
    assert.ok(line.confirm({...cmd,input:{buttons:['jump'],x:1}}));
    assert.equal(line.pending,0);
    assert.equal(line.model,before);
    assert.equal(line.rollbacks,0);
    assert.equal(line.confirm(action(2,1,1,8)),false);
    assert.equal(line.predict(action(6,1,2,8)),false);
    assert.equal(line.reject(1,2),false);
    assert.equal(line.predict(action(4,3,1,8)),false);
    assert.ok(line.confirm(action(3,3,1,7))); // unpredicted remote action
    assert.equal(line.rollbacks,1);
    assert.deepEqual(line.model.actions.at(-1),[3,3,1,7]);
    assert.throws(() => before.body.position,/freed/);
  });

  test(dimensions+'D • late loopback correction replaces predicted motion and rebases replicas',async t=>{
    const setup = await scene(t,dimensions), serverLine = setup(), client = setup();
    const server = createServer(async (request,response) => {
      let input = '';
      for await (const chunk of request) input += chunk;
      const {sequence} = JSON.parse(input);
      // The host assigns the seat, execution tick and allowed impulse.
      const corrected = action(5,1,sequence,2);
      const ok = serverLine.confirm(corrected);
      response.writeHead(ok ? 200 : 409,{'Content-Type':'application/json'});
      response.end(JSON.stringify(corrected));
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(() => server.close());
    const stream = createPhysicsStream();
    const move = action(1,1,1,-4), follow = action(8,1,2,1);
    assert.ok(client.predict(move));
    assert.ok(client.predict(follow));
    const reply = await fetch('http://127.0.0.1:'+server.address().port,
      {method:'POST',body:JSON.stringify(move),signal:AbortSignal.timeout(10000)});
    assert.equal(reply.status,200);
    const delayed = await reply.json();
    assert.ok(serverLine.confirm(follow));
    advance(client,24);
    advance(serverLine,24);
    const first = stream.push(client.model.world.snapshot());
    assert.notDeepEqual(state(client).snapshot.bodies,state(serverLine).snapshot.bodies);
    assert.ok(client.confirm(delayed));
    assert.equal(client.rollbacks,1);
    assert.equal(client.pending,1);
    assert.deepEqual(state(client),state(serverLine));
    assert.equal(client.confirm(delayed),false);
    assert.ok(client.confirm(follow));
    assert.equal(client.rollbacks,1);
    stream.push(client.model.world.snapshot());
    assert.equal(stream.packet(first.sequence).kind,'full');
    advance(client,100);
    advance(serverLine,100);
    assert.deepEqual(state(client),state(serverLine));
  });

  test(dimensions+'D • restart restores confirmed motion, scheduled inputs and rejected identities',async t=>{
    const setup = await scene(t,dimensions), line = setup(), authority = setup();
    for (const cmd of [action(1,1,1,2),action(90,2,2,-4)]) {
      assert.ok(line.confirm(cmd));
      assert.ok(authority.confirm(cmd));
    }
    assert.ok(line.predict(action(4,2,1,2)));
    assert.ok(line.predict(action(5,1,2,1)));
    advance(line,56);
    advance(authority,56);
    assert.ok(line.reject(2,1));
    assert.equal(line.rollbacks,1);
    assert.equal(line.pending,1);
    assert.equal(line.confirm(action(4,2,1,2)),false);
    assert.notDeepEqual(state(line),state(authority));
    const save = line.save();
    assert.throws(() => save.commands[0].input.buttons.pop());
    assert.deepEqual(save.rejected,[{player:2,sequence:1}]);
    assert.equal(save.commands.length,2);
    assert.equal(save.tick,56);
    line.free();
    const saved = wire(save), restored = setup({saved});
    saved.commands[1].input.x = 5;
    assert.equal(restored.pending,0);
    assert.deepEqual(restored.save(),save);
    assert.deepEqual(state(restored),state(authority));
    assert.equal(restored.confirm(action(4,2,1,6)),false);
    assert.equal(restored.confirm(action(3,1,1,2)),false);
    advance(restored,84);
    advance(authority,84);
    assert.deepEqual(state(restored),state(authority));
    assert.deepEqual(restored.model.actions.at(-1),[90,2,2,-4]);
  });
}

test('timeline bounds input and history, validates saves and rejects incompatible recipes', async t => {
  const setup = await scene(t,2), good = action(1,1,1,3);
  for (const bad of [{id:''},{id:'x'.repeat(129)},{step:null},{validate:0},
    {maxTicks:0},{maxTicks:3601},{maxCommands:1.5},{maxCommands:4097}]) assert.throws(() => setup(bad));
  const line = setup({maxTicks:2,maxCommands:2});
  const cycle = {};
  cycle.inner = cycle;
  let reads = 0;
  for (const bad of [null,undefined,{}, {...good,player:0}, {...good,sequence:1.5},
    {...good,tick:0}, {...good,tick:3}, {...good,input:{x:2}},
    ...[NaN,Infinity,Symbol(),new Date(),cycle,Array(300),{get x(){reads++;return 1;}},
      'x'.repeat(4097)].map(data=>({...good,input:{...good.input,data}}))]) {
    assert.equal(line.confirm(bad),false);
    assert.equal(line.predict(bad),false);
  }
  assert.equal(reads,0);
  assert.ok(line.confirm(good));
  assert.ok(line.predict(action(2,1,2,1)));
  assert.ok(line.reject(1,2));
  assert.equal(line.rollbacks,0);
  assert.equal(line.confirm(action(2,2,1,1)),false);
  advance(line,2);
  assert.equal(line.advance(),false);
  const saved = line.save();
  for (const bad of [{version:2},{id:'new-level'},{tick:-1},{tick:3601},{tickRate:10},{dimensions:3},
    {commands:null},{rejected:null},{commands:[good,good]},{commands:[{...good,input:{}}]},
    {rejected:[{player:1,sequence:1}]},{rejected:[{player:0,sequence:1}]}]) {
    assert.throws(() => setup({saved:{...saved,...bad}}));
  }
  assert.throws(() => setup({saved,maxTicks:1}));
  assert.throws(() => setup({saved,maxCommands:1}));
  line.free();
  line.free();
  assert.throws(() => line.advance(),/freed/);
  assert.throws(() => line.confirm(good),/freed/);
  assert.throws(() => line.model,/freed/);
});

test('failed rollback frees the candidate and preserves the live solver, log and prediction',async t=>{
  const setup = await scene(t,2), disposed = [];
  const line = setup({
    step({world},commands) {
      if (commands.some(c=>c.input.x===3)) throw Error('invalid game command');
      world.step();
    },
    dispose(model) {disposed.push(model);model.world.free();}
  });
  const before = line.model;
  assert.ok(line.predict(action(1,1,1,4)));
  advance(line,3);
  const save = line.save();
  assert.throws(() => line.confirm(action(1,1,1,3)),/game command/);
  assert.equal(line.model,before);
  assert.equal(line.pending,1);
  assert.equal(line.rollbacks,0);
  assert.deepEqual(line.save(),save);
  assert.equal(disposed.length,1);
  assert.throws(() => disposed[0].body.position,/freed/);
  assert.ok(line.confirm(action(2,1,1,1)));
  assert.equal(line.pending,0);
  assert.equal(line.rollbacks,1);
  assert.equal(disposed[1],before);
  line.free();
  line.free();
  assert.equal(disposed.length,3);
  const wrong = setup({step:()=>{}});
  assert.throws(() => wrong.advance(),/exactly once/);
  assert.throws(() => wrong.advance(),/freed/);
});

for (const dimensions of [2,3]) test(dimensions+'D • bounded catch-up mirrors new live commands and swaps without further simulation', async t=>{
  const setup = await scene(t,dimensions);
  let calls = 0;
  const step = (model,commands) => {
    calls++;
    for (const cmd of commands) {
      model.actions.push(cmd);
      const impulse = [cmd.input.x,1,.3].slice(0,dimensions);
      model.body.applyImpulse(impulse);
    }
    model.world.step();
  };
  const line = setup({step}), reference = setup({step});
  const prediction = action(73,1,1,3), corrected = action(78,1,1,-2);
  advance(line,72);
  const visible = line.model;
  assert.equal(line.prepare(corrected),false);
  assert.ok(line.predict(prediction));
  assert.equal(line.prepare(prediction),false);
  assert.ok(line.prepare(corrected));
  assert.equal(line.prepare(corrected),false);
  assert.equal(line.preparing,true);
  assert.equal(calls,72);
  assert.ok(reference.confirm(corrected));
  for (let i=0;i<18;i++) {
    // These are submitted while an earlier action is still being corrected.
    if (i===1) {
      const next = action(78,2,2,4);
      assert.ok(line.predict(next));
      assert.ok(line.confirm(next));
      assert.ok(reference.confirm(next));
    }
    if (i===2) {
      const extra = action(76,2,1,-1);
      assert.ok(line.confirm(extra));
      assert.ok(reference.confirm(extra));
    }
    if (i===3) {
      assert.ok(line.predict(action(79,1,2,4)));
      assert.ok(line.reject(1,2));
    }
    line.advance();
    const start = calls;
    assert.equal(line.catchUp(5),i===17);
    assert.equal(calls-start,5);
    assert.equal(line.model,visible);
    assert.equal(line.pending,1);
    assert.equal(line.rollbacks,0);
  }
  const before = calls;
  assert.ok(line.confirm(wire(corrected)));
  assert.equal(calls,before);
  assert.equal(line.preparing,false);
  assert.equal(line.rollbacks,1);
  assert.equal(line.pending,0);
  assert.throws(()=>visible.body.position,/freed/);
  advance(reference,line.tick);
  assert.deepEqual(state(line),state(reference));
  advance(line,30);
  advance(reference,30);
  assert.deepEqual(state(line),state(reference));
});

test('prepared corrections are retired on cancellation, failed replay, other rollbacks and free',async t=>{
  const setup = await scene(t,2);
  const disposed = [];
  const line = setup({
    step({world},commands) {
      if (commands.some(c=>c.input.x===99)) throw Error('unavailable');
      world.step();
    },
    dispose(model) { disposed.push(model); model.world.free(); }
  });
  assert.equal(line.catchUp(1),false);
  assert.throws(()=>line.catchUp(0));
  const predicted = action(1,1,1,1), correction = action(1,1,1,2);
  assert.ok(line.predict(predicted));
  const original = line.model;
  advance(line,15);
  assert.ok(line.prepare(action(1,1,1,99)));
  assert.throws(()=>line.catchUp(6),/unavailable/);
  assert.equal(disposed.length,1);
  assert.equal(line.model,original);
  assert.equal(line.preparing,false);
  assert.ok(line.prepare(correction));
  assert.ok(line.cancelPreparation());
  assert.equal(line.cancelPreparation(),false);
  assert.equal(disposed.length,2);
  assert.ok(line.prepare(correction));
  assert.ok(line.catchUp(16));
  assert.ok(line.confirm(action(8,2,1,1)));
  assert.equal(line.preparing,false);
  assert.equal(disposed.length,4);
  assert.equal(line.pending,1);
  assert.ok(line.prepare(correction));
  assert.ok(line.confirm(predicted));
  assert.equal(disposed.length,5);
  assert.equal(line.rollbacks,1);
  assert.ok(line.predict(action(16,1,2,2)));
  assert.ok(line.prepare(action(17,1,2,1)));
  line.free();
  assert.equal(new Set(disposed).size,7);
  for (const state of disposed) assert.throws(()=>state.body.position,/freed/);
});

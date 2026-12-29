import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parser} from './engine.js';
import {catalog,workspace} from './storage.js';
import {createQuake} from './index.js';
import {meter} from './baseline.js';
import {decodePixels} from './web-pixels.js';
import {deflateSync} from 'node:zlib';

async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'tafq-unit-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'id1'));
  const pak=Buffer.alloc(76);
  pak.write('PACK');
  pak.writeUInt32LE(12,4);
  pak.writeUInt32LE(64,8);
  const file=join(root,'id1','pak0.pak');
  await writeFile(file,pak);
  return {root,file,pak};
}

test('engine framing accepts pipe splits and rejects bad lengths before allocating',()=>{
  const seen=[];
  const read=parser(8,(type,bytes)=>seen.push([type,bytes.length]));
  const stream=Buffer.from('5200000000430000000049080000000001020304050607410400000001020304','hex');
  for(const byte of stream) read(Buffer.of(byte));
  assert.deepEqual(seen,[['R',0],['C',0],['I',8],['A',4]]);
  for(const hex of ['4103000000','49ffffffff','5800000000','5405000000','5300000000'])
    assert.throws(()=>parser(8,()=>{})(Buffer.from(hex,'hex')),/Malformed/);
});

test('browser refuses invalid dimensions and truncated or oversized inflations',async()=>{
  const head=Buffer.of(1,64,1,200,0);
  await assert.rejects(decodePixels(Buffer.alloc(6)),/Invalid/);
  await assert.rejects(decodePixels(Buffer.of(1,0,0,0,0,1)),/resolution/);
  for(const size of [64767,64769]) {
    const bytes=Buffer.concat([head,deflateSync(Buffer.alloc(size))]);
    await assert.rejects(decodePixels(bytes));
  }
});

test('caller workspaces isolate writes, skip incomplete saves and separate data versions',async t=>{
  const {root,file,pak}=await fixture(t);
  const data=await catalog(root);
  const a=await workspace(data,root,'../../u');
  const b=await workspace(data,root,'v');
  t.after(()=>Promise.all([a.remove(),b.remove()]));
  const save=join(a.cwd,'id1','taf.sav');
  await writeFile(save,'5\nfixture\n{}\n');
  await a.save();
  await writeFile(save,'5\ntruncated');
  await assert.rejects(a.save(),/Incomplete/);
  assert.equal(await a.restore(),true);
  assert.equal(await readFile(save,'utf8'),'5\nfixture\n{}\n');
  assert.equal(await b.restore(),false);
  pak[30]=1;
  await writeFile(file,pak);
  const changed=await catalog(root);
  assert.notEqual(changed.version,data.version);
  assert.equal((await readFile(join(a.cwd,'id1','pak0.pak')))[30],0);
  await writeFile(file,Buffer.alloc(20));
  await assert.rejects(catalog(root),/directory/);
});

test('denied launches, missing engine, concurrent reservations and lobby shutdown release readers',async t=>{
  const {root}=await fixture(t);
  const options={engine:join(root,'missing'),dataDir:root,saveDir:root};
  await assert.rejects(createQuake({...options,game:'../id1'}),/Invalid game/);
  await assert.rejects(createQuake({...options,map:'start;other'}),/Invalid map/);
  await assert.rejects(createQuake({...options,port:65535}),/limits/);
  const game=await createQuake(options);
  const {session}=meter('ansi');
  t.after(async()=>{session.close();await game.close();});
  const caller={id:'private'};
  await assert.rejects(game.watch(session,caller,1),/unavailable/);
  await assert.rejects(game.play(session,caller,{rule:'foo'}),/mode/);
  const missing=game.play(session,caller);
  await assert.rejects(game.play(session,caller),/Already/);
  await assert.rejects(missing,/ENOENT/);
  await assert.rejects(game.play(session,caller,{rule:'dm'}),/ENOENT/);
  assert.equal(game.occupied(),0);
  const lobby=game.run(session,caller);
  assert.equal(session.reading,true);
  await game.close();
  await lobby;
  assert.equal(session.reading,false);
  assert.equal(session.closed,false);
});

test('room settings reject missing maps and invalid seat leases before launch',async t=>{
  const {root}=await fixture(t);
  const base={engine:'unused',dataDir:root,saveDir:root};
  for(const rotation of [{dm:[]},{coop:['missing']},{team:['a;quit']}])
    await assert.rejects(createQuake({...base,rotation}),/Invalid map rotation/);
  for(const reconnectMs of [-1,120001,Infinity])
    await assert.rejects(createQuake({...base,reconnectMs}),/Invalid engine limits/);
  const game=await createQuake({...base,reconnectMs:0});
  const {session}=meter('ansi');
  t.after(async()=>{session.close();await game.close();});
  const caller={id:'A'};
  assert.equal(game.capacity,8);
  assert.equal(game.advance('dm'),false);
  assert.deepEqual(game.standings(caller).map(r=>r.rule),['dm','coop','team']);
  const task=game.run(session,caller);
  const press=async ch=>{
    session.post({name:'char',ch});
    await new Promise(resolve=>setImmediate(resolve));
    return session.screen.ch.join('');
  };
  assert.match(await press('b'),/MATCHES \/ DEATHMATCH/);
  assert.match(await press('b'),/MATCHES \/ CO-OP/);
  assert.match(await press('b'),/MATCHES \/ TEAMS/);
  assert.match(await press('q'),/TAF \/ 1.7/);
  await press('q');
  await task;
});

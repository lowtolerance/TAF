import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {inputQueue,frameScheduler} from '../../src/dev/web/responsive.js';

test('first key sends immediately; rapid keys batch without loss or crossing resize', async () => {
  const session = {}, sent = [], release = [];
  const push = inputQueue(()=>session, (s,data) => {
    assert.equal(s,session); sent.push(data);
    return new Promise(resolve=>release.push(resolve));
  }, assert.fail);
  const key = ch=>({type:'keys',keys:[{name:'char',ch}]});
  push(key('a'));
  assert.equal(sent.length,1);
  const burst = '0123456789'.repeat(20);
  for (const ch of burst) push(key(ch));
  push({type:'resize',cols:132,rows:43});
  push(key('z'));
  while (release.length) { release.shift()(); await turn(); }
  assert.deepEqual(sent.map(d=>d.type),['keys','keys','keys','resize','keys']);
  assert.equal(sent.filter(d=>d.type==='keys').flatMap(d=>d.keys).map(k=>k.ch).join(''),'a'+burst+'z');
  assert.ok(sent.every(d=>d.type!=='keys'||d.keys.length<=128));
});

test('a replaced session never receives old queued keys', async () => {
  let session = {}, release;
  const sent = [];
  const push = inputQueue(()=>session,(s,data)=>{sent.push([s,data]);return new Promise(r=>release=r)},assert.fail);
  push({type:'keys',keys:[{name:'enter'}]});
  push({type:'keys',keys:[{name:'escape'}]});
  session={};
  push({type:'keys',keys:[{name:'up'}]});
  release(); await turn();
  assert.equal(sent.length,2);
  assert.equal(sent[1][0],session);
  assert.equal(sent[1][1].keys[0].name,'up');
  release(); await turn();
});

test('animation bursts paint only the newest snapshot, once per display frame', () => {
  const callbacks=[], painted=[];
  let latest=0;
  const schedule=frameScheduler(fn=>callbacks.push(fn),()=>painted.push(latest));
  for(let i=1;i<=100;i++){latest=i;schedule();}
  assert.equal(callbacks.length,1);
  callbacks.shift()();
  assert.deepEqual(painted,[100]);
  latest=101; schedule(); callbacks.shift()();
  assert.deepEqual(painted,[100,101]);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {inputQueue,frameScheduler,changedRows, blockRects} from '../../src/dev/web/responsive.js';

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
  for (let cols=20;cols<=132;cols++) push({type:'resize',cols,rows:43});
  push(key('z'));
  while (release.length) { release.shift()(); await turn(); }
  assert.deepEqual(sent.map(d=>d.type),['keys','keys','keys','resize','keys']);
  assert.deepEqual(sent[3],{type:'resize',cols:132,rows:43});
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

test('slow preview HTTP coalesces adjacent moves only within one revision', async () => {
  const session = {}, sent = [], release = [];
  const push = inputQueue(()=>session,(_,data)=>{
    sent.push(data);
    return new Promise(resolve=>release.push(resolve));
  },assert.fail);
  const mouse = (action,col,revision=1)=>({type:'mouse',event:{action,col,revision}});
  const keys = {type:'keys',keys:[{name:'left'}]};
  push(mouse('press',0));
  for (let i=1; i<=1040; i++) push(mouse('move',i%80));
  push(keys);
  push(mouse('move',4));
  push(mouse('move',5,2));
  push(mouse('release',7,2));
  while (release.length) { release.shift()(); await turn(); }
  assert.deepEqual(sent,[mouse('press',0),mouse('move',1),mouse('move',0),keys,mouse('move',4),
    mouse('move',5,2),mouse('release',7,2)]);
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

test('wide preview skips static rows and invalidates inherited styles, blink and both cursors', () => {
  const a = {cols:160,rows:50,ch:Array(8000).fill(' '),styles:[[0,1,0,0]],cursor:{visible:false}};
  const rows = (b, blink=false) => [...changedRows(a,b,blink)].flatMap((v,i)=>v?[i]:[]);
  assert.equal(rows({...a,cols:80}).length,50);
  assert.deepEqual(rows(a),[]);
  const b = structuredClone(a);
  b.ch.splice(321,2,'界','');
  assert.deepEqual(rows(b),[2]);
  b.styles.push([159,2,0,0],[321,1,0,0]);
  assert.deepEqual(rows(b),[0,1,2]);
  a.styles.push([640,1,0,16],[800,1,0,0]);
  a.cursor = {visible:true,x:0,y:6};
  assert.deepEqual(rows({...a,cursor:{visible:true,x:1,y:7}},true),[4,6,7]);
});

test('block glyphs fill exact parts of a cell without seams or overlap', () => {
  assert.deepEqual(blockRects('█',3,4,9,19),[[3,4,9,19]]);
  assert.deepEqual(blockRects('▀',3,4,9,19),[[3,4,9,10]]);
  assert.deepEqual(blockRects('▄',3,4,9,19),[[3,14,9,9]]);
  assert.deepEqual(blockRects('▌',3,4,9,19),[[3,4,5,19]]);
  assert.deepEqual(blockRects('▐',3,4,9,19),[[8,4,4,19]]);
  assert.deepEqual(blockRects('▚',0,0,10,20),[[0,0,5,10],[5,10,5,10]]);
  assert.deepEqual(blockRects('\u{1fb00}',0,0,10,21),[[0,0,5,7]]);
  assert.deepEqual(blockRects('\u{1fb3b}',0,0,10,21),[[5,0,5,7],[0,7,10,14]]);
  for (const glyph of [' ','A','─','▒','\u{1fb3c}']) assert.equal(blockRects(glyph,0,0,10,20),undefined);

  // Each pair of complements tiles an awkward cell size exactly once.
  const sextants = Array.from({length:60},(_,i) => String.fromCodePoint(0x1fb00+i));
  const pairs = [['▘','▟'],['▝','▙'],['▖','▜'],['▗','▛'],['▚','▞'],['▀','▄'],['▌','▐'],
    ...sextants.map((glyph,i) => [glyph,sextants[59-i]])];
  for (const pair of pairs) for (const [w,h] of [[7,17],[9,20],[1,3]]) {
    const painted = new Uint8Array(w*h);
    for (const [x,y,rw,rh] of pair.flatMap(glyph => blockRects(glyph,0,0,w,h)))
      for (let j=y; j<y+rh; j++) for (let i=x; i<x+rw; i++) painted[j*w+i]++;
    assert.ok(painted.every(n => n === 1),pair.join('')+' at '+w+'x'+h);
  }
});

test('eighth blocks fill whole cells and meet their neighbors', () => {
  assert.deepEqual(blockRects('▄',0,0,8,16),[[0,8,8,8]]);
  assert.deepEqual([...'▁▂▃▅▆▇'].map(ch => blockRects(ch,2,3,8,16)[0]),
    [[2,17,8,2],[2,15,8,4],[2,13,8,6],[2,9,8,10],[2,7,8,12],[2,5,8,14]]);
  assert.deepEqual([...'▉▊▋▍▎▏'].map(ch => blockRects(ch,0,0,8,16)[0][2]),[7,6,5,3,2,1]);
  assert.deepEqual([blockRects('▕',0,0,8,16),blockRects('▔',0,0,8,16),blockRects('▏',5,5,3,3)],
    [[[7,0,1,16]],[[0,0,8,2]],[[5,5,1,3]]]);
});

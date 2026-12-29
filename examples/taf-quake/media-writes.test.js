import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mediaWrites} from './media-writes.js';

function fixture(t){
  t.mock.timers.enable({apis:['setTimeout']});
  const log=[],ws=new EventEmitter();
  ws.send=data=>log.push(data);
  const media=mediaWrites({cork:()=>log.push('hold'),uncork:()=>log.push('flush')},ws);
  return {log,ws,media};
}

test('paired audio and video retain message boundaries and one flush',t=>{
  const {log,media}=fixture(t);
  media.audio('a'); media.audio('b'); media.video('v');
  t.mock.timers.tick(20);
  media.video('next');
  assert.deepEqual(log,['hold','a','b','v','flush','next']);
});
test('sound does not wait indefinitely for video or extend the deadline',t=>{
  const {log,media,ws}=fixture(t);
  media.audio(1); t.mock.timers.tick(7); media.audio(2);
  t.mock.timers.tick(1);
  media.audio(3); ws.emit('close'); t.mock.timers.tick(10);
  assert.deepEqual(log,['hold',1,2,'flush','hold',3,'flush']);
});
test('a send error releases the pending batch',t=>{
  const {media,log,ws}=fixture(t);
  ws.send=()=>{throw Error('offline');};
  assert.throws(()=>media.audio(1),/offline/);
  assert.deepEqual(log,['hold','flush']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createAudio} from './index.js';
const active = new Map();
const adapter = {start(key,id,end){active.set(key,end);},stop(key){active.delete(key);}};
const options = {granted:true,consent:true,effects:true,assets:['app.open'],adapter,limit:1};
test('default silence and independent policy gates',()=>{
  assert.equal(createAudio().play('app.open').active,false);
  for (const key of ['granted','consent','effects','adapter'])
    assert.equal(createAudio({...options,[key]:false}).play('app.open').active,false);
  assert.equal(createAudio(options).play('../x').active,false);
  assert.equal(active.size,0);
});
test('limits, completion, mute, disconnect and teardown stay session local',()=>{
  const ctl = new AbortController();
  const a = createAudio({...options,signal:ctl.signal}), b = createAudio(options);
  const first = a.play('app.open'), other = b.play('app.open');
  assert.equal(a.play('app.open').active,false);
  const [key,end] = active.entries().next().value;
  active.delete(key);
  end();
  assert.equal(first.active,false);
  assert.equal(a.play('app.open').active,true);
  a.mute();
  assert.equal(a.play('app.open').active,false);
  assert.equal(other.active,true);
  a.mute(false);
  a.play('app.open');
  ctl.abort();
  assert.equal(a.supported,false);
  b.dispose();
  other.stop();
  assert.equal(active.size,0);
});
test('backend loss settles handles silently',()=>{
  const a = createAudio({...options,adapter:{...adapter,start(){throw Error('lost');}}});
  assert.equal(a.play('app.open').active,false);
  assert.equal(a.supported,false);
});

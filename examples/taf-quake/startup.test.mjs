import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {startupAssets,representation} from './startup-assets.js';
import {startup} from './startup.js';
import {setTimeout as delay} from 'node:timers/promises';

test('versioned client is mount relative, immutable and encoding aware',()=>{
  const build=text=>startupAssets([{path:'out/client.js',contents:Buffer.from(text)}],'<script src="./client.js"></script>');
  const files=build('first');
  const route=files.get('/').raw.match(/\.([^"]+)/)[1];
  assert.match(route,/^\/client-[a-f0-9]{24}\.js$/);
  assert.ok(!build('second').has(route));
  const asset=files.get(route);
  const {body,headers}=representation(asset,'br, gzip');
  assert.equal(gunzipSync(body).toString(),'first');
  assert.match(headers['Cache-Control'],/immutable/);
  assert.equal(headers.Vary,'Accept-Encoding');
  for(const value of ['br','gzip;q=0','gzip;q=0.0','identity']){
    assert.equal(representation(asset,value).body.toString(),'first');
  }
  for(const key of ['/','/client.js'])assert.equal(representation(files.get(key)).headers['Cache-Control'],'no-store');
});

test('lobby paint never hides game progress, first frame clears timeout',async()=>{
  const panel={},stage={},back={};
  const ui=startup(panel,stage,back,()=>{},10);
  ui.connected();
  ui.paint('lobby');
  assert.ok(panel.hidden);
  ui.progress('Starting engine…',1);
  ui.paint('lobby');
  assert.equal(panel.hidden,false);
  ui.paint('game');
  await delay(25);
  assert.ok(panel.hidden);
  assert.ok(back.hidden);
});
test('slow connection offers explicit retry and can still recover',async()=>{
  let count=0;
  const panel={},stage={},back={};
  const ui=startup(panel,stage,back,()=>count++,5);
  await delay(20);
  assert.equal(back.hidden,false);
  back.onclick();
  assert.equal(count,1);
  ui.paint('lobby');
  assert.ok(panel.hidden);
  ui.fail('Connection closed');
  assert.equal(panel.hidden,false);
  assert.equal(back.hidden,false);
});

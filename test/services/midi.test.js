import test from 'node:test';
import assert from 'node:assert/strict';
import {createMidiInput} from '@lowtolerance/taf/midi';

test('the app sees only normalized channel events and session-local port numbers', () => {
  const host = createMidiInput(), {service} = host, events = [];
  assert.deepEqual(Object.keys(service).sort(),['connected','notes','subscribe']);
  assert.equal(service.connected,false);
  service.subscribe(event => events.push(event));
  const a = host.connect(), b = host.connect();
  assert.equal(service.connected,true);
  for (const bytes of [null,'123',[],[0x90,60],[0x90,60,128],[0x90,1.5,2],[0x90,1,-1],
    [0x90,60,127,1],[0x90,60,1,0x80,60,0],[0x190,60,1],[0xc0,2,0],[0xf0,1,0xf7],
    [0xf0,42,1],[0xf8,1,2],[2,3,4]]) a.receive(bytes);
  a.receive(Uint8Array.of(0x9f,127,127));
  b.receive([0xb0,1,33]);
  b.receive([0xe0,0,0]);
  b.receive([0xe0,0,64]);
  b.receive([0xe0,127,127]);
  assert.deepEqual(events,[
    {type:'connect',port:1},{type:'connect',port:2},
    {type:'noteon',port:1,channel:16,note:127,velocity:127},
    {type:'control',port:2,channel:1,control:1,value:33},
    {type:'pitchbend',port:2,channel:1,value:-8192},
    {type:'pitchbend',port:2,channel:1,value:0},
    {type:'pitchbend',port:2,channel:1,value:8191},
  ]);
  assert.ok(events.every(Object.isFrozen));
  const snapshot = service.notes;
  assert.ok(Object.isFrozen(snapshot) && Object.isFrozen(snapshot[0]));
  host.close();
  assert.equal(snapshot.length,1);
  assert.deepEqual(service.notes,[]);
  assert.equal(service.connected,false);
});

test('hold, retrigger and release are per port, channel and note', () => {
  const host = createMidiInput(), a = host.connect(), b = host.connect(), events = [];
  host.service.subscribe(event => events.push(event));
  a.receive([0xb0,64,64]);
  for (const p of [a,b]) {
    p.receive([0x90,60,89]);
    p.receive([0x91,60,77]);
    p.receive([0x80,60,12]);
    p.receive([0x91,60,0]);
  }
  assert.deepEqual(host.service.notes,[{port:a.id,channel:1,note:60,velocity:89,sustained:true}]);
  a.receive([0x90,60,80]);
  assert.deepEqual(events.slice(-2),[
    {type:'noteoff',port:a.id,channel:1,note:60,velocity:12},
    {type:'noteon',port:a.id,channel:1,note:60,velocity:80},
  ]);
  a.receive([0x80,60,11]);
  a.receive([0xb0,64,63]);
  assert.equal(events.at(-2).velocity,11);
  assert.deepEqual(host.service.notes,[]);
  a.receive([0x90,5,10]);
  a.receive([0xb0,64,127]);
  a.receive([0xb0,123,0]);
  assert.equal(host.service.notes[0].sustained,true);
  a.receive([0xb0,121,0]);
  assert.deepEqual(host.service.notes,[]);
  a.receive([0x90,5,10]);
  a.receive([0xb0,64,127]);
  a.receive([0xb0,120,0]);
  assert.deepEqual(host.service.notes,[]);
  host.close();
});

test('loss of a host or port drains held notes and revokes stale handles', () => {
  const controller = new AbortController(), host = createMidiInput({signal:controller.signal});
  const a = host.connect(), b = host.connect(), events = [];
  const fail = host.service.subscribe(() => { throw Error('observer'); });
  const log = event => events.push(event);
  const off = host.service.subscribe(log);
  host.service.subscribe(log);
  off(); off();
  for (const port of [a,b]) {
    port.receive([0xb0,64,127]);
    port.receive([0x90,61,1]);
    port.receive([0x90,61,0]);
  }
  a.disconnect(); a.disconnect();
  a.receive([0x90,61,1]);
  assert.deepEqual(events.map(e=>e.type),['control','noteon','control','noteon','noteoff','disconnect']);
  assert.equal(host.service.notes[0].port,b.id);
  host.release();
  assert.ok(host.service.connected);
  assert.deepEqual(host.service.notes,[]);
  b.receive([0x90,1,1]);
  b.receive([0x90,1,0]);
  assert.deepEqual(host.service.notes,[]);
  b.receive([0x90,2,1]);
  controller.abort();
  assert.deepEqual(events.slice(-2).map(e=>e.type),['noteoff','disconnect']);
  const count = events.length;
  b.receive([0x90,61,1]);
  host.close(); fail();
  assert.equal(events.length,count);
  assert.throws(() => host.connect(),/closed/);
  assert.throws(() => createMidiInput({signal:controller.signal}).connect(),/closed/);
});

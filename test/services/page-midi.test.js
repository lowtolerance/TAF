import test from 'node:test';
import assert from 'node:assert/strict';
import {createPageMidi} from '@lowtolerance/taf/web/midi';

const click = {type:'click',isTrusted:true};
const settle = () => new Promise(resolve=>setImmediate(resolve));
class Target {
  listeners = new Map();
  addEventListener(name,fn) {
    if (!this.listeners.has(name)) this.listeners.set(name,new Set());
    this.listeners.get(name).add(fn);
  }
  removeEventListener(name,fn) { this.listeners.get(name)?.delete(fn); }
  fire(name,data) { for (const fn of this.listeners.get(name) ?? []) fn({data}); }
  get count() { return [...this.listeners.values()].reduce((n,set)=>n+set.size,0); }
}
function fixture() {
  const window = new Target(), document = Object.assign(new Target(),{defaultView:window,hidden:false});
  const input = Object.assign(new Target(),{
    state:'connected', connection:'closed', opens:0, closes:0,
    async open() { this.opens++; this.connection = 'open'; },
    async close() { this.closes++; this.connection = 'closed'; },
  });
  const access = new Target(), requests = [];
  access.inputs = new Map([['private-id',input]]);
  Object.defineProperty(access,'outputs',{get(){throw Error('outputs forbidden');}});
  const navigator = {
    userActivation:{isActive:true},
    async requestMIDIAccess(options) { requests.push(options); return access; },
  };
  return {window,document,input,access,navigator,requests};
}

test('no automatic permission, synthetic gestures, repeated keydowns or SysEx grants', async () => {
  const f = fixture(), midi = createPageMidi(f);
  assert.equal(createPageMidi({}).supported,false);
  assert.equal(midi.running,false);
  assert.equal(midi.service.connected,false);
  for (const event of [undefined,{}, {...click,isTrusted:false}, {...click,type:'mousemove'},
    {...click,type:'keydown',repeat:true}]) assert.equal(await midi.start(event),false);
  f.navigator.userActivation.isActive = false;
  assert.equal(await midi.start(click),false);
  f.navigator.userActivation.isActive = true;
  f.document.hidden = true;
  assert.equal(await midi.start(click),false);
  assert.deepEqual(f.requests,[]);
  f.document.hidden = false;
  f.access.sysexEnabled = true;
  assert.equal(await midi.start(click),false);
  assert.deepEqual(f.requests,[{sysex:false}]);
  assert.equal(f.input.opens,0);
  f.access.sysexEnabled = false;
  const request = f.navigator.requestMIDIAccess;
  f.navigator.requestMIDIAccess = () => { throw Error('denied'); };
  assert.equal(await midi.start(click),false);
  f.navigator.requestMIDIAccess = async () => { throw Error('declined'); };
  assert.equal(await midi.start(click),false);
  f.navigator.requestMIDIAccess = request;
  const opening = midi.start({...click,type:'keydown'});
  assert.equal(opening,midi.start(click));
  assert.ok(await opening);
  assert.equal(f.requests.length,2);
  midi.close();
  assert.equal(await midi.start(click),false);
});

test('hotplug, blur, hide and teardown release notes without touching output ports', async () => {
  const f = fixture(), controller = new AbortController();
  const midi = createPageMidi({...f,signal:controller.signal}), events = [];
  midi.service.subscribe(e=>events.push(e));
  f.access.inputs.clear();
  assert.ok(await midi.start(click));
  assert.ok(midi.running && !midi.service.connected);
  f.access.inputs.set('another private id',f.input);
  f.access.fire('statechange');
  f.access.fire('statechange');
  await settle();
  assert.equal(f.input.opens,1);
  assert.deepEqual(events,[{type:'connect',port:1}]);
  const press = () => f.input.fire('midimessage',Uint8Array.of(0x90,55,80));
  press();
  f.window.fire('blur');
  press();
  assert.deepEqual(midi.service.notes,[]);
  f.window.fire('focus');
  press();
  f.document.hidden = true;
  f.document.fire('visibilitychange');
  press();
  assert.deepEqual(midi.service.notes,[]);
  f.document.hidden = false;
  f.document.fire('visibilitychange');
  press();
  f.input.state = 'disconnected';
  f.access.fire('statechange');
  assert.equal(midi.service.connected,false);
  assert.deepEqual(events.slice(-2).map(e=>e.type),['noteoff','disconnect']);
  f.input.state = 'connected';
  f.access.fire('statechange');
  await settle();
  assert.deepEqual(events.at(-1),{type:'connect',port:2});
  press();
  f.window.fire('pagehide');
  assert.equal(midi.running,false);
  assert.ok(await midi.start(click));
  press();
  controller.abort();
  midi.close();
  await settle();
  assert.equal(f.input.closes,f.input.opens);
  for (const target of [f.window,f.document,f.access,f.input]) assert.equal(target.count,0);
  assert.equal(midi.service.connected,false);
  assert.deepEqual(midi.service.notes,[]);
  assert.equal(await midi.start(click),false);
});

test('cancellation wins over a late permission response and pending device open', async () => {
  const f = fixture(), midi = createPageMidi(f);
  let grant, open;
  const request = f.navigator.requestMIDIAccess;
  f.navigator.requestMIDIAccess = () => new Promise(resolve=>{grant=resolve;});
  const pending = midi.start(click);
  f.window.fire('pagehide');
  f.navigator.requestMIDIAccess = request;
  f.input.open = () => new Promise(resolve=>{open=resolve;});
  const next = midi.start(click);
  grant(f.access);
  assert.equal(await pending,false);
  await settle();
  midi.close();
  open();
  assert.equal(await next,false);
  await settle();
  assert.equal(f.input.closes,1);
  assert.equal(f.input.count + f.access.count,0);
  assert.equal(midi.running,false);
});

test('two opted-in mounts share a device without sharing app state or closing it early', async () => {
  const f = fixture(), a = createPageMidi(f), b = createPageMidi(f);
  await Promise.all([a.start(click),b.start(click)]);
  assert.equal(f.input.opens,1);
  assert.equal(f.input.count,2);
  f.input.fire('midimessage',[0x90,44,11]);
  a.close();
  await settle();
  assert.equal(f.input.closes,0);
  assert.equal(f.input.count,1);
  assert.deepEqual(a.service.notes,[]);
  assert.equal(b.service.notes.length,1);
  b.close();
  await settle();
  assert.equal(f.input.closes,1);
  assert.equal(f.input.count,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createEventDecoder } from '@lowtolerance/taf/term/events';

const layout = () => ({cols:300,rows:120,revision:4});
const char = ch => ({kind:'key',key:{name:'char',ch}});
const press = {kind:'pointer',action:'press',button:0,deltaRows:0,
  col:162,row:96,revision:4,shift:false,alt:false,ctrl:false};
const legacy = (code,col=162,row=96) => Buffer.of(27,91,77,32+code,33+col,33+row);

function read(parts, options) {
  const events = [];
  const decoder = createEventDecoder(event => events.push(event),layout,options);
  for (const part of parts) decoder.write(part);
  decoder.reset();
  return events;
}

test('normal tracking keeps binary coordinates out of both character decoders at every split', () => {
  // 0xc3 0x81 is a single UTF-8 code point but two independent coordinates.
  for (const encoding of ['utf8','cp437']) {
    const letter = encoding === 'utf8' ? Buffer.from('é') : Buffer.of(0x82);
    const bytes = Buffer.concat([letter,legacy(28),legacy(3),legacy(64,222,119),
      legacy(65,0,0),Buffer.from('\x1b[A'),letter]);
    const expected = [char('é'),{...press,shift:true,alt:true,ctrl:true},
      {...press,action:'release'},
      {...press,action:'wheel',button:null,deltaRows:-1,col:222,row:119},
      {...press,action:'wheel',button:null,deltaRows:1,col:0,row:0},
      {kind:'key',key:{name:'up'}},char('é')];
    for (const pointer of ['legacy','sgr']) {
      for (let i=0; i<=bytes.length; i++)
        assert.deepEqual(read([bytes.subarray(0,i), bytes.subarray(i)],{encoding,pointer}),expected);
      assert.deepEqual(read(Array.from(bytes,b => Uint8Array.of(b)),{encoding,pointer}),expected);
    }
  }
});

test('SGR reaches the full grid and normal releases remember non-primary presses', () => {
  const text = '\x1b[<0;300;120M\x1b[<0;300;120m' +
    Buffer.concat([legacy(2),legacy(3)]).toString('latin1');
  const corner = {...press,col:299,row:119};
  assert.deepEqual(read([...text],{pointer:'sgr'}),[
    corner,{...corner,action:'release'},{...press,button:2},{...press,action:'release',button:2},
  ]);
});

test('out-of-bounds, motion, horizontal wheel and unsupported protocols produce no shortcuts', () => {
  const bytes = Buffer.concat([Buffer.from('a\x1b[<0;301;120M\x1b[<65;1;1m'),legacy(0,-1,0),
    legacy(0,0,120),legacy(32),legacy(66),legacy(128),Buffer.from('b')]);
  const rejected = [];
  assert.deepEqual(read([bytes],{pointer:'sgr',onReject:r => rejected.push(r)}),[char('a'),char('b')]);
  assert.deepEqual(rejected,Array(7).fill('pointer'));
  assert.deepEqual(read(['\x1b[<0;1;1Mx'],{pointer:'legacy'}),[char('x')]);
  assert.deepEqual(read([legacy(0),'y'],{bracketedPaste:true}),[char('y')]);
});

test('SGR button motion is opt-in, primary-only and safe across byte boundaries', () => {
  const options = {pointer:'sgr',drag:true};
  const bytes = Buffer.from('\x1b[<0;163;97M\x1b[<60;300;120M\x1b[<0;2;3mx');
  const expected = [press,{...press,action:'move',shift:true,ctrl:true,alt:true,col:299,row:119},
    {...press,action:'release',col:1,row:2},char('x')];
  for (let i=0; i<=bytes.length; i++)
    assert.deepEqual(read([bytes.subarray(0,i),bytes.subarray(i)],options),expected);
  assert.deepEqual(read([bytes],{pointer:'sgr'}),[press,...expected.slice(2)]);
  assert.deepEqual(read([legacy(32),'\x1b[<33;1;1M\x1b[<34;1;1M\x1b[<35;1;1M'+
    '\x1b[<32;1;1m\x1b[<32;0;1M\x1b[<32;1;121Mz'],options),[char('z')]);
  assert.throws(()=>read([],{pointer:'legacy',drag:true}),/capabilities/);
});

test('legacy fragments respect the original layout, deadline, reset and Escape resynchronization', () => {
  const events = [], timers = new Set();
  const clock = {
    setTimeout(fn,ms) { assert.equal(ms,50); timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  };
  let revision = 3;
  const decoder = createEventDecoder(e => events.push(e),() => ({...layout(),revision}), {
    pointer:'legacy',clock,onReject:r => events.push(r),
  });
  const bytes = legacy(0);
  decoder.write(bytes.subarray(0,1));
  revision++;
  decoder.write(bytes.subarray(1));
  decoder.write(bytes.subarray(0,4));
  const [expire] = timers;
  timers.delete(expire);
  expire();
  decoder.write(bytes.subarray(4));
  decoder.write('a\x1b[M ');
  decoder.write(Buffer.from('\x1b[A'));
  decoder.write('\x1b[M');
  decoder.reset();
  decoder.write('b');
  decoder.write(bytes);
  assert.deepEqual(events,['stale','timeout',char('a'),'pointer',{kind:'key',key:{name:'up'}},char('b'),press]);
  assert.equal(timers.size,0);
});

test('a legacy prefix inside bracketed paste never switches to binary coordinates', () => {
  const text = 'x\x1b[M🛶é[M';
  const bytes = Buffer.from('\x1b[200~'+text+'\x1b[201~q');
  const expected = [{kind:'paste',text,revision:4},char('q')];
  for (let i=0; i<=bytes.length; i++)
    assert.deepEqual(read([bytes.subarray(0,i),bytes.subarray(i)],{pointer:'legacy',bracketedPaste:true}),expected);
});

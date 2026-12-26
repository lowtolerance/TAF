import assert from 'node:assert/strict';
import test from 'node:test';
import { PassThrough } from 'node:stream';
import { parseKeys } from '@lowtolerance/taf/term/input';
import { TerminalSession } from '@lowtolerance/taf/session';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { cleanInput } from '../../src/dev/server.js';

test('Shift is reported on navigation keys and other modifiers keep their old events', () => {
  assert.deepEqual(parseKeys('\x1b[1;2A\x1b[1;2D\x1b[1;6C\x1b[1;2H\x1b[1;2F'),
    ['up','left','right','home','end'].map(name => ({name,shift:true})));
  assert.deepEqual(parseKeys('\x1b[1;5C\x1b[1;3A\x1b[C\x1b[1;2P'),
    [{name:'right'},{name:'up'},{name:'right'},{name:'f1'}]);
});

test('virtual and preview hosts forward Shift only for navigation keys', async () => {
  const transport = new MemoryTransport({cells:true}), session = new TerminalSession(transport);
  transport.send({name:'left',shift:true});
  transport.send({name:'enter',shift:true});
  assert.deepEqual([await session.key(),await session.key()],[{name:'left',shift:true},{name:'enter'}]);
  session.close();
  const input = keys => cleanInput({type:'keys',keys}).keys;
  assert.deepEqual(input([{name:'end',shift:true},{name:'f2',shift:true},{name:'up',shift:'yes'}]),
    [{name:'end',shift:true},{name:'f2'},{name:'up'}]);
});

test('a local app can receive Ctrl+C when it opts out of the interrupt', () => {
  const tty = () => Object.assign(new PassThrough(),{isTTY:true,isRaw:false,setRawMode(raw) { this.isRaw = raw; },columns:80,rows:25});
  const input = tty(), transport = stdioTransport({input,output:tty(),interrupt:false}), seen = [];
  transport.on('data',data => seen.push(...data));
  input.emit('data',Buffer.from([3]));
  assert.deepEqual(seen,[3]);
  assert.equal(transport.closed,false);
  transport.close();
  assert.equal(input.isRaw,false);
});

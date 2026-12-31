import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {FramePace} from '@lowtolerance/taf/term/frame-pace';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TelnetParser} from '@lowtolerance/taf/transport/telnet';
import {sshTransport} from '@lowtolerance/taf/transport/ssh';

const query = '\x1b[5n', reply = '\x1b[0n';

function caller(t, clock, {kind = 'ssh', statusProbes, capacity, ...options} = {}) {
  const wire = new MemoryTransport({caps:makeCaps('ansi'),capacity});
  wire.kind = kind;
  let queued = 0, frame = 0;
  wire.queuedBytes = () => queued;
  const write = wire.write.bind(wire);
  wire.write = bytes => { queued += bytes.length; return write(bytes); };
  const session = new TerminalSession(wire,options);
  t.after(()=>session.close());
  const pace = FramePace.forSession(session,{clock,statusProbes});
  return {session,pace,wire,
    deliver(bytes) { queued = Math.max(0,queued-bytes); },
    draw() {
      if (!pace.ready()) return;
      session.screen.put(0,0,(++frame%2 ? 'A':'B').repeat(75));
      session.flush();
      pace.sent();
      return Buffer.concat(wire.take()).toString('latin1');
    },
  };
}

test('SSH disables Nagle before injection and still accepts socket adapters',()=>{
  const calls = [];
  class Server extends EventEmitter {
    injectSocket(socket) { calls.push('inject'); socket.emit('close'); }
  }
  const socket = new EventEmitter();
  socket.setNoDelay = flag => calls.push(flag);
  sshTransport(socket,{Server,hostKeys:[]},assert.fail);
  sshTransport(new EventEmitter(),{Server,hostKeys:[]},assert.fail);
  assert.deepEqual(calls,[true,'inject','inject']);
});

test('the gate charges accepted frame bytes, excluding unrelated controls and other paints',t=>{
  let now = 0;
  const c = caller(t,()=>now,{linkBytesPerSecond:1000});
  c.session.control(Buffer.alloc(2048));
  c.session.flush();
  c.wire.take();
  const bytes = c.draw().length;
  assert.ok(bytes>75 && bytes<2048);
  now = bytes-13;
  assert.equal(c.pace.ready(),false);
  now++;
  assert.ok(c.pace.ready());
  const link = {frameBytes:0,bytes:0,bytesPerSecond:1000};
  const gate = new FramePace(link,()=>now);
  assert.ok(gate.ready());
  link.frameBytes += 100;
  link.bytes += 5000;
  gate.sent();
  now += 100;
  assert.ok(gate.ready());
});

test('SSH, Telnet and web byte writers isolate local backlog without unsolicited probes',async t=>{
  let now = 0;
  const slow = caller(t,()=>now), fast = caller(t,()=>now,{kind:'telnet'});
  const web = caller(t,()=>now,{kind:'web',statusProbes:true});
  const fixed = caller(t,()=>now,{adaptiveTransport:false});
  for (; now < 3000; now+=40) {
    for (const c of [slow,fast,web,fixed]) {
      c.deliver(c===slow || c===fixed ? 20 : Infinity);
      assert.ok(!c.draw()?.includes(query));
    }
  }
  assert.ok(slow.pace.painted>5 && slow.pace.painted<30);
  assert.equal(slow.pace.estimatedBytesPerSecond,450);
  assert.equal(fast.pace.painted,75);
  assert.equal(web.pace.painted,75);
  assert.equal(fixed.pace.painted,75);
  slow.wire.send('z');
  assert.equal((await slow.session.key()).ch,'z');
  slow.wire.queuedBytes = ()=>{ throw Error('optional telemetry'); };
  now+=1000;
  assert.ok(slow.draw());
  assert.equal(slow.pace.estimatedBytesPerSecond,0);
  assert.ok(!slow.session.closed);
});

test('one owner consumes only an outstanding status reply through the existing reader',async t=>{
  let now = 0;
  const c = caller(t,()=>now,{statusProbes:true});
  assert.throws(()=>FramePace.forSession(c.session,{statusProbes:true}),/already in use/);
  assert.equal(c.wire.listenerCount('data'),1);
  assert.ok(c.draw().endsWith(query));
  now = 40;
  c.wire.send(Buffer.from('x\x1b['));
  c.wire.send(Buffer.from('0ny\x1b[0n'));
  assert.equal(c.pace.latency,40);
  assert.equal((await c.session.key()).ch,'x');
  assert.equal((await c.session.key()).ch,'y');
  assert.equal((await c.session.key()).seq,reply);
  assert.ok(!c.draw().includes(query));
  c.session.close();
  assert.equal(c.pace.ready(),false);
  assert.equal(c.wire.listenerCount('data'),0);
});

test('pasted status text is input and synchronous replies are attributed to the pending sample',t=>{
  let now = 0;
  const c = caller(t,()=>now,{statusProbes:true});
  assert.ok(c.draw().endsWith(query));
  now = 20;
  c.wire.send('\x1b[200~'+reply+'\x1b[201~');
  assert.equal(c.pace.latency,0);
  assert.ok(c.session.queue.some(key=>key.seq===reply));
  now += 10;
  c.wire.send(reply);
  assert.equal(c.pace.latency,30);
  const write = c.wire.write.bind(c.wire);
  c.wire.write = bytes=>{
    if (bytes.toString()===query) c.wire.send(reply);
    return write(bytes);
  };
  now = 400;
  c.deliver(Infinity);
  assert.ok(c.draw().endsWith(query));
  assert.ok(c.pace.latency<30 && c.pace.latency>0);
});

test('a late reply cannot satisfy a fresher probe, silent terminals continue drawing',t=>{
  let now = 0;
  const c = caller(t,()=>now,{kind:'telnet',statusProbes:true});
  const silent = caller(t,()=>now,{statusProbes:true});
  assert.ok(c.draw().endsWith(query));
  now = 25;
  c.wire.send(reply);
  now = 400;
  c.deliver(Infinity);
  assert.ok(c.draw().endsWith(query));
  now = 650;
  assert.equal(c.draw(),undefined);
  let queries = 0;
  for (; now < 3000; now+=50) {
    silent.deliver(Infinity);
    if (silent.draw()?.includes(query)) queries++;
  }
  assert.equal(queries,1);
  assert.equal(silent.pace.painted,47);
  c.deliver(Infinity);
  assert.ok(!c.draw().includes(query));
  c.wire.send(reply);
  assert.equal(c.pace.latency,0);
  assert.deepEqual(c.session.queue,[]);
  now += 50;
  assert.ok(c.draw().endsWith(query));
  now += 20;
  c.wire.send(reply);
  assert.equal(c.pace.latency,20);
});

test('blocked frames, transfers, unchanged screens and plain output do not enqueue probes',async t=>{
  let now = 0;
  const c = caller(t,()=>now,{statusProbes:true,capacity:1});
  assert.ok(!c.draw().includes(query));
  assert.deepEqual(c.wire.take(),[]);
  await c.session.binary(()=>assert.equal(c.pace.ready(),false));
  const plain = caller(t,()=>now,{statusProbes:true,plain:true});
  assert.ok(!plain.draw().includes(query));
  const fresh = caller(t,()=>now,{statusProbes:true});
  fresh.session.flush();
  fresh.wire.take();
  now += 100;
  assert.ok(fresh.pace.ready());
  fresh.session.flush();
  fresh.pace.sent();
  assert.deepEqual(fresh.wire.take(),[]);
});

test('Telnet bulk text and image chunks preserve buffer ownership and fragmented IAC',()=>{
  const chunks=[],options=[],blocks=[];
  const parser=new TelnetParser({
    data:bytes=>chunks.push(bytes),
    option:(cmd,option)=>options.push([cmd,option]),
    subneg:body=>blocks.push(body),
  });
  const frame=Buffer.alloc(65536,126);
  parser.feed(frame);
  frame.fill(0);
  assert.ok(chunks[0].equals(Buffer.alloc(65536,126)));
  parser.feed(new Uint8Array());
  parser.feed(Buffer.of(255));
  parser.feed(Uint8Array.of(251));
  parser.feed(Uint8Array.of(24,65));
  parser.feed(Buffer.of(255,250,31));
  parser.feed(Buffer.of(0,80,0,25));
  parser.feed(Buffer.of(255,240,66,255));
  parser.feed(Buffer.of(255,67));
  parser.feed(Uint8Array.of(68,69));
  assert.deepEqual(blocks,[[31,0,80,0,25]]);
  assert.deepEqual(options,[[251,24]]);
  assert.deepEqual(Buffer.concat(chunks.slice(1)),Buffer.of(65,66,255,67,68,69));
});

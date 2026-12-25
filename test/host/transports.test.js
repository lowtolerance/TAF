import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { TerminalSession } from '@lowtolerance/taf/session';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { runApp } from '@lowtolerance/taf/runtime';
import { MemoryTransport } from '@lowtolerance/taf/transport/memory';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { telnetTransport } from '@lowtolerance/taf/transport/telnet';
import { sshTransport } from '@lowtolerance/taf/transport/ssh';
import { attachWebTransport } from '@lowtolerance/taf/transport/web';

test('stdio restores host terminal settings and removes its listeners on Ctrl+C', async () => {
  const input = new PassThrough(), output = new PassThrough();
  const raw = [];
  Object.assign(input, {isTTY:true, setRawMode(value) { raw.push(value); }});
  Object.assign(output, {isTTY:true, columns:97, rows:27});
  const session = new TerminalSession(stdioTransport({input, output}));
  assert.deepEqual([session.cols, session.rows], [97, 27]);
  assert.match(output.read().toString(), /\x1b\[\?1049h/);
  output.columns = 110;
  output.emit('resize');
  assert.deepEqual(await session.key(), {name:'resize'});
  assert.equal(session.cols, 110);
  await assert.rejects(session.binary(() => {}), /Unsupported/);
  input.write('\x03');
  assert.ok(session.closed);
  assert.deepEqual(raw, [true, false]);
  assert.equal(input.listenerCount('data'), 0);
  assert.equal(output.listenerCount('resize'), 0);
  assert.match(output.read().toString(), /\x1b\[\?1049l/);
});

test('redirected stdio requires an explicit profile and preserves Ctrl+C as input', async t => {
  const streams = {input:new PassThrough(), output:new PassThrough()};
  assert.throws(() => stdioTransport(streams), /explicit caps/);
  const session = new TerminalSession(stdioTransport({...streams, caps:makeCaps('ansi')}));
  t.after(() => session.close());
  streams.input.write(Buffer.from([130, 3]));
  assert.deepEqual(await session.key(), {name:'char', ch:'é'});
  assert.deepEqual(await session.key(), {name:'c', ctrl:true});
});

// Stand in for the host-owned socket and optional providers. No network,
// credentials or runtime libraries are needed to exercise the adapters.
class Socket extends EventEmitter {
  writable = true;
  writes = [];
  setNoDelay() {}
  setKeepAlive() {}
  write(bytes) { this.writes.push(bytes); return true; }
  end() { this.destroy(); }
  destroy() { this.destroyed = true; this.writable = false; this.emit('close'); }
}

test('Telnet defaults to encrypted sockets and handles split negotiation and IAC', async t => {
  const plain = new Socket();
  telnetTransport(plain, {}, assert.fail);
  assert.ok(plain.destroyed);
  const socket = Object.assign(new Socket(), {encrypted:true});
  let session;
  telnetTransport(socket, {}, transport => { session = new TerminalSession(transport); });
  t.after(() => session?.close());
  const send = bytes => socket.emit('data', Buffer.from(bytes));
  send([65, 255, 250, 31, 0, 96]);
  assert.equal(session, undefined);
  send([0, 26, 255, 240, 255, 252, 24, 66]);
  assert.deepEqual([session.cols, session.rows], [96, 26]);
  assert.equal(session.secure, true);
  assert.equal((await session.key()).ch, 'A');
  assert.equal((await session.key()).ch, 'B');
  session.control(Buffer.from([1, 255, 2]));
  assert.deepEqual(socket.writes.at(-1), Buffer.from([1, 255, 255, 2]));
  session.close();
  assert.equal(socket.listenerCount('data'), 0);
  assert.ok(socket.destroyed);
});

test('SSH passes the granted principal only to the host and tracks PTY size', async t => {
  const socket = new Socket(), client = new Socket(), channel = new EventEmitter();
  const stream = Object.assign(new Socket(), {
    exit(code) { this.status = code; },
    end() { this.writable = false; }, // peer acknowledges channel close separately
  });
  class Server extends EventEmitter {
    injectSocket() { this.emit('connection', client, {ip:'local'}); }
  }
  let transport, principal, accepted = false;
  sshTransport(socket, {
    Server, hostKeys:[],
    authenticate:({username}) => ({allow:true, principal:{name:username}}),
  }, (link, grant) => { transport = link; principal = grant; });
  t.after(() => { transport?.close(); if (!socket.destroyed) socket.destroy(); });
  client.emit('authentication', Object.assign(new EventEmitter(), {
    method:'keyboard-interactive', username:'reader',
    accept() { accepted = true; }, reject:assert.fail,
  }));
  await Promise.resolve();
  assert.ok(accepted);
  client.emit('ready');
  client.emit('session', () => channel);
  channel.emit('pty', undefined, undefined, {term:'xterm-256color', cols:90, rows:30});
  channel.emit('shell', () => stream);
  assert.deepEqual(principal, {name:'reader'});
  assert.equal('principal' in transport, false);
  assert.equal(transport.caps.color, 256);
  assert.equal(transport.secure, true);
  assert.deepEqual([transport.cols, transport.rows], [90, 30]);
  const session = new TerminalSession(transport);
  channel.emit('window-change', undefined, undefined, {cols:100, rows:40});
  assert.deepEqual(await session.key(), {name:'resize'});
  assert.deepEqual([session.cols, session.rows], [100, 40]);
  session.close();
  assert.equal(stream.status, 0);
  assert.equal(stream.writable, false);
  assert.ok(!socket.destroyed);
  stream.emit('close');
  assert.ok(socket.destroyed);
});

class WebSocketServer extends EventEmitter {}
class Peer extends EventEmitter {
  OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  message(obj) { this.emit('message', Buffer.from(JSON.stringify(obj)), false); }
  send(bytes, options, done) { this.output = bytes; this.complete = done; }
  close() { this.readyState = 3; this.emit('close'); }
}

test('web input waits for hello, events require opt-in, writes resume on drain', async t => {
  for (const allowEvents of [undefined, true]) {
    let session, link;
    const events = [];
    const wss = attachWebTransport({WebSocketServer, server:{}, allowEvents}, transport => {
      link = transport;
      link.on('event', e => events.push(e));
      session = new TerminalSession(transport);
    });
    const ws = new Peer();
    t.after(() => ws.close());
    wss.emit('connection', ws, {socket:{remoteAddress:'host'}});
    ws.message({t:'d', d:'é'});
    assert.equal(session, undefined);
    ws.message({t:'hello', cols:12, rows:150});
    assert.deepEqual([session.cols, session.rows], [20, 120]);
    assert.equal((await session.key()).ch, 'é');
    ws.message({t:'x', d:{type:'click'}});
    assert.deepEqual(events, allowEvents ? [{type:'click'}] : []);
    ws.message({t:'r', cols:88, rows:28});
    assert.deepEqual(await session.key(), {name:'resize'});
    assert.deepEqual([session.cols, session.rows], [88, 28]);
    await assert.rejects(session.binary(() => {}), /Unsupported/);
    assert.equal(link.write(Buffer.alloc(256 * 1024)), false);
    assert.throws(() => link.write(Buffer.of(1)), /not writable/);
    ws.complete();
    assert.equal(link.write(Buffer.of(2)), true);
    ws.complete();
    ws.close();
    assert.ok(session.closed);
    assert.deepEqual(ws.eventNames(), []);
  }
});

test('apps see plaintext Telnet as not secure', async t => {
  const socket = new Socket();
  let session;
  telnetTransport(socket, {allowPlaintext:true}, transport => { session = new TerminalSession(transport); });
  t.after(() => session?.close());
  socket.emit('data', Buffer.from([255,252,31, 255,252,24]));
  assert.equal(session.secure, false);
  assert.throws(() => { session.secure = true; }, TypeError);
  await runApp(session, async ui => {
    assert.equal(ui.secure, false);
    await ui.push(child => assert.equal(child.secure, false));
  });
});

test('a transport that does not say is not secure', () => {
  const session = value => new TerminalSession(Object.assign(new EventEmitter(),
    {cols:80, rows:24, caps:makeCaps('ansi'), close() {}, write: () => true, secure:value}));
  for (const value of [undefined, 'false', 1]) assert.equal(session(value).secure, false);
  assert.equal(session(true).secure, true);
  assert.equal(new TerminalSession(new MemoryTransport()).secure, false);
  assert.equal(new TerminalSession(new MemoryTransport({secure:true})).secure, true);
});

test('web security follows the socket unless the host vouches for its proxy', t => {
  const forwarded = {'x-forwarded-proto':'https'};
  const trusted = req => req.headers['x-forwarded-proto'] === 'https';
  for (const [encrypted, resolveSecure, expected] of [
    [false, undefined, false], [true, undefined, true],
    [false, trusted, true], [true, () => false, false], [true, () => undefined, true],
  ]) {
    let secure;
    const wss = attachWebTransport({WebSocketServer, server:{}, resolveSecure}, link => { secure = link.secure; });
    const ws = new Peer();
    t.after(() => ws.close());
    wss.emit('connection', ws, {headers:forwarded, socket:{remoteAddress:'host', encrypted}});
    ws.message({t:'hello', cols:80, rows:24});
    assert.equal(secure, expected);
  }
  const wss = attachWebTransport({WebSocketServer, server:{}, resolveSecure() { throw new Error('no'); }}, assert.fail);
  let ended = false;
  wss.emit('connection', Object.assign(new Peer(), {terminate() { ended = true; }}), {headers:{}, socket:{}});
  assert.ok(ended);
});

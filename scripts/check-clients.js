// Exercise actual host libraries on ephemeral loopback ports. Feed the wire
// bytes to xterm so a matching string in a broken diff cannot pass this check.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer as httpServer } from 'node:http';
import { createServer as tcpServer, connect } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import xterm from '@xterm/headless';
import ssh2 from 'ssh2';
import { WebSocketServer, WebSocket } from 'ws';
import { confirm, createElement as h, runView } from '@lowtolerance/taf';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { detectClient } from '@lowtolerance/taf/term/client';
import { decodeCP437 } from '@lowtolerance/taf/term/cp437';
import { sshTransport } from '@lowtolerance/taf/transport/ssh';
import { telnetTransport, TelnetParser } from '@lowtolerance/taf/transport/telnet';
import { attachWebTransport } from '@lowtolerance/taf/transport/web';

const host = '127.0.0.1';
async function listen(t, server) {
  const sockets = new Set();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  server.listen(0, host);
  await once(server, 'listening');
  return server.address().port;
}

async function connected(transport) {
  // These fixtures explicitly speak the specified protocol. A host cannot
  // infer mouse support from a connection type or an encoding alone.
  const session = new TerminalSession(transport, {mouse:transport.kind === 'telnet' ? 'legacy' : 'sgr'});
  try {
    await runApp(session, async ui => {
      let status = 'Ready';
      while (true) {
        ui.screen.clear();
        ui.screen.put(1, 1, ui.cols + 'x' + ui.rows + ' Café │ 界!');
        ui.screen.put(1, 3, status);
        ui.flush();
        const key = await ui.key();
        if (key.ch === 'q') return;
        if (key.name === 'resize') continue;
        if (key.ch === 'm') {
          const changes = [];
          status = await runView(ui, ({exit}) => h('menu', {
            items:['Alpha','Beta','Gamma'],
            onChange:e => changes.push(e.value),
            onActivate:e => exit('Picked ' + changes.join(',') + ' -> ' + e.value),
          }), {pointer:true});
        } else if (key.name === 'enter') status = await confirm(ui, 'Continue?') ? 'Accepted' : 'Canceled';
        else status = 'Key ' + (key.ch ?? key.name);
      }
    });
  } catch (error) {
    if (!(error instanceof Disconnected)) throw error;
  } finally { session.close(); }
}

function terminal(t) {
  const term = new xterm.Terminal({cols:90, rows:24, allowProposedApi:true});
  t.after(() => term.dispose());
  // xterm exposes tracking directly. Observe cursor and SGR changes in the parser.
  let sgr = false, cursor = true;
  for (const final of ['h','l']) term.parser.registerCsiHandler({prefix:'?',final}, params => {
    if (params.includes(1006)) sgr = final === 'h';
    if (params.includes(25)) cursor = final === 'h';
    return false; // Let xterm apply the control too.
  });
  async function expect(text, mode, encoded = false) {
    let visible;
    for (let attempt = 0; attempt < 300; attempt++) {
      visible = Array.from({length:term.rows}, (_, i) =>
        term.buffer.active.getLine(i).translateToString(true)).join('\n');
      // Mode controls and the screen update can arrive in separate packets.
      if (visible.includes(text) && (!mode || (term.modes.mouseTrackingMode === mode && sgr === encoded))) return;
      await delay(10);
    }
    assert.fail(`Expected ${text} with mode ${mode ?? 'any'}, got ${term.modes.mouseTrackingMode} (SGR ${sgr}):\n${visible}`);
  }
  async function exercise(send, resize, classic = false) {
    await expect('90x24 Café │ ' + (classic ? '? !' : '界!'));
    send(classic ? Buffer.from([130]) : 'é');
    await expect('Key é');
    send('\x1b[B');
    await expect('Key down');
    send('\x1b[24~');
    await expect('Key f12');
    if (classic) {
      for (const [final, name] of [['V','pageup'], ['U','pagedown'], ['K','end'], ['@','insert']]) {
        send('\x1b[' + final);
        await expect('Key ' + name);
      }
    }
    send('\r\n');
    await expect('Continue?');
    send('\t\r');
    await expect('Accepted');
    term.resize(76, 21);
    resize(76, 21);
    await expect('76x21 Café');
    await expect('Accepted', 'none');
    if (classic) {
      term.resize(223, 21);
      resize(223, 21);
      await expect('223x21 Café');
    }
    send('m');
    await expect('Gamma', 'vt200', !classic);
    // Wheel down to Beta, then press and release on Gamma. A keyboard-only
    // fallback or a mouse click without the wheel cannot produce both changes.
    // The last encodable column (223 + 32) is Telnet's IAC. Double it
    // on the wire and verify the decoder sees exactly one coordinate byte.
    const legacy = (code, row) => [27,91,77,32+code,255,255,32+row];
    send(classic
      ? Buffer.from([...legacy(65,1), ...legacy(0,3), ...legacy(3,3)])
      : '\x1b[<65;2;1M\x1b[<0;2;3M\x1b[<0;2;3m');
    await expect('Picked 1,2 -> 2', 'none');
    send('k');
    await expect('Key k');
    assert.equal(cursor, false);
    send('q');
  }
  async function checkExit() {
    // Drain xterm's asynchronous parser after the peer has closed.
    await new Promise(done => term.write('', done));
    assert.equal(cursor, true, 'cursor still hidden after disconnect');
  }
  return {write:bytes => term.write(bytes), exercise, checkExit};
}

test('ws server and client exchange binary frames, keys, resizes and SGR mouse reports', {timeout:15000}, async t => {
  const server = httpServer();
  const origin = 'https://test.invalid';
  const wss = attachWebTransport({
    WebSocketServer, server, verifyClient:info => info.origin === origin,
  }, connected);
  t.after(() => wss.close());
  const port = await listen(t, server);
  const client = new WebSocket('ws://' + host + ':' + port + '/ws', {origin});
  t.after(() => client.terminate());
  const term = terminal(t);
  client.on('message', (bytes, binary) => {
    assert.equal(binary, true);
    term.write(bytes);
  });
  await once(client, 'open');
  const closed = once(client, 'close');
  const send = msg => client.send(JSON.stringify(msg));
  send({t:'hello', cols:90, rows:24});
  await term.exercise(d => send({t:'d', d}), (cols,rows) => send({t:'r', cols,rows}));
  await closed;
  await term.checkExit();
});

test('ssh2 client opens one PTY, sends SGR mouse reports and sees the exit status', {timeout:15000}, async t => {
  // Occasionally ssh2 cannot parse its own generated fixture. Retry only
  // fixture creation. The client still pins the exact key on its first dial.
  let key, publicKey;
  for (let attempt=0; attempt<8; attempt++) {
    key = ssh2.utils.generateKeyPairSync('ed25519');
    const pub = ssh2.utils.parseKey(key.public);
    const priv = ssh2.utils.parseKey(key.private);
    if (pub instanceof Error || priv instanceof Error) continue;
    publicKey = pub.getPublicSSH();
    assert.deepEqual(priv.getPublicSSH(),publicKey);
    break;
  }
  assert.ok(publicKey,'Could not prepare a temporary SSH host key');
  const port = await listen(t, tcpServer(socket => sshTransport(socket, {
    Server:ssh2.Server, hostKeys:[key.private],
    authenticate:({username, method, remote}) =>
      username === 'guest' && method === 'keyboard-interactive' && remote === host,
  }, connected)));
  const client = new ssh2.Client();
  t.after(() => client.end());
  client.connect({host, port, username:'guest', tryKeyboard:true, hostVerifier:b => publicKey.equals(b)});
  await once(client, 'ready');
  const stream = await new Promise((resolve, reject) => {
    client.shell({term:'xterm-256color', cols:90, rows:24}, (err, stream) =>
      err ? reject(err) : resolve(stream));
  });
  const term = terminal(t);
  stream.on('data', term.write);
  // The channel exit status arrives before the SSH connection has finished
  // closing. Wait for both so fixture cleanup cannot reset the connection.
  const exit = once(stream, 'exit');
  const closed = once(client, 'close');
  const [, status] = await Promise.all([
    term.exercise(d => stream.write(d), (cols,rows) => stream.setWindow(rows, cols, 0, 0)),
    exit, closed,
  ]);
  assert.equal(status[0], 0);
  await term.checkExit();
});

test('Telnet over TCP negotiates CP437 and NAWS and carries legacy mouse reports', {timeout:15000}, async t => {
  const port = await listen(t, tcpServer(socket => telnetTransport(socket, {allowPlaintext:true}, connected)));
  const term = terminal(t);
  const socket = connect(port, host);
  t.after(() => socket.destroy());
  const size = (cols, rows) => socket.write(Buffer.from([255,250,31,0,cols,0,rows,255,240]));
  const parser = new TelnetParser({
    data:bytes => term.write(decodeCP437(bytes)),
    option(command, option) {
      if (command === 253 && option === 31) size(90, 24); // DO NAWS
      if (command === 253 && option === 24) socket.write(Buffer.from([255,251,24])); // WILL TTYPE
    },
    subneg(bytes) {
      if (bytes[0] === 24) socket.write(Buffer.from([255,250,24,0,65,78,83,73,255,240]));
    },
  });
  socket.on('data', chunk => parser.feed(chunk));
  const closed = once(socket, 'close');
  await term.exercise(d => socket.write(d), size, true);
  await closed;
  await term.checkExit();
});

test('detection over real Telnet upgrades a SyncTERM caller before the session starts', {timeout:10000}, async t => {
  let detected;
  const done = new Promise(resolve => { detected = resolve; });
  const server = tcpServer(socket => telnetTransport(socket,{allowPlaintext:true},async transport => {
    const caps = await detectClient(transport);
    const session = new TerminalSession(transport);
    detected({caps, key:await session.key(2000)});
    session.close();
  }));
  const socket = connect(await listen(t,server),host);
  t.after(() => socket.destroy());
  let seen = '';
  const parser = new TelnetParser({
    option(command,option) {
      if (command === 253 && option === 31) socket.write(Buffer.from([255,251,31,255,250,31,0,80,0,25,255,240]));
      if (command === 253 && option === 24) socket.write(Buffer.from([255,251,24]));
    },
    subneg() { socket.write(Buffer.concat([Buffer.from([255,250,24,0]),Buffer.from('syncterm'),Buffer.from([255,240])])); },
    data(bytes) {
      seen += bytes.toString('latin1');
      if (seen.includes('\x1b[c') && seen.includes('\x1b[6n')) {
        seen = '';
        socket.write('x\x1b[=67;84;101;114;109;1;332c\x1b[2;3R');
      } else if (seen.includes('\x1b[<c') && seen.includes('\x1b[6n')) {
        seen = '';
        socket.write('\x1b[<0;4;6;7c\x1b[2;1R');
      }
    },
  });
  socket.on('data',bytes => parser.feed(bytes));
  const {caps, key} = await done;
  assert.deepEqual([caps.encoding,caps.color,caps.sixel,caps.mouse,caps.client.name],
    ['cp437','truecolor',true,'sgr','SyncTERM']);
  assert.equal(key.ch,'x');
});

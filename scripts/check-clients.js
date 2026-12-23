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
import { confirm } from '@lowtolerance/taf';
import { runApp } from '@lowtolerance/taf/runtime';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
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
  const session = new TerminalSession(transport);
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
        if (key.name === 'enter') status = await confirm(ui, 'Continue?') ? 'Accepted' : 'Canceled';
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
  async function expect(text) {
    let visible;
    for (let attempt = 0; attempt < 300; attempt++) {
      visible = Array.from({length:term.rows}, (_, i) =>
        term.buffer.active.getLine(i).translateToString(true)).join('\n');
      if (visible.includes(text)) return;
      await delay(10);
    }
    assert.fail('Missing ' + text + ' on screen:\n' + visible);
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
    resize();
    await expect('76x21 Café');
    await expect('Accepted');
    send('q');
  }
  return {write:bytes => term.write(bytes), exercise};
}

test('ws server and client exchange binary frames, keys and resizes', {timeout:15000}, async t => {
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
  await term.exercise(d => send({t:'d', d}), () => send({t:'r', cols:76, rows:21}));
  await closed;
});

test('ssh2 client opens one PTY and sees the exit status', {timeout:15000}, async t => {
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
    term.exercise(d => stream.write(d), () => stream.setWindow(21, 76, 0, 0)),
    exit, closed,
  ]);
  assert.equal(status[0], 0);
});

test('Telnet over TCP negotiates CP437 and NAWS', {timeout:15000}, async t => {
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
  await term.exercise(d => socket.write(d), () => size(76, 21), true);
  await closed;
});

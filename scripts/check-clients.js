// Exercise actual host libraries on ephemeral loopback ports. Feed the wire
// bytes to xterm so a matching string in a broken diff cannot pass this check.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
import { detectClient, inspectClient } from '@lowtolerance/taf/term/client';
import { decodeCP437 } from '@lowtolerance/taf/term/cp437';
import { rgb } from '@lowtolerance/taf/term/screen';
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
        const classic=transport.caps.encoding==='cp437';
        ui.screen.put(1,5,'█▀▄░▒▓┌─┐',{fg:classic?2:rgb(255,0,0),bg:classic?4:rgb(0,0,255)});
        ui.screen.put(1,6,'ART READY');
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
  async function exercise(send, resize, classic = false, depth='truecolor') {
    await expect('90x24 Café │ ' + (classic ? '? !' : '界!'));
    await expect('ART READY');
    const art=term.buffer.active.getLine(5);
    const red=classic?2:depth===256?196:0xff0000;
    const blue=classic?4:depth===256?21:0x0000ff;
    assert.equal(art.getCell(1).getChars(),classic?'█':' ');
    assert.equal(classic?art.getCell(1).getFgColor():art.getCell(1).getBgColor(),red);
    assert.equal(art.getCell(2).getChars(),classic?'▀':'▄');
    assert.equal(art.getCell(2).getFgColor(),classic?red:blue);
    assert.equal(art.getCell(2).getBgColor(),classic?blue:red);
    assert.equal(art.getCell(4).getChars(),'░');
    assert.equal(art.getCell(7).getChars(),'┌');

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

function sshKeyPair(type = 'ed25519') {
  const options = {ed25519:{},rsa:{bits:2048},ecdsa:{bits:256}};
  // Occasionally ssh2 cannot parse its own generated fixture. Retry only
  // fixture creation. The client still pins the exact key on its first dial.
  for (let attempt=0; attempt<8; attempt++) {
    const key = ssh2.utils.generateKeyPairSync(type,options[type]);
    const pub = ssh2.utils.parseKey(key.public);
    const priv = ssh2.utils.parseKey(key.private);
    if (pub instanceof Error || priv instanceof Error) continue;
    assert.deepEqual(priv.getPublicSSH(),pub.getPublicSSH());
    return {publicKey:pub,privateKey:key.private};
  }
  assert.fail('Could not prepare a temporary SSH key');
}

async function sshClients(t, options, onConnect = connected) {
  const {publicKey,privateKey} = sshKeyPair();
  const port = await listen(t, tcpServer(socket => sshTransport(socket, {
    Server:ssh2.Server, hostKeys:[privateKey], ...options,
  }, onConnect)));
  return credentials => {
    const client = new ssh2.Client();
    t.after(() => client.end());
    return client.connect({...credentials,host,port,hostVerifier:b => publicKey.getPublicSSH().equals(b)});
  };
}

async function exerciseSSH(t, client) {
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
    term.exercise(d => stream.write(d), (cols,rows) => stream.setWindow(rows, cols, 0, 0),false,256),
    exit, closed,
  ]);
  assert.equal(status[0], 0);
  await term.checkExit();
}

test('ssh2 client opens one PTY, sends SGR mouse reports and sees the exit status', {timeout:15000}, async t => {
  const dial = await sshClients(t, {
    authenticate:({username, method, remote}) =>
      username === 'guest' && method === 'keyboard-interactive' && remote === host,
  });
  await exerciseSSH(t,dial({username:'guest',tryKeyboard:true}));
});

for (const type of ['ed25519','rsa','ecdsa']) {
  test('ssh2 verifies a signed ' + type + ' login before granting a PTY', {timeout:15000}, async t => {
    const {publicKey,privateKey} = sshKeyPair(type);
    const fingerprint = 'SHA256:' + createHash('sha256').update(publicKey.getPublicSSH())
      .digest('base64').replace(/=+$/, '');
    const calls = [], grants = [], principal = {tenant:'test',user:'account-7'};
    const dial = await sshClients(t, {
      async authorizePublicKey(request) {
        calls.push(request);
        if (request.username !== 'reader' || request.fingerprint !== fingerprint) return;
        // The unsigned offer must never supply the session principal.
        return {key:publicKey,principal:request.signed ? principal : {user:'offer'}};
      },
    }, (link,grant) => {
      grants.push(grant);
      return connected(link);
    });
    await exerciseSSH(t,dial({username:'reader',privateKey}));
    assert.deepEqual(calls.map(c => c.signed), [false,true]);
    for (const request of calls) {
      assert.equal(request.algorithm,publicKey.type);
      assert.equal(request.remote,host);
      assert.ok(request.signal instanceof AbortSignal);
    }
    assert.equal(grants.length,1);
    assert.equal(grants[0],principal);
  });
}

async function expectSSHDenial(client) {
  const closed = new Promise(resolve => client.once('close',resolve));
  await assert.rejects(once(client,'ready'),{level:'client-authentication'});
  await closed;
}

test('ssh2 key-only login denies a matching key when signature verification fails', {timeout:15000}, async t => {
  const {publicKey,privateKey} = sshKeyPair();
  const checks = [], grants = [];
  // Keep the wire exchange intact. The provider verifies the same signature
  // against both messages and returns the result for an unrelated fixture.
  const key = {
    type:publicKey.type,
    isPrivateKey:() => publicKey.isPrivateKey(),
    getPublicSSH:() => publicKey.getPublicSSH(),
    verify(blob,signature,hash) {
      const actual = publicKey.verify(blob,signature,hash);
      const unrelated = publicKey.verify(Buffer.from('other session'),signature,hash);
      checks.push({actual,unrelated});
      return unrelated;
    },
  };
  const dial = await sshClients(t, {
    authorizePublicKey:() => ({key,principal:'account-7'}),
  }, (link,grant) => { grants.push(grant); link.close(); });
  await expectSSHDenial(dial({username:'reader',privateKey}));
  assert.deepEqual(checks,[{actual:true,unrelated:false}]);
  assert.deepEqual(grants,[]);
});

test('ssh2 key-only login denies the wrong account and revocation after the offer', {timeout:15000}, async t => {
  const {publicKey,privateKey} = sshKeyPair();
  const calls = [], grants = [];
  let listed = true;
  const dial = await sshClients(t, {
    authorizePublicKey({username,signed}) {
      calls.push([username,signed]);
      if (!listed || username !== 'reader') return;
      listed = false;
      return {key:publicKey,principal:'account-7'};
    },
  }, (link,grant) => { grants.push(grant); link.close(); });
  for (const username of ['other','reader']) await expectSSHDenial(dial({username,privateKey}));
  assert.deepEqual(calls,[['other',false],['reader',false],['reader',true]]);
  assert.deepEqual(grants,[]);
});

test('ssh2 falls back to password when an enabled host declines a key', {timeout:15000}, async t => {
  const {privateKey} = sshKeyPair();
  const methods = [], grants = [];
  const dial = await sshClients(t, {
    authorizePublicKey() { methods.push('publickey'); return false; },
    authenticate({method,username,password}) {
      methods.push(method);
      return {allow:method === 'password' && username === 'reader' && password === 'fixture',principal:'account-7'};
    },
  }, (link,grant) => {
    grants.push(grant);
    return connected(link);
  });
  await exerciseSSH(t,dial({
    username:'reader',privateKey,password:'fixture',authHandler:['none','publickey','password'],
  }));
  assert.deepEqual(methods,['publickey','password']);
  assert.deepEqual(grants,['account-7']);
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

test('SSH PTY negotiates with xterm.js before session start without painting the screen', {timeout:15000}, async t => {
  const result = Promise.withResolvers();
  const dial = await sshClients(t,{authenticate:()=>true},async transport => {
    try {
      const caps = await detectClient(transport,{allow:{mouse:true},timeoutMs:2000});
      const session = new TerminalSession(transport);
      const key = await session.key(2000);
      result.resolve({report:inspectClient(transport),key,mouse:caps.mouse});
      session.close();
    } catch (err) { result.reject(err); }
  });
  const client = dial({username:'reader',password:'synthetic'});
  const closed = once(client,'close');
  await once(client,'ready');
  const stream = await new Promise((resolve,reject) => {
    client.shell({term:'xterm-256color',cols:80,rows:25},(err,s)=>err?reject(err):resolve(s));
  });
  const emulator = new xterm.Terminal({cols:80,rows:25,allowProposedApi:true});
  t.after(()=>emulator.dispose());
  emulator.onData(bytes=>stream.write(bytes));
  stream.on('data',bytes=>emulator.write(bytes));
  stream.write('é');
  const {report,key,mouse} = await result.promise;
  await closed;
  assert.equal(report.status,'complete');
  assert.equal(report.features.sgrMouse,true);
  assert.equal(mouse,'sgr');
  assert.equal(key.ch,'é');
  await new Promise(resolve=>emulator.write('',resolve));
  for (let i=0;i<25;i++) assert.equal(emulator.buffer.active.getLine(i).translateToString(true),'');
});

test('Telnet TTYPE, early CP437 and a split CTerm transcript share one input path', {timeout:15000}, async t => {
  const result = Promise.withResolvers();
  const port = await listen(t,tcpServer(socket=>telnetTransport(socket,{allowPlaintext:true},async transport=>{
    try {
      await detectClient(transport,{timeoutMs:2000});
      const session = new TerminalSession(transport);
      result.resolve({report:inspectClient(transport),key:await session.key(2000),cols:session.cols});
      session.close();
    } catch (err) { result.reject(err); }
  })));
  const socket = connect(port,host);
  t.after(()=>socket.destroy());
  const ct = '\x1b[=67;84;101;114;109;1;331c';
  let batch = '';
  const parser = new TelnetParser({
    option(cmd,opt) {
      if (cmd===253 && opt===31) socket.write(Buffer.from([130,255,250,31,0,88,0,25,255,240]));
      if (cmd===253 && opt===24) socket.write(Buffer.from([255,251,24]));
    },
    subneg(bytes) {
      if (bytes[0]===24) socket.write(Buffer.from([255,250,24,0,...Buffer.from('ANSI'),255,240]));
    },
    data(bytes) {
      batch += bytes.toString('latin1');
      if (!batch.endsWith('\x1b[c')) return;
      if (batch.includes('<0c')) socket.write('\x1b[<0;4;7c');
      socket.write(ct.slice(0,6));
      socket.write(ct.slice(6));
      batch = '';
    },
  });
  socket.on('data',chunk=>parser.feed(chunk));
  const {report,key,cols} = await result.promise;
  assert.equal(report.status,'complete');
  assert.equal(report.client.id,'syncterm');
  assert.equal(report.features.sixel,true);
  assert.equal(cols,88);
  assert.equal(key.ch,'é');
});

test('effects need bilateral opt-in; a single typed message leaves the ANSI stream intact', {timeout:15000}, async t=>{
  const {negotiateMedia}=await import('@lowtolerance/taf/term/media');
  for (const [allowEffects,effects,reducedMotion,route] of [
    [false,1,false,'server'],[true,undefined,false,'server'],[true,2,false,'server'],
    [true,1,true,'static'],[true,1,false,'client'],
  ]) {
    const server=httpServer();
    const wss=attachWebTransport({WebSocketServer,server,allowEffects},async transport=>{
      const session=new TerminalSession(transport);
      const media=await negotiateMedia(session,{effects:true,consent:true,granted:true});
      const fx=media.effect({kind:'ring',x:10,y:8});
      session.screen.put(0,0,fx.route);
      session.flush();
    });
    t.after(()=>wss.close());
    const port=await listen(t,server);
    const client=new WebSocket('ws://'+host+':'+port+'/ws');
    t.after(()=>client.terminate());
    await once(client,'open');
    const messages=[];
    const done=new Promise(resolve=>client.on('message',(bytes,binary)=>{
      if (binary) resolve(bytes.toString());
      else messages.push(JSON.parse(bytes.toString()));
    }));
    client.send(JSON.stringify({t:'hello',cols:80,rows:25,effects,reducedMotion}));
    assert.match(await done,new RegExp(route));
    assert.deepEqual(messages,route==='client'?[{t:'fx',v:1,kind:'ring',x:10,y:8,radius:4,ms:600,cols:80,rows:25}]:[]);
    client.terminate();
  }
});

test('ssh2 answers two hidden keyboard-interactive challenges before shell startup', {timeout:15000}, async t=>{
  const dial = await sshClients(t,{
    async authenticate({method,prompt}) {
      return method === 'keyboard-interactive' &&
        await prompt('Password: ') === 'fixture' && await prompt('Code: ') === 'second';
    },
  });
  const client = dial({username:'reader',tryKeyboard:true,authHandler:['keyboard-interactive']});
  const questions = [];
  client.on('keyboard-interactive',(_name,_instructions,_lang,fields,answer)=>{
    questions.push(...fields);
    answer([questions.length === 1 ? 'fixture' : 'second']);
  });
  await exerciseSSH(t,client);
  assert.deepEqual(questions.map(({prompt,echo})=>[prompt,echo]),[['Password: ',false],['Code: ',false]]);
});

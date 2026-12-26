// Opt-in Linux loopback check using independent client implementations.
// Requires Python 3.11/3.12 (telnetlib), ssh and ssh-keygen. Only connects to 127.0.0.1.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import xterm from '@xterm/headless';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {capsForTerm} from '@lowtolerance/taf/term/caps';
import {sshTransport} from '@lowtolerance/taf/transport/ssh';
import {telnetTransport} from '@lowtolerance/taf/transport/telnet';
import workspace from '../packages/kit/example/workspace.js';
import {openSSH} from './check-w10-clients-ssh.mjs';

const host = '127.0.0.1';
const driver = fileURLToPath(new URL('./check-w10-clients.py',import.meta.url));
const sizes = [[40,14],[80,25],[132,43],[160,50],[240,80]];
function unavailable(protocol) {
  if (process.platform!=='linux') return 'Linux PTY and Telnet qualification only';
  const check = protocol==='ssh' ? 'import termios,shutil; assert termios.tcsetwinsize and shutil.which("ssh") and shutil.which("ssh-keygen")'
    : 'import telnetlib';
  if (spawnSync('python3',['-c',check],{timeout:5000}).status!==0)
    return protocol==='ssh' ? 'Needs Python 3.11+ and OpenSSH' : 'Needs Python 3 with telnetlib';
  return false;
}

for (const protocol of ['ssh','telnet']) for (const term of ['ansi','xterm-256color']) {
  test(protocol+' '+term+' edits a single draft across five window sizes', {
    timeout:25000, skip:unavailable(protocol),
  },async t=>{
    const ssh = protocol==='ssh' ? openSSH(t,term,'reader') : undefined;
    const caps = capsForTerm(term);
    let session, encoding, items, returned = false;
    async function visit(link) {
      encoding = link.caps.encoding;
      session = new TerminalSession(link,{mouse:false,onSemantics:value=>{ items=value; }});
      try {
        await runApp(session,ui=>workspace(ui,{mode:'reduced'}));
        returned = true;
      } finally { session.close(); }
    }
    const sockets = new Set();
    const server = createServer(socket=>{
      sockets.add(socket);
      socket.once('close',()=>sockets.delete(socket));
      if (ssh) sshTransport(socket,ssh.options,visit);
      else telnetTransport(socket,{allowPlaintext:true},visit);
    });
    t.after(()=>{
      for (const socket of sockets) socket.destroy();
      server.close();
    });
    server.listen(0,host);
    await once(server,'listening');
    const port = String(server.address().port);
    const client = spawn('python3',[driver,protocol,...(ssh ? ssh.args(port) : [port])],{
      cwd:ssh?.cwd,env:ssh?.env ?? {PATH:process.env.PATH,TERM:term},timeout:20000,
    });
    const screen = new xterm.Terminal({cols:40,rows:14,allowProposedApi:true});
    t.after(()=>{
      if (client.exitCode===null && client.signalCode===null) client.kill();
      screen.dispose();
    });
    const closed = once(client,'close');
    let error = '';
    client.stderr.on('data',data=>{ error+=data; });
    client.stdout.on('data',data=>screen.write(caps.encoding==='cp437' ? caps.decode(data) : data));
    const input = action=>client.stdin.write(JSON.stringify(action)+'\n');
    const send = text=>input(caps.encode(text).toString('hex'));
    async function expect(label,modal=false) {
      // Wait for the real resize at the server and the corresponding diff at
      // the client. Merely seeing previously rendered text is insufficient.
      for (let n=0;n<400 && client.exitCode===null;n++) {
        if (session?.cols===screen.cols && session.rows===screen.rows && session.reading) {
          const expected = session.screen.ch.join('');
          if (expected.includes(label) && items.some(item=>item.modal)===modal) {
            const buffer = screen.buffer.active;
            const cursor = session.screen.cursor;
            const visible = Array.from({length:screen.rows},(_,i)=>
              buffer.getLine(buffer.viewportY+i).translateToString(false)).join('');
            // Classic clients intentionally leave the last cell untouched.
            const cells = caps.avoidLastCell ? expected.slice(0,-1)+' ' : expected;
            const target = caps.decode(caps.encode(cells));
            if (visible===target && (!cursor.visible ||
              buffer.cursorX===cursor.x && buffer.cursorY===cursor.y)) return;
          }
        }
        await delay(10);
      }
      assert.fail('Missing '+label+' at '+screen.cols+'x'+screen.rows+' with host '+session?.cols+'x'+session?.rows+' '+error);
    }
    await expect('LINER NOTES');
    if (ssh) assert.equal(ssh.signed,true);
    assert.equal(encoding,caps.encoding);
    send('CaféX');
    await expect('CaféX');
    for (const [cols,rows] of sizes) {
      if (cols!==screen.cols) {
        screen.resize(cols,rows);
        input([cols,rows]);
        await expect('CaféX');
      }
      assert.equal(items.find(item=>item.focused)?.role,'editor');
      send('\x1bOQ');
      await expect('Esc Back to draft',true);
      assert.ok(items.some(item=>item.modal));
      assert.ok(!items.some(item=>item.role==='editor'));
      send('\x1bOQ');
      await expect('F2 Proof');
      assert.equal(items.find(item=>item.focused)?.role,'editor');
    }
    send('\x1b[D!');
    await expect('Café!X');
    screen.resize(40,14);
    input([40,14]);
    await expect('Café!X');
    send('\x1b');
    assert.deepEqual(await closed,[0,null],error);
    assert.ok(returned);
  });
}

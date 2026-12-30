// Opt-in loopback check. Requires OpenSSH's ssh and ssh-keygen on PATH.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import xterm from '@xterm/headless';
import {createInvocation} from '@lowtolerance/taf/host';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {createSettings} from '@lowtolerance/taf/settings';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {sshTransport} from '@lowtolerance/taf/transport/ssh';
import {openSSH} from './check-w10-clients-ssh.mjs';
import catalog from '../examples/catalog/app.js';

const host = '127.0.0.1';
const profiles = [['ansi','cp437'],['xterm-256color','utf8']];
for (const plain of [false,true]) for (const [term,encoding] of profiles) {
  test(`OpenSSH Ed25519 and JSX catalog over ${term} (${encoding}, ${plain ? 'text' : 'screen'})`, {timeout:20000}, async t => {
    const principal = {tenant:'test-board',user:'local-reader'};
    const preferences = createSettings(), app = 'example.catalog';
    const admissions = [];
    let returned = false;
    const ssh = openSSH(t,term,principal);
    const sockets = new Set();
    const server = createServer(socket => {
      sockets.add(socket);
      socket.once('close',() => sockets.delete(socket));
      sshTransport(socket,ssh.options,async (link,identity) => {
        admissions.push([identity,link.caps.encoding,ssh.signed]);
        const session = new TerminalSession(link,{plain});
        const invocation = createInvocation({...identity,app,generation:1,signal:session.signal},{preferences});
        try {
          const catalogPreferences = invocation.services.preferences;
          await invocation.run(() => runApp(session,catalog,{catalogPreferences}));
          returned = true;
        } finally {
          invocation.dispose();
          session.close();
        }
      });
    });
    t.after(() => {
      for (const socket of sockets) socket.destroy();
      server.close();
    });
    server.listen(0,host);
    await once(server,'listening');
    const port = String(server.address().port);
    const client = spawn('ssh',ssh.args(port),{cwd:ssh.cwd,env:ssh.env,timeout:15000});
    const screen = new xterm.Terminal({cols:80,rows:24,allowProposedApi:true});
    t.after(() => {
      if (client.exitCode === null && client.signalCode === null) client.kill();
      screen.dispose();
    });
    await once(client,'spawn');
    let transcript = Buffer.alloc(0);
    client.stdout.on('data',data => {
      if (plain) transcript = Buffer.concat([transcript,data]);
      else screen.write(encoding === 'cp437' ? decodeCP437(data) : data);
    });
    let error = '';
    client.stderr.on('data',data => { error += data; });
    const closed = once(client,'close');
    async function expect(text) {
      for (let attempt=0;attempt<400;attempt++) {
        if (client.exitCode !== null) break;
        if (plain) {
          const page = encoding==='cp437' ? decodeCP437(transcript) : transcript.toString();
          if (page.includes(text)) return;
        } else for (let i=0;i<screen.rows;i++)
          if (screen.buffer.active.getLine(i).translateToString(true).includes(text)) return;
        await delay(10);
      }
      assert.fail(`Missing ${text}. ${error}`);
    }
    await expect('example.workbench');
    assert.deepEqual(admissions,[[principal,encoding,true]]);
    // A plain-only session already has the text layout. P cannot change
    // the caller's preference there. Only the language switch may save.
    if (plain) {
      await expect('APPLICATION CATALOG  Plain');
      assert.equal(preferences.open({...principal,app}).read().revision,0);
    }
    client.stdin.write('p');
    await expect('APPLICATION CATALOG  Plain');
    // Keep the original screen session in English. Switch the text stream
    // to Spanish and wait for fresh bytes after each keyboard action.
    const actions = plain ? [
      ['l','Catálogo de aplicaciones  Texto'],['\x1b[B','example.reader'],['\r','Intercambio de fotos'],
      ['n','Cosecha de manzanas'],['\x0c','Cosecha de manzanas'],['\x1b','example.reader'],
    ] : [['\x1b[B','example.reader'],['\r','Print swap'],['n','Apple harvest'],['\x1b','example.reader']];
    for (const [input,text] of actions) {
      if (plain) {
        assert.equal(transcript.includes(0x1b),false);
        transcript = Buffer.alloc(0);
      }
      client.stdin.write(input);
      await expect(text);
    }
    client.stdin.write('\x1b');
    assert.deepEqual(await closed,[0,null],error);
    assert.equal(returned,true);
    const saved = preferences.open({...principal,app}).read();
    assert.equal(saved.schema,1);
    if (plain) assert.equal(transcript.includes(0x1b),false);
    assert.equal(saved.revision,1);
    assert.deepEqual(saved.data,plain ? {plain:false,locale:'es'} : {plain:true});
    // The SSH username and the host's authenticated user ID are distinct.
    assert.equal(preferences.open({...principal,app,user:'reader'}).read().revision,0);
  });
}

// Opt-in loopback check. Requires OpenSSH's ssh and ssh-keygen on PATH.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import xterm from '@xterm/headless';
import ssh2 from 'ssh2';
import {createInvocation} from '@lowtolerance/taf/host';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {createSettings} from '@lowtolerance/taf/settings';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {sshTransport} from '@lowtolerance/taf/transport/ssh';
import catalog from '../examples/catalog/app.js';

const host = '127.0.0.1';
const profiles = [['ansi','cp437'],['xterm-256color','utf8']];
for (const plain of [false,true]) for (const [term,encoding] of profiles) {
  test(`OpenSSH Ed25519 and JSX catalog over ${term} (${encoding}, ${plain ? 'text' : 'screen'})`, {timeout:20000}, async t => {
    const cwd = mkdtempSync(join(tmpdir(),'taf-openssh-'));
    const env = {PATH:process.env.PATH,HOME:cwd,TERM:term};
    const read = name => readFileSync(join(cwd,name),'utf8');
    t.after(() => rmSync(cwd,{recursive:true,force:true,maxRetries:3}));
    const keygen = (...args) => execFileSync('ssh-keygen',args,{cwd,env,encoding:'utf8',timeout:5000});
    for (const name of ['host','caller'])
      keygen('-q','-t','ed25519','-N','','-C','taf-test','-f',name);
    const key = ssh2.utils.parseKey(read('caller.pub'));
    const fingerprint = keygen('-l','-E','sha256','-f','caller.pub').split(/\s+/)[1];
    const principal = {tenant:'test-board',user:'local-reader'};
    const preferences = createSettings(), app = 'example.catalog';
    const admissions = [];
    let signed = false, returned = false;
    const options = {
      Server:ssh2.Server, hostKeys:[read('host')],
      authorizePublicKey(request) {
        if (request.username !== 'reader' || request.remote !== host ||
            request.algorithm !== 'ssh-ed25519' || request.fingerprint !== fingerprint) return;
        signed = request.signed;
        return {key,principal};
      },
    };
    const sockets = new Set();
    const server = createServer(socket => {
      sockets.add(socket);
      socket.once('close',() => sockets.delete(socket));
      sshTransport(socket,options,async (link,identity) => {
        admissions.push([identity,link.caps.encoding,signed]);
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
    writeFileSync(join(cwd,'known_hosts'),`[${host}]:${port} ${read('host.pub')}`);

    // Pin the temporary server and bypass agent, user and system settings.
    const client = spawn('ssh',[
      '-F','none','-tt','-e','none','-o','BatchMode=yes','-o','PreferredAuthentications=publickey',
      '-o','IdentitiesOnly=yes','-o','IdentityAgent=none','-i','caller','-o','StrictHostKeyChecking=yes',
      '-o','UserKnownHostsFile=known_hosts','-o','GlobalKnownHostsFile=none','-o','UpdateHostKeys=no',
      '-p',port,'reader@'+host,
    ],{cwd,env,timeout:15000});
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
    assert.deepEqual(saved.data,plain ? {plain:true,locale:'es'} : {plain:true});
    // The SSH username and the host's authenticated user ID are distinct.
    assert.equal(preferences.open({...principal,app,user:'reader'}).read().revision,0);
  });
}

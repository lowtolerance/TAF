// npm run lookout -- [--demo] [--dir folder] [--ssh port] [--host address]
import { createServer } from 'node:net';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { join, resolve } from 'node:path';
import { userInfo } from 'node:os';
import { parseArgs } from 'node:util';
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { stdioTransport } from '@lowtolerance/taf/transport/stdio';
import { sshTransport } from '@lowtolerance/taf/transport/ssh';
import { lookout } from './app.js';
import { openDemo } from './demo.js';
import { openHub } from './hub.js';

export async function show(transport, hub, services) {
  const session = new TerminalSession(transport);
  try { await runApp(session,lookout,{hub,...services,bell:() => session.control(Buffer.from([7]))}); }
  catch (error) { if (!(error instanceof Disconnected)) throw error; }
  finally { session.close(); }
}

// Viewers share one passphrase. They can read, check and take incidents, but
// never open the update controls.
export async function serveSsh(hub, {dir, port, host = '127.0.0.1', password}) {
  if (typeof password !== 'string' || password.length < 12) throw Error('Set LOOKOUT_PASSWORD to 12 or more characters to use --ssh');
  const ssh2 = (await import('ssh2').catch(() => { throw Error('SSH needs the ssh2 package. Run: npm install ssh2'); })).default;
  const file = join(dir,'host.key');
  mkdirSync(dir,{recursive:true,mode:0o700});
  for (let i = 0; i < 8 && !existsSync(file); i++) {
    const key = ssh2.utils.generateKeyPairSync('ed25519').private;
    if (!(ssh2.utils.parseKey(key) instanceof Error)) writeFileSync(file,key,{mode:0o600,flag:'wx'});
  }
  const hostKeys = [readFileSync(file)], digest = text => createHash('sha256').update(text).digest(), secret = digest(password);
  const server = createServer(socket => sshTransport(socket,{Server:ssh2.Server,hostKeys,
    authenticate({method, username, password:given}) {
      if (method !== 'password' || !timingSafeEqual(digest(given ?? ''),secret)) return false;
      return {allow:true,principal:username};
    }},(transport, name) => show(transport,hub,{name,operator:false})));
  server.maxConnections = 32;
  await new Promise((ready, fail) => server.once('error',fail).listen(port,host,ready));
  return server;
}

async function main() {
  const {values} = parseArgs({options:{demo:{type:'boolean'},dir:{type:'string'},ssh:{type:'string'},host:{type:'string'}}});
  const dir = resolve(values.dir ?? '.lookout');
  const opened = values.demo ? await openDemo() : {hub:await openHub({dir})};
  let server;
  try {
    if (values.ssh) {
      const port = Number(values.ssh);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('--ssh needs a port number');
      server = await serveSsh(opened.hub,{dir,port,host:values.host,password:process.env.LOOKOUT_PASSWORD});
    }
    await show(stdioTransport(),opened.hub,{name:userInfo().username,operator:true});
  } finally {
    server?.close();
    await (opened.close ?? opened.hub.close)();
  }
}
if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  try { await main(); process.exit(0); }
  catch (error) { console.error(error.message); process.exit(1); }
}

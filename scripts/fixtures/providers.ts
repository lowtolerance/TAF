// Compile against real provider declarations, including ws's two different
// upgrade policies and ssh2's injected sockets. No listener is started.
import { createServer } from 'node:http';
import type { Socket } from 'node:net';
import { Server, utils } from 'ssh2';
import { WebSocketServer } from 'ws';
import { TerminalSession, type ByteTransport } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { attachWebTransport } from '@lowtolerance/taf/transport/web';
import { sshTransport } from '@lowtolerance/taf/transport/ssh';
import { createInvocation } from '@lowtolerance/taf/host';
import { telnetTransport } from '@lowtolerance/taf/transport/telnet';
import sqlite from '@lowtolerance/taf/sqlite';

const server = createServer();
function connected(t: ByteTransport) {
  return runApp(new TerminalSession(t), sqlite);
}
const wss = attachWebTransport({
  WebSocketServer, server,
  verifyClient(info) { return info.origin === 'https://example.org'; },
}, connected);
wss.clients.forEach(socket => socket.close());
attachWebTransport({
  WebSocketServer, server,
  verifyClient(info, done) { done(info.secure && info.req.url === '/ws'); },
}, connected);

declare const socket: Socket;
declare const hostKeys: Buffer[];
sshTransport(socket, {
  Server, hostKeys,
  authenticate:({username}) => ({allow:false, principal:{username}}),
}, (link, user) => {
  const title: string = user?.username ?? 'Guest';
  return runApp(new TerminalSession(link), sqlite, {title});
});
telnetTransport(socket, {}, connected);

// Keep provider types optional in TAF. Check real parsed keys and typed
// principals against the packed archive, separately from the legacy callback.
declare const approved: ReadonlyMap<string, {
  login: string; publicKey: string; tenant: string; user: string;
}>;
sshTransport(socket, {
  Server, hostKeys,
  async authorizePublicKey({username, fingerprint, signal}) {
    signal.throwIfAborted();
    const record = approved.get(fingerprint);
    if (!record || record.login !== username) return false;
    const key = utils.parseKey(record.publicKey);
    if (key instanceof Error || key.isPrivateKey()) return false;
    return {key, principal:{tenant:record.tenant, user:record.user}};
  },
}, async (transport, principal) => {
  if (!principal) return transport.close();
  const invocation = createInvocation({
    user:principal.user, tenant:principal.tenant, app:'reader', generation:1,
  });
  try {
    await invocation.run(() => runApp(new TerminalSession(transport), sqlite));
  } finally {
    invocation.dispose();
  }
});

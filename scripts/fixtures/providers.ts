// Compile against real provider declarations, including ws's two different
// upgrade policies and ssh2's injected sockets. No listener is started.
import { createServer } from 'node:http';
import type { Socket } from 'node:net';
import { Server } from 'ssh2';
import { WebSocketServer } from 'ws';
import { TerminalSession, type ByteTransport } from '@lowtolerance/taf/session';
import { runApp } from '@lowtolerance/taf/runtime';
import { attachWebTransport } from '@lowtolerance/taf/transport/web';
import { sshTransport } from '@lowtolerance/taf/transport/ssh';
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

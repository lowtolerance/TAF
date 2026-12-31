import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { sshTransport } from '../src/transport/ssh.js';

test('SSH disables Nagle before handing the connection to ssh2', () => {
  const calls = [];
  class Server extends EventEmitter {
    injectSocket(socket) { calls.push('inject'); socket.emit('close'); }
  }
  const socket = new EventEmitter();
  socket.setNoDelay = flag => calls.push(flag);
  sshTransport(socket, { Server, hostKeys: [] }, () => {});
  assert.deepEqual(calls, [true, 'inject']);
  sshTransport(new EventEmitter(), { Server, hostKeys: [] }, () => {});
});

import type { Socket } from 'node:net';
import type { EventEmitter } from 'node:events';
import type { ByteTransport } from '../session/index.js';

export interface Authentication {
  method: 'password' | 'keyboard-interactive';
  username: string;
  password?: string;
  remote: string;
  signal: AbortSignal;
}

type Decision<P> = boolean | {allow: boolean; principal?: P};
export interface SSHOptions<K, P> {
  Server: new (options: {hostKeys: K[]; keepaliveInterval: number; keepaliveCountMax: number}) =>
    EventEmitter & { injectSocket(socket: Socket): unknown };
  hostKeys: K[];
  setupMs?: number;
  authenticate?(request: Authentication): Decision<P> | Promise<Decision<P>>;
}

export function sshTransport<K, P = unknown>(
  socket: Socket, options: SSHOptions<K, P>,
  onConnect: (transport: ByteTransport, principal?: P) => void | Promise<void>
): void;

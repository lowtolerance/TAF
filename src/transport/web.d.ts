import type { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import type { ByteTransport } from '../session/index.js';

// Derive the host's server and upgrade policy types from its ws constructor.
// Applications that use other transports need no ws dependency.
type Provider = new (...args: never[]) => EventEmitter;
type Options<C extends Provider> = NonNullable<ConstructorParameters<C>[0]>;
type Option<C extends Provider, K> = K extends keyof Options<C> ? Options<C>[K] : unknown;
export interface WebOptions<C extends Provider> {
  WebSocketServer: C;
  server: NonNullable<Option<C, 'server'>>;
  verifyClient?: Option<C, 'verifyClient'>;
  path?: string;
  resolvePeer?(request: IncomingMessage): string | undefined;
  allowEvents?: boolean;
  helloMs?: number;
  pingMs?: number;
}

export function attachWebTransport<C extends Provider>(
  options: WebOptions<C>, onConnect: (transport: ByteTransport) => void | Promise<void>
): InstanceType<C>;

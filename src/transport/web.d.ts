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
  /** Whether the caller's own link is encrypted. Trust a forwarded protocol only from a known proxy. */
  resolveSecure?(request: IncomingMessage): boolean | undefined;
  allowEvents?: boolean;
  helloMs?: number;
  pingMs?: number;
}

// ws accepts a one-argument predicate or a two-argument completion callback.
// Contextual typing of that union loses both parameters for inline handlers.
// Supply the longer parameter list first and keep the provider's full union
// for options objects and providers that support only a predicate.
type Callback<C extends Provider> = Exclude<Option<C, 'verifyClient'>, (info: never) => boolean>;
export function attachWebTransport<C extends Provider>(
  options: Omit<WebOptions<C>, 'verifyClient'> & {verifyClient: Callback<C>},
  onConnect: (transport: ByteTransport) => void | Promise<void>
): InstanceType<C>;
export function attachWebTransport<C extends Provider>(
  options: WebOptions<C>, onConnect: (transport: ByteTransport) => void | Promise<void>
): InstanceType<C>;

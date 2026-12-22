import type { ReadStream, WriteStream } from 'node:tty';
import type { Readable, Writable } from 'node:stream';
import type { Capabilities } from '../term/caps.js';
import type { ByteTransport } from '../session/index.js';

export type StdioOptions =
  | { input?: ReadStream; output?: WriteStream; caps?: Capabilities }
  | { input?: Readable; output?: Writable; caps: Capabilities };

export function stdioTransport(options?: StdioOptions): ByteTransport & {
  readonly kind: 'stdio';
  readonly closed: boolean;
};

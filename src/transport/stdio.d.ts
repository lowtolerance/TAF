import type { ReadStream, WriteStream } from 'node:tty';
import type { Readable, Writable } from 'node:stream';
import type { Capabilities } from '../term/caps.js';
import type { ByteTransport } from '../session/index.js';

export type StdioOptions = (
  | { input?: ReadStream; output?: WriteStream; caps?: Capabilities }
  | { input?: Readable; output?: Writable; caps: Capabilities }
) & {
  /** Close on Ctrl+C in a local TTY. Set false to receive it as a key. The app must offer another exit. */
  interrupt?: boolean;
  /** Set false with a plain text session to leave terminal scrollback intact. */
  alternateScreen?: boolean;
};

export function stdioTransport(options?: StdioOptions): ByteTransport & {
  readonly kind: 'stdio';
  readonly closed: boolean;
};

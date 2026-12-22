import type { Buffer } from 'node:buffer';
import type { Socket } from 'node:net';
import type { ByteTransport } from '../session/index.js';

export class TelnetParser {
  constructor(handlers: {
    data(chunk: Buffer): void;
    option(command: number, option: number): void;
    subneg(bytes: number[]): void;
  });
  feed(bytes: Uint8Array): void;
}

export function escapeIAC<T extends Uint8Array>(bytes: T): T | Buffer;
export function telnetTransport(
  socket: Socket, options: {allowPlaintext?: boolean; negotiateMs?: number},
  onConnect: (transport: ByteTransport) => void | Promise<void>
): void;

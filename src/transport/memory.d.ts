import { EventEmitter } from 'node:events';
import type { Capabilities } from '../term/caps.js';
import type { KeyInput } from '../term/input.js';
import type { CellFrame } from '../session/index.js';

export interface MemoryOptions<Cells extends boolean> {
  cols?: number;
  rows?: number;
  cells?: Cells;
  caps?: Capabilities;
  capacity?: number;
}

export class MemoryTransport<Cells extends boolean = false> extends EventEmitter {
  constructor(options?: MemoryOptions<Cells>);
  readonly cells: Cells;
  readonly kind: 'memory';
  readonly caps: Capabilities;
  readonly closed: boolean;
  readonly cols: number;
  readonly rows: number;
  send(input: Cells extends true ? KeyInput : string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  write(output: Cells extends true ? CellFrame : Uint8Array): boolean;
  take(): (Cells extends true ? CellFrame : Uint8Array)[];
  close(): void;
}

import { EventEmitter } from 'node:events';
import type { Capabilities } from '../term/caps.js';
import type { PointerInput, DragPointerInput } from '../ui/view.js';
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
  // Omitting cells always constructs a byte transport, even when the caller
  // writes an explicit type argument.
  constructor(...args: [options: MemoryOptions<Cells> & {cells: Cells}] |
    (false extends Cells ? [options?: MemoryOptions<Cells>] : never));
  readonly cells: Cells;
  readonly kind: 'memory';
  readonly caps: Capabilities;
  readonly closed: boolean;
  readonly cols: number;
  readonly rows: number;
  send(input: Cells extends true ? KeyInput | PointerInput | DragPointerInput |
    (KeyInput & {phase:'press'|'release'; actionRevision:number}) |
    {name:'cancel';phase:'cancel';actionRevision:number} : string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  write(output: Cells extends true ? CellFrame : Uint8Array): boolean;
  take(): (Cells extends true ? CellFrame : Uint8Array)[];
  close(): void;
}

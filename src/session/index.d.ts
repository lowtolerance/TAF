import type { Buffer } from 'node:buffer';
import type { EventEmitter } from 'node:events';
import type { Capabilities } from '../term/caps.js';
import type { Clock, KeyDecoder, DecoderOptions } from '../term/decoder.js';
import type { KeyInput } from '../term/input.js';
import type { Screen, ScreenSnapshot } from '../term/screen.js';

export interface CellFrame extends ScreenSnapshot {
  cursor: Screen['cursor'];
  /** Echo this token with pointer input for this frame. Absent for keyboard-only views. */
  pointerRevision?: number;
  /** Echo this token with physical keyboard reports for this action view. */
  actionRevision?: number;
  /** Accept primary move and cancel reports only while this flag is present. */
  pointerDrag?: true;
}

interface Endpoint extends Pick<EventEmitter, 'on' | 'off'> {
  readonly kind?: string;
  readonly remote?: string;
  readonly cols: number;
  readonly rows: number;
  readonly closed?: boolean;
  close(): void;
}

export interface ByteTransport extends Endpoint {
  readonly cells?: false;
  readonly binary?: boolean;
  /** Current local output backlog. Return undefined when unavailable. */
  queuedBytes?(): number | undefined;
  readonly caps: Capabilities;
  write(bytes: Uint8Array): boolean;
}

export interface CellTransport extends Endpoint {
  readonly cells: true;
  write(frame: CellFrame): boolean;
}

export type Transport = ByteTransport | CellTransport;
export interface SessionOptions {
  /** Append semantic text on byte transports. Reserves Ctrl+L for rereading. */
  plain?: boolean;
  /** true enables cell events on virtual hosts or SGR on byte hosts. Default follows explicit caps. */
  mouse?: boolean | 'none' | 'sgr' | 'legacy';
  /** Opt in only on cell hosts reporting key-up and focus cancellation. */
  keyPhases?: boolean;
  /** Host-only grant from bitmapSurface(). Lets a full-screen Bitmap reach this
   * caller as pixels. Omit for text. Never derive it from a terminal name. */
  bitmap?: import('../term/bitmap.js').BitmapSurface | ((caps: import('../term/bitmap.js').BitmapCapabilities) => import('../term/bitmap.js').BitmapSurface);
  /** Host-only grant from rbiSurface(). Lets a client that answered with RBI1 draw
   * the whole session from instructions. Omit for text. */
  scene?: import('../term/rbi.js').SceneSurface;
  clock?: Clock;
  /** Soft scheduled rendering budget on byte transports. */
  linkBytesPerSecond?: number;
  /** Use passive local backlog samples for scheduled rendering. Default true. */
  adaptiveTransport?: boolean;
  maxKeys?: number;
  diagnostics?: boolean;
  beforeClose?: () => void;
  /** Local host only. Observe active runView trees including nested application views. */
  onSemantics?(items: readonly import('../ui/semantics.js').SemanticItem[]): void;
  createDecoder?(emit: (key: KeyInput) => void, options: DecoderOptions): KeyDecoder;
}

export interface RawOptions {
  backspace?: 'bs' | 'del';
  observe?: (text: string) => void;
}

type Receive = (bytes: Buffer) => unknown;
export interface Transfer {
  readonly signal: AbortSignal;
  write(bytes: Uint8Array): boolean;
  drain(): Promise<void>;
  onData(listener: Receive): () => boolean;
}
export interface RawHandle extends Pick<Transfer, 'signal' | 'write'> {
  close(): void | Promise<void>;
}

export class Disconnected extends Error {
  constructor(cause?: unknown);
}

export class TerminalSession {
  constructor(transport: Transport, options?: SessionOptions);
  readonly screen: Screen;
  readonly cols: number;
  readonly rows: number;
  readonly closed: boolean;
  readonly signal: AbortSignal;
  readonly reading: boolean;
  readonly diagnostics: undefined | {
    queueDepth:number; queueHighWater:number; overflows:number; blockedWrites:number;
    deferredFlushes:number; flushes:number; inputSamples:number;
    lastInputToFlushMs:number; maxInputToFlushMs:number;
  };
  readonly transferring: boolean;
  readonly queue: KeyInput[];
  post<E extends KeyInput>(event: E): void;
  control(bytes: Uint8Array): void;
  /** Host write readiness only. Verify explicit graphics capabilities separately. */
  readonly bitmapReady: boolean;
  /** Submit one bounded host-encoded image. Never queues a blocked frame. */
  tryBitmap(bytes: Uint8Array): boolean;
  key(ms?: undefined, signal?: AbortSignal): Promise<KeyInput>;
  key(ms?: number, signal?: AbortSignal): Promise<KeyInput | null>;
  flush(): void;
  binary<R>(job: (io: Transfer) => R): Promise<Awaited<R>>;
  raw<R>(job: (io: Transfer) => R, options?: RawOptions): Promise<Awaited<R>>;
  openRaw(onInput: Receive, options?: RawOptions): RawHandle;
  close(cause?: unknown): void;
}

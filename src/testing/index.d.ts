import type { Application } from '../runtime/index.js';
import type { CellFrame, TerminalSession } from '../session/index.js';
import type { ProfileName } from '../term/caps.js';
import type { Clock } from '../term/decoder.js';
import type { LayoutInspection, MotionInspection, MotionMode } from '../ui/view.js';
import type { SemanticItem } from '../ui/semantics.js';

/** Per-caller logical time for input decoding and ui.key(ms). Does not replace global timers. */
export interface TestClock extends Clock {
  now(): number;
  advance(ms: number): void;
  readonly pending: number;
}
export function createTestClock(): TestClock;

export type CaptureStep =
  | {key: string}
  | {text: string}
  | {resize: readonly [cols: number, rows: number]}
  | {click: readonly [col: number, row: number]}
  | {advance: number};
export interface CaptureOptions {
  /** web uses cell frames. ansi and modern use the byte decoder and renderer. */
  profile?: ProfileName;
  cols?: number;
  rows?: number;
  mouse?: boolean;
  /** Request the preview's bounded metadata for the last JSX draw. */
  inspect?: boolean;
  plain?: boolean;
  clock?: TestClock;
  steps?: readonly CaptureStep[];
  /** Wall-clock deadline for cooperative apps, independent of the logical clock. */
  timeoutMs?: number;
}
export interface CapturedFrame extends Omit<CellFrame, 'fg' | 'bg' | 'at'> {
  fg: number[];
  bg: number[];
  at: number[];
}
export interface CaptureInspection {
  summary:string;
  tree:{depth:number; label:string; calls:string[]; location:string}[];
  note:string;
  layout?:LayoutInspection[];
  motion?:{mode:MotionMode; fps:number; timelines:(MotionInspection & {token:number})[]};
}
export interface AppCapture<R> {
  inspector?: CaptureInspection;
  profile: ProfileName;
  cols: number;
  rows: number;
  /** Logical screen at the last flush, before terminal-specific fallback. */
  frame: CapturedFrame;
  /** Logical rows separated by newlines, or the decoded stream in plain mode. */
  text: string;
  /** Exact transport output through the capture boundary, empty for web. */
  wireBase64: string;
  semantics: readonly SemanticItem[];
  diagnostics: NonNullable<TerminalSession['diagnostics']>;
  exited: boolean;
  /** Only available for normal exits. App-defined values may be private or non-serializable. */
  result: Awaited<R> | undefined;
}

/** Run one trusted application, stopping after each step at its next input wait or exit. */
export function captureApp<R>(app: Application<R>, options?: CaptureOptions): Promise<AppCapture<R>>;
export function captureApp<R, S extends object>(
  app: Application<R, S>, options: CaptureOptions & {services: S}
): Promise<AppCapture<R>>;

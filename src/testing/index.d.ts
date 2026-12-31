import type { Application } from '../runtime/index.js';
import type { CellFrame, TerminalSession } from '../session/index.js';
import type { ProfileName } from '../term/caps.js';
import type { Clock } from '../term/decoder.js';
import type { LayoutInspection, MotionInspection, MotionMode } from '../ui/view.js';
import type { SemanticItem } from '../ui/semantics.js';
import type { DebugReport } from '../dev/debug.js';

import type { CaptureLifecycle } from './budgets.js';
export * from './budgets.js';
export * from './compare.js';
export * from './replay.js';

/** Per-caller time for input decoding, ui.key(ms) and runView animation. Global timers are untouched. */
export interface TestClock extends Clock {
  now(): number;
  advance(ms: number): void;
  readonly pending: number;
}
export function createTestClock(): TestClock;
/** Deterministic test sequence in [0,1) for an unsigned 32-bit seed. */
export function createTestRandom(seed: number): () => number;

export type CaptureStep =
  | {key: string}
  | {text: string}
  | {resize: readonly [cols: number, rows: number]}
  | {click: readonly [col: number, row: number]}
  /** One primary gesture. 2–64 in-bounds cells, press first and release last. */
  | {drag: readonly (readonly [col: number, row: number])[]}
  | {wheel: readonly [col: number, row: number, deltaRows: -1 | 1]}
  /** Web only. Normalized primary touch press/release in cell coordinates. */
  | {tap: readonly [col: number, row: number]}
  /** Whole milliseconds, or step to the next framework timer with createTestClock(). */
  | {advance: number | 'frame'};
export interface CaptureOptions {
  /** web uses cell frames. ansi and modern use the byte decoder and renderer. */
  profile?: ProfileName;
  cols?: number;
  rows?: number;
  mouse?: boolean;
  reducedMotion?: boolean;
  /** Explicitly grant ui.services.random. Cannot override an existing random service. */
  seed?: number;
  /** Request the preview's bounded metadata for the last JSX draw. */
  inspect?: boolean;
  /** Include a bounded per-caller debug report. Implies inspect. */
  debug?: boolean;
  plain?: boolean;
  clock?: TestClock;
  /** Per-session resource probes called after cleanup. Each count should return to zero. */
  resources?: Readonly<Record<string, () => number>>;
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
  /** Includes teardown, independent of golden snapshots and recorded inputs. */
  debug?: DebugReport;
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
  /** Measured after cleanup, independently of the last frame and diagnostics. */
  lifecycle: CaptureLifecycle;
  exited: boolean;
  /** Only available for normal exits. App-defined values may be private or non-serializable. */
  result: Awaited<R> | undefined;
}

/** Run one trusted application, stopping after each step at its next input wait or exit. */
export function captureApp<R>(app: Application<R>, options?: CaptureOptions): Promise<AppCapture<R>>;
export function captureApp<R, S extends object>(
  app: Application<R, S>, options: CaptureOptions & {services: S}
): Promise<AppCapture<R>>;
export * from './progressive.js';

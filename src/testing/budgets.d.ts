import type { AppCapture } from './index.js';

/** Sampled after the session is closed and cooperative application teardown finishes. */
export interface CaptureLifecycle {
  sessionClosed: boolean;
  transportClosed: boolean;
  settled: boolean;
  reading: boolean;
  transferring: boolean;
  transportListeners: number;
  timersBefore: number;
  timersAfter: number;
  /** Outstanding timers created during this run. Only available for createTestClock(). */
  newTimers?: number;
  /** Explicit caller-scoped counts sampled after the application has settled. */
  resources?: Record<string, number>;
}

/** Checks the caller-local clock, session, transport and queue overflows. */
export function assertCleanCapture(capture: Pick<AppCapture<unknown>, 'lifecycle' | 'diagnostics'>): void;

export interface CaptureSummary {
  schema: 1;
  /** Platform, architecture and Node version. */
  environment: string;
  /** Counts grouped by profile, final geometry and input-to-flush sample count. */
  mix: string;
  captures: number;
  timedCaptures: number;
  inputSamples: number;
  flushes: number;
  /** Total byte transport output through the capture boundary. Cell frames count as zero. */
  wireBytes: number;
  blockedWrites: number;
  deferredFlushes: number;
  overflows: number;
  queueHighWater: number;
  /** Nearest-rank p95 across caller maxima. Callers without input samples are excluded. */
  p95CallerMaxMs: number | null;
  maxInputToFlushMs: number | null;
}

type Measurement = Pick<AppCapture<unknown>, 'profile' | 'cols' | 'rows' | 'diagnostics' | 'wireBase64'>;
export function summarizeCaptures(captures: readonly Measurement[]): CaptureSummary;

/** Inclusive upper bounds. Counts are totals except for the maximum queue depth. */
export type CaptureBudget = {
  flushes?: number;
  wireBytes?: number;
  blockedWrites?: number;
  deferredFlushes?: number;
  overflows?: number;
  queueHighWater?: number;
  p95CallerMaxMs?: number;
  maxInputToFlushMs?: number;
} & (
  | {baseline?: never; maxRegressionPct?: never}
  /** Relative p95CallerMaxMs check. Use matched hardware, workload and trace. */
  | {baseline: CaptureSummary; maxRegressionPct: number}
);
export function assertCaptureBudget(captures: readonly Measurement[], limits: CaptureBudget): CaptureSummary;

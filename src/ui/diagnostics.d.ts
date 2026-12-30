import type { RunOptions, ViewHost } from './view.js';

export interface ViewDiagnosticsSnapshot {
  readonly frames: number;
  readonly coalesced: number;
  readonly yieldDue: number;
  /** Number of recent frames used for both duration statistics. */
  readonly sampled: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly started: number;
  readonly active: number;
  readonly completed: number;
  readonly failed: number;
  readonly cancelled: number;
}

export interface ViewDiagnostics {
  readonly onFrame: NonNullable<RunOptions<void>['onFrame']>;
  /** Wrap each monitored entry explicitly, including any child apps. */
  track<U extends ViewHost, R>(app: (ui: U) => R): (ui: U) => Promise<Awaited<R>>;
  snapshot(): ViewDiagnosticsSnapshot;
}

/** Per-monitor counters and a recent window of 1–4096 durations (default 120). */
export function createViewDiagnostics(options?: {capacity?: number}): ViewDiagnostics;

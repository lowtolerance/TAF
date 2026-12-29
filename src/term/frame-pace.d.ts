/** A single caller's mutable transport counters and optional status probe. */
export interface FrameLink {
  /** Optional current local writer backlog, sampled before and after each accepted frame. */
  readonly queuedBytes?: number;
  readonly busy?: boolean;
  /** Cumulative encoded output bytes. */
  readonly bytes?: number;
  /** Optional positive byte rate, enforced after each indivisible frame. */
  readonly bytesPerSecond?: number;
  /** Cumulative probe replies. Alternatively, call heard() directly. */
  readonly heard?: number;
  probe?(): void;
}

/** Gate presentation only. Keep simulation and input on their own clocks. */
export declare class FramePace {
  constructor(link?: FrameLink, clock?: () => number);
  readonly painted: number;
  readonly skipped: number;
  /** Smoothed status probe turnaround in milliseconds, zero when unavailable. */
  readonly latency: number;
  /** Passive service rate after headroom. Zero until sustained backlog. */
  readonly estimatedBytesPerSecond: number;
  /** Estimated visual lead in milliseconds, capped at 100. */
  readonly leadMs: number;
  /** Retain one presentation sample until due or the revision changes. */
  region<T>(fps: number): (sample: (leadMs: number) => T, revision?: unknown) => T;
  heard(): void;
  ready(): boolean;
  sent(): void;
}

/** A single caller's mutable transport counters and optional status probe. */
export interface FrameLink {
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
  heard(): void;
  ready(): boolean;
  sent(): void;
}

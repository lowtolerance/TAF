/** A single caller's mutable transport counters and optional status probe. */
export interface FrameLink {
  /** Optional current local writer backlog, sampled before and after each accepted frame. */
  readonly queuedBytes?: number;
  readonly busy?: boolean;
  /** Cumulative encoded output including host probes when frameBytes is absent. */
  readonly bytes?: number;
  /** Cumulative encoded frame bytes only. Charges the delta from ready() to sent(). */
  readonly frameBytes?: number;
  /** Optional positive byte rate, enforced after each indivisible frame. */
  readonly bytesPerSecond?: number;
  /** Cumulative probe replies. Alternatively, call heard() directly. */
  readonly heard?: number;
  probe?(): void;
}

/** Gate presentation only. Keep simulation and input on their own clocks. */
export declare class FramePace {
  constructor(link?: FrameLink, clock?: () => number);
  /** Host-only gate. Passively uses this session's encoded frames, queue and byte limit.
   * Optional status probes have one owner per SSH or Telnet session using the standard
   * decoder. Plain text, virtual terminals and other transports always stay passive.
   */
  static forSession(session: import('../session/index.js').TerminalSession, options?: {
    statusProbes?: boolean;
    clock?: () => number;
  }): FramePace;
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

export type TimelineProperty = 'x' | 'y' | 'fg' | 'bg' | 'frame';
export type TransitionKind = 'wipe' | 'slide' | 'wipeDown' | 'slideDown' | 'cut';

export type TimelineTrack = {
  target: string;
  atMs?: number;
  durationMs: number;
  easing?: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';
} & (
  | {transition: TransitionKind; property?: never; from?: never; to?: never; keyframes?: never}
  | ({property: TimelineProperty; transition?: never} & (
    | {from: number; to: number; keyframes?: never}
    | {from?: never; to?: never; keyframes: readonly {atMs: number; value: number}[]}
  ))
);

export interface TimelineSpec {
  id: string;
  tracks: readonly TimelineTrack[];
  /** Additional passes after the first. Incompatible with loop. */
  repeat?: number;
  loop?: boolean;
  /** Positive offsets in a single pass. Equal times preserve declaration order. */
  markers?: readonly {name: string; atMs: number}[];
}

export interface TimelineOptions {
  now?: () => number;
  onMarker?(name: string): void;
  /** Request a new presentation after an external playback control. */
  onChange?(): void;
}

export interface TimelineSample {
  target: string;
  property: TimelineProperty | TransitionKind;
  value: number;
}

export interface TimelinePlayer {
  readonly status: 'playing' | 'paused' | 'finished' | 'cancelled';
  readonly finished: Promise<'finished' | 'cancelled'>;
  /** Length of a single pass. */
  readonly durationMs: number;
  /** Sampled playhead across passes. Loops may reverse into negative time. */
  readonly positionMs: number;
  readonly skippedMarkers: number;
  sample(at?: number): TimelineSample[];
  nextUpdateIn(fps?: number): number | undefined;
  pause(): void;
  resume(): void;
  seek(ms: number): void;
  reverse(): void;
  setRate(rate: number): void;
  finish(): void;
  cancel(): void;
}

/** Timer-free player. Pass monotonic milliseconds from the same clock to sample(). */
export function createTimeline(spec: TimelineSpec, options?: TimelineOptions): TimelinePlayer;

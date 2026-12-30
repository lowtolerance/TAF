export type TimelineProperty = 'x' | 'y' | 'fg' | 'bg' | 'frame';
export type TransitionKind = 'wipe' | 'slide' | 'wipeDown' | 'slideDown' | 'cut' | 'dissolve';
export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'easeInCubic' |
  'easeOutCubic' | 'easeInOutCubic' | 'easeInOutSine' | 'hold';

/** Apply a timeline curve to normalized progress in [0,1]. */
export function ease(name: Easing, progress: number): number;

export type TimelineTrack = {
  target: string;
  atMs?: number;
  durationMs: number;
  easing?: Easing;
} & (
  | {transition: TransitionKind; seed?: number; property?: never; from?: never; to?: never; keyframes?: never}
  | ({property: TimelineProperty; transition?: never} & (
    | {from: number; to: number; keyframes?: never}
    | {from?: never; to?: never; keyframes: readonly {
        atMs: number;
        value: number;
        /** Override the track curve on the segment beginning at this point. */
        easing?: Easing;
      }[]}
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

interface TimelineOffset {
  /** Optional label in the immediate parent group. */
  label?: string;
  /** Relative to the label (or group start), plus stagger for children. */
  atMs?: number;
}
export interface TimelineGroup {
  labels?: Readonly<Record<string, number>>;
  staggerMs?: number;
  markers?: readonly ({name: string} & TimelineOffset)[];
  /** Flat TimelineSpec children must be single-pass. Groups may nest eight deep including root. */
  children: readonly ((TimelineTrack | TimelineGroup | TimelineSpec) & TimelineOffset)[];
}
export interface TimelineComposition extends TimelineGroup {
  id: string;
  repeat?: number;
  loop?: boolean;
}
/** Flatten groups and validate the result for either the JSX or imperative player. */
export function composeTimeline(composition: TimelineComposition): TimelineSpec;

export type TimelineControl = 'pause' | 'resume' | 'reverse' | 'setRate' | 'seek' | 'finish' | 'cancel';
export interface TimelineCue {
  readonly name: string;
  /** Scheduled time across all passes. */
  readonly atMs: number;
  /** Observed logical position, including any overshoot beyond the final
   * frame. Subtract atMs to measure lateness in timeline milliseconds. */
  readonly positionMs: number;
}

export interface TimelineOptions {
  now?: () => number;
  onMarker?(name: string): void;
  onCue?(cue: TimelineCue): void;
  /** Successful explicit commands only, before onChange. */
  onControl?(command: TimelineControl): void;
  /** Measure lookup and interpolation only when supplied. */
  onSampleCost?(channelIndex: number, elapsedMs: number): void;
  /** Request a new presentation after an external playback control. */
  onChange?(): void;
}

export interface TimelineSample {
  target: string;
  property: TimelineProperty | TransitionKind;
  value: number;
  seed?: number;
}

export interface TimelinePlayer {
  readonly status: 'playing' | 'paused' | 'finished' | 'cancelled';
  readonly finished: Promise<'finished' | 'cancelled'>;
  /** Length of a single pass. */
  readonly durationMs: number;
  /** Total length including repeats, Infinity for a loop. */
  readonly totalMs: number;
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

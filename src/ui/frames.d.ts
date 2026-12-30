import type { ScreenSnapshot } from '../term/screen.js';
import type { TimelineTrack } from './timeline.js';

type TimedFrame = {
  readonly durationMs: number;
  /** Rows separated by LF or CRLF. A short row is padded with spaces. */
  readonly data: string;
};

export type FrameSheet = {
  readonly version: 1;
  readonly cols: number;
  readonly rows: number;
} & (
  | {readonly kind: 'sprite'; readonly frames: readonly (TimedFrame & {fg?: number; bg?: number})[]}
  | {readonly kind: 'ansi'; readonly frames: readonly TimedFrame[]}
);

export interface FrameSequence {
  readonly cols: number;
  readonly rows: number;
  readonly frames: readonly ScreenSnapshot[];
  readonly durationsMs: readonly number[];
  readonly durationMs: number;
}

/** Decode local data once. Accepts verified package bytes, UTF-8 JSON or a plain sheet. */
export function decodeFrames(source: FrameSheet | string | Uint8Array): FrameSequence;
/** Hold each surface frame for its exact duration, including the last. */
export function frameTrack(target: string, sequence: FrameSequence, options?: {atMs?: number}): TimelineTrack;
/** Check frame, cell and time budgets before generating a custom sequence. */
export function validateSequence(cols: number, rows: number, durationsMs: readonly number[]): number;
/** Validate and freeze a detached copy for frequent redraws. */
export function prepareFrame(source:import('./node.js').Frame):import('./node.js').Frame;

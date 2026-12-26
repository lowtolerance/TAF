import type { AppCapture } from './index.js';
import type { Cell, Screen } from '../term/screen.js';
import type { SemanticItem } from '../ui/semantics.js';
import type { MotionMode } from '../ui/view.js';

export interface CaptureSnapshot {
  schema: 1;
  cols: number;
  rows: number;
  cursor: Screen['cursor'];
  /** Row-major cells. Empty glyphs mark wide-character continuations. */
  runs: [count: number, ch: string, fg: number, bg: number, at: number][];
  semantics: SemanticItem[];
  /** Opt in to compare exact terminal output, including plain-mode announcements. */
  wireBase64?: string;
}
export function snapshotCapture(
  capture: Pick<AppCapture<unknown>, 'frame' | 'semantics' | 'wireBase64'>,
  options?: {wire?: boolean}
): CaptureSnapshot;

export interface SnapshotDiff {
  equal: boolean;
  changedCells: number;
  /** First differences in row-major order, zero-based. Null denotes outside the frame. */
  cells: {col: number; row: number; expected: Cell | null; actual: Cell | null}[];
  changedSemantics: number;
  semanticIndices: number[];
  size?: {expected: {cols: number; rows: number}; actual: {cols: number; rows: number}};
  cursor?: {expected: Screen['cursor']; actual: Screen['cursor']};
  /** First differing byte. Null length means wire capture was omitted. */
  wire?: {offset: number; expectedBytes: number | null; actualBytes: number | null};
}
/** Limit bounds the examples per category (1–128, default 8). Counts are exact. */
export function diffSnapshots(expected: CaptureSnapshot, actual: CaptureSnapshot, options?: {limit?: number}): SnapshotDiff;
/** Throws with code TAF_SNAPSHOT and a structured diff on mismatch. */
export function assertSnapshot(expected: CaptureSnapshot, actual: CaptureSnapshot, options?: {limit?: number}): void;

export interface AccessibilityExpectations {
  /** Focused semantic label, or null for a static view. */
  focus?: string | null;
  labels?: readonly string[];
  /** Labels of enabled controls advertising one or more actions. */
  actions?: readonly string[];
  /** Requires an observed motion mode from the inspector. */
  motion?: MotionMode;
}
/** Checks the last semantic view. Throws with code TAF_ACCESSIBILITY and an issues array. */
export function assertAccessible(
  capture: Pick<AppCapture<unknown>, 'semantics' | 'inspector'>, expected?: AccessibilityExpectations
): void;

export interface MeasureProfile {
  readonly encoding: 'utf8' | 'cp437';
  readonly width: 'grapheme';
}

export interface MeasureRun {
  /** Half-open UTF-16 offsets into the original string, before substitution. */
  readonly start: number;
  readonly end: number;
  readonly display: string;
  readonly cells: 1 | 2;
}

export function measure(text: string, profile: MeasureProfile): readonly MeasureRun[];
export function clip(runs: readonly MeasureRun[], maxCells: number): string;

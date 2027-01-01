import type { Screen } from './screen.js';
export type DrawingOperation =
  | readonly ['line', x0: number, y0: number, x1: number, y1: number, color: number, width?: number]
  | readonly ['disc', x: number, y: number, radius: number, color: number];
/** Describe a finished cell picture as strokes over a plainer base of the same size. Coordinates are in cells. */
export function attachDrawing(picture: Screen, drawing: { base: Screen; ops: readonly DrawingOperation[] }): Screen;
/** Call after copying cells from one screen to another, with the same offset. */
export function carryDrawings(from: Screen, to: Screen, x?: number, y?: number): void;
export function visibleDrawings(frame: unknown): readonly unknown[];

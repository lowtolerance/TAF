import type { Frame, View } from './node.js';

export interface Bounds {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export interface DrawTarget extends Frame {
  set(x: number, y: number, ch: string, fg: number, bg: number, at: number): void;
}

/** Paint into a screen using local coordinates. The caller controls clear and flush. */
export declare function draw(screen: DrawTarget, tree: View, bounds?: Bounds): void;

export function createRegions(layout: (cols:number, rows:number) =>
  Record<string, Required<Bounds> & {build(): View}>): {
    invalidate(id?: string): void;
    render(screen: import('../term/screen.js').Screen): number;
  };

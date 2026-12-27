import type { Frame } from './node.js';

export interface TilemapOptions {
  /** World dimensions in tiles. */
  cols: number;
  rows: number;
  /** Viewport dimensions in terminal cells. */
  width: number;
  height: number;
  /** Equal-size frames, copied on construction. */
  tiles: readonly Frame[];
  /** Row-major tile indices. Omit for an empty map. -1 leaves a hole. */
  cells?: ArrayLike<number>;
}

export interface MapSprite {
  id: string;
  /** World position of the top left cell. */
  x: number;
  y: number;
  frame: Frame;
  zIndex?: number;
  mask?: Uint8Array;
  transparentSpaces?: boolean;
  pointerEvents?: 'auto' | 'none';
}

export interface DirtyRegion {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Tilemap {
  /** Live, map-owned viewport for an ordinary Surface. */
  readonly frame: Frame & {readonly coverage: Uint8Array};
  /** Change a tile for the next paint. */
  set(col: number, row: number, tile: number): void;
  /** Reset the viewport while keeping the world. Paint again before display. */
  resize(width: number, height: number): void;
  /** Camera origin in world cells and the complete sprite list for this paint. */
  paint(view?: {x?: number; y?: number; sprites?: readonly MapSprite[]}): readonly DirtyRegion[];
  /** Frontmost interactive sprite in viewport cells at the last successful paint. */
  hitTest(x: number, y: number): string | undefined;
}

/** Create an independent tile world and retained cell viewport. */
export function createTilemap(options: TilemapOptions): Tilemap;

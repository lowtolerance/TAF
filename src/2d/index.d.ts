import type {BitmapFrame} from '../ui/bitmap.js';

export type Tier2D = 'ansi16' | 'indexed256' | 'truecolor' | 'graphics';

declare const asset: unique symbol;
export interface Sprite2D {
  readonly [asset]: 'sprite';
  readonly width: number;
  readonly height: number;
}
/** Each code point describes one pixel. Spaces are transparent. Colors use packed 0xRRGGBB. */
export function createSprite(options: {
  rows: readonly string[];
  palette: Readonly<Record<string,number>>;
}): Sprite2D;

export interface Tilemap2D {
  readonly [asset]: 'map';
  readonly cols: number;
  readonly rows: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  /** Use -1 for an empty tile. */
  set(col: number, row: number, index: number): void;
}
export function createTilemap(options: {
  cols: number;
  rows: number;
  tiles: readonly Sprite2D[];
  cells?: ArrayLike<number>;
}): Tilemap2D;

export interface Renderer2D {
  readonly width: number;
  readonly height: number;
  readonly tier: Tier2D;
  /** Clear the frame, reset lighting and set the camera's world-space origin. */
  begin(options?: {x?: number; y?: number; background?: number}): Renderer2D;
  /** Scale the camera offset for subsequent drawing. Zero pins a layer to the screen. */
  layer(horizontal?: number, vertical?: number): Renderer2D;
  rect(x: number, y: number, width: number, height: number, color: number): Renderer2D;
  sprite(sprite: Sprite2D, x: number, y: number, options?: {
    outline?: number; flipX?: boolean; flipY?: boolean;
  }): Renderer2D;
  tiles(map: Tilemap2D, x?: number, y?: number): Renderer2D;
  /** Add a radial light in the current layer to the whole composition. */
  light(x: number, y: number, radius: number, intensity?: number): Renderer2D;
  /** The next finish reuses the same RGB565 pixel array. Ambient defaults to 1. */
  finish(options?: {ambient?: number}): Readonly<BitmapFrame>;
}
export function createRenderer2D(options: {
  width: number;
  height: number;
  tier?: Tier2D;
  dither?: boolean;
}): Renderer2D;

export interface Particles2D {
  readonly count: number;
  /** Returns false if the pool is full. */
  emit(particle: {x: number; y: number; vx?: number; vy?: number; life: number; color: number}): boolean;
  /** Duration and lifetime use the same time unit. Positive gravity accelerates downward. */
  step(dt?: number): void;
  draw(renderer: Renderer2D): void;
}
export function createParticles(options?: {capacity?: number; gravity?: number}): Particles2D;

import type {Sprite2D,Tilemap2D,Tier2D} from '../2d/index.js';

export interface GameArt {
  readonly rows: readonly string[];
  /** Packed RGB, keyed by a single code point. Spaces are transparent. */
  readonly palette: Readonly<Record<string,number>>;
}
export interface GameCell {
  readonly glyph: string;
  /** TAF screen color, including the RGB marker for truecolor and graphics. */
  readonly fg: number;
}
export type GameVariant = {
  readonly glyph?: string;
  /** ANSI or indexed palette index, or unmarked 0xRRGGBB for truecolor and graphics. */
  readonly fg?: number;
} & (GameArt | {rows?: never; palette?: never});
export type GameSprite = GameVariant & {
  readonly glyph: string;
  readonly fg: number;
  readonly variants?: Partial<Record<Tier2D,GameVariant>>;
};
export interface GameAssetSource {
  readonly version: 1;
  readonly sprites: Readonly<Record<string,GameSprite>>;
  readonly animations?: Readonly<Record<string,{
    readonly frames: readonly {readonly sprite: string; readonly ticks: number}[];
    readonly loop?: boolean;
  }>>;
  readonly maps?: Readonly<Record<string,{
    readonly cols: number;
    readonly rows: number;
    readonly tiles: readonly string[];
    /** Tile indices in row order. Use -1 for an empty tile. */
    readonly cells: readonly number[];
  }>>;
}
export interface GameAssets {
  /** Sprite ID at a nonnegative simulation tick. */
  frame(id: string,tick: number): string;
  cell(id: string,tier?: Tier2D): GameCell;
  sprite(id: string,tier?: Tier2D): Sprite2D;
  /** Each call creates a separate editable tilemap. */
  tilemap(id: string,tier?: Tier2D): Tilemap2D;
  /** Read the source map, independent of edits made to a tilemap. */
  tile(id: string,x: number,y: number): string | null;
  /** Check all dependencies before replacing the current pack. */
  reload(pack: string): void;
}
export function packGameAssets(source: GameAssetSource): string;
export function loadGameAssets(pack: string): GameAssets;
export function gameSpriteFromRGBA(options: {
  width: number; height: number; pixels: Uint8Array | Uint8ClampedArray;
  glyph: string; fg: number;
  x?: number; y?: number; w?: number; h?: number;
}): GameArt & GameCell;
/** Import a finite Tiled JSON layer using explicit global tile ID bindings. */
export function gameMapFromTiled(layer: {
  type: string; width: number; height: number; data: readonly number[];
},gids: Readonly<Record<number,string>>): NonNullable<GameAssetSource['maps']>[string];

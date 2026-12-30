import type {OffscreenSurface} from '../ui/composite.js';

export type BlockPalette = Readonly<Record<string,readonly [
  ansi16:number, indexed256:number, rgb:number, darkBackground?:number
]>>;
export interface BlockArt {
  /** Resolve a swatch for fine glyphs on the finished Surface. */
  color(swatch:string):number;
  /** Coordinates and dimensions are integers in half-cell space. */
  dot(x:number,y:number,swatch:string):void;
  rect(x:number,y:number,width:number,height:number,swatch:string):void;
  /** One swatch per code point. Spaces leave the existing art intact. */
  stamp(x:number,y:number,lines:readonly string[]):void;
  /** Refresh and return this artist's reusable TAF Surface frame. */
  finish():OffscreenSurface;
}
/** Compose cols × (2 * rows) samples on a CP437-compatible grid. */
export function createBlockArt(cols:number,rows:number,palette:BlockPalette,
  tier?:'ansi16'|'indexed256'|'truecolor'):BlockArt;

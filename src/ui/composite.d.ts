import type { Screen, ScreenSnapshot } from '../term/screen.js';

/** A bounded Screen back buffer with explicit coverage, owned by the caller. */
export interface OffscreenSurface extends Pick<Screen,
  'cols'|'rows'|'ch'|'fg'|'bg'|'at'|'set'|'get'|'put'|'center'|'fill'|'box'|'clear'|'resize'> {
  /** One byte per cell. A write covers the cell, including an explicit space. */
  readonly coverage: Uint8Array;
  /** Reset to a fully transparent surface. clear() writes opaque spaces. */
  erase():void;
  snapshot(): ScreenSnapshot & {coverage:Uint8Array};
  restore(frame:ScreenSnapshot & {coverage?:ArrayLike<number>}):void;
}
/** Allocate at most 262144 cells. Draw JSX into it or pass it to a Surface. */
export function createSurface(cols:number,rows:number):OffscreenSurface;

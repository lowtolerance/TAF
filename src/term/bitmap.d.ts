import type { TerminalSession } from '../session/index.js';
import type { RenderCaps, Screen } from './screen.js';
import type { BitmapFrame } from '../ui/bitmap.js';

export type GraphicsMode = 'text' | 'kitty' | 'sixel';
export type GraphicsRequest = GraphicsMode | 'auto';

/** Explicit host assertions. A terminal name alone never grants graphics. */
export interface BitmapCapabilities extends Partial<RenderCaps> {
  graphicsDisabled?: boolean;
  kittyGraphics?: boolean;
  /** Requires kittyGraphics. The terminal also confirmed frame edits, copies and switching. */
  kittyFrames?: boolean;
  sixel?: boolean;
  /** Sixel color registers, from 2 to 256. Default 256. */
  sixelColors?: number;
  cellWidth?: number;
  cellHeight?: number;
  plain?: boolean;
  cells?: boolean;
}

export type { BitmapFrame };

export interface BitmapSurface {
  readonly mode: GraphicsMode;
  /** Host-only exclusive presentation. On false, flush the text fallback. */
  present(session: TerminalSession, frame: BitmapFrame, options?: {
    /** Erase the text and hide the cursor in the same packet as the first image. */
    clear?: boolean;
  }): boolean;
  /** Retire this image on the session and invalidate the text front buffer. */
  release(session: TerminalSession): void;
  /** Standalone ASCII encoder. Empty output requests text fallback. */
  draw(frame: BitmapFrame, cols: number, rows: number): string;
  /** Cleanup for standalone draw(). Send before overlays, resize or exit. */
  clear(): string;
}

export function graphicsMode(caps?: BitmapCapabilities, request?: GraphicsRequest): GraphicsMode;
export function bitmapSurface(caps?: BitmapCapabilities, request?: GraphicsRequest, id?: number): BitmapSurface;

export interface BitmapRegion {
  /** Zero-based terminal column, row and extent in cells. */
  x:number;
  y:number;
  w:number;
  h:number;
  /** Preserve the aspect ratio by default. */
  fit?: 'contain' | 'stretch';
}

/** Convert packed 0xRRGGBB or TAF rgb() values to a bounded RGB565 frame. */
export function rasterFrame(source:{
  width:number;
  height:number;
  sample:(x:number,y:number)=>number;
}): BitmapFrame;

export interface AdaptiveDisplay {
  /** Optional cell HUD on the last row. Include essential status in the
   * plain description too. Blocked images are skipped. A revoked
   * image can still be replaced by a cell frame on drain. */
  present(frame: BitmapFrame, description?: string,
    hud?: string | ((screen: Screen, row: number) => void), compact?: boolean
  ): 'kitty' | 'sixel' | 'blocks' | 'plain' | 'skipped';
  /** After flushing fallback cells. A lazy frame runs only on eligible links.
   * An ordinary flush retires the region. */
  presentRegion(frame:BitmapFrame | (() => BitmapFrame), area:BitmapRegion): GraphicsMode | 'skipped';
  release(): void;
}
/** Host renderer. Defaults to text and uses only this session's live grants. */
export function adaptiveDisplay(session: TerminalSession, options?: {
  request?: GraphicsRequest;
  maxBitmapBytes?: number;
  id?: number;
  /** Host has confirmed the browser accepts Kitty with cell x/y fields. */
  webRegion?: boolean;
}): AdaptiveDisplay;

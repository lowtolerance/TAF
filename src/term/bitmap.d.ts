import type { TerminalSession } from '../session/index.js';
import type { RenderCaps } from './screen.js';
import type { BitmapFrame } from '../ui/bitmap.js';

export type GraphicsMode = 'text' | 'kitty' | 'sixel';
export type GraphicsRequest = GraphicsMode | 'auto';

/** Explicit host assertions. A terminal name alone never grants graphics. */
export interface BitmapCapabilities extends Partial<RenderCaps> {
  kittyGraphics?: boolean;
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

export interface AdaptiveDisplay {
  /** Return the selected path. A blocked or invalid frame is skipped. */
  present(frame: BitmapFrame, description?: string): 'kitty' | 'sixel' | 'blocks' | 'plain' | 'skipped';
  release(): void;
}
/** Exclusive host renderer. Defaults to text and uses only this session's live grants. */
export function adaptiveDisplay(session: TerminalSession, options?: {
  request?: GraphicsRequest;
  maxBitmapBytes?: number;
  id?: number;
}): AdaptiveDisplay;

import type { SurfaceProps, Tree } from './node.js';

export interface BitmapFrame {
  /** RGB565 scanlines with a row stride measured in pixels. */
  pixels: Uint16Array;
  width: number;
  height: number;
  pitch?: number;
}

/** Create with bitmapSurface() from @lowtolerance/taf/term/bitmap. Opaque here so
 * that views need no Node types. */
export interface BitmapGrant {
  readonly mode: 'text' | 'kitty' | 'sixel';
}

export interface BitmapProps extends Omit<SurfaceProps,
  'frame' | 'frames' | 'outgoingFrame' | 'continueTransition' | 'mask' | 'transparentSpaces'> {
  /** At most 524,288 pixels. Scaled to fit with its proportions kept. */
  frame: BitmapFrame;
}

/** Paint an image as half blocks. A granted caller sees the original pixels
 * through Kitty or Sixel while the image fills the screen with nothing over it.
 * An exported page shows the pixels at any size, under any later cells. */
export function Bitmap(props: BitmapProps): Tree;

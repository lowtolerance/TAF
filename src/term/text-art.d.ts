import type {OffscreenSurface} from '../ui/composite.js';
import type {Bounds} from '../ui/draw.js';
import type {Frame} from '../ui/node.js';
import type {PresentationCapabilities} from '../ui/progressive.js';
import type {TransitionKind} from '../ui/timeline.js';
import type {MotionMode} from '../ui/view.js';
import type {Lettering} from './lettering.js';
import type {ScreenSnapshot} from './screen.js';

export interface TextLayer {
  /** UTF-8 quadrants and Braille fall back to half blocks on CP437. */
  mask?: 'shade'|'half'|'quadrants'|'braille';
  ink?: number | readonly number[];
  paper?: number;
  dither?: 'none'|'spatial'|'temporal';
  /** Horizontal and vertical scroll speeds in cells per second. */
  dx?: number;
  dy?: number;
  /** Coordinates are in cells. Radius uses cell widths. Negative strength casts shade. */
  lights?: readonly {x:number;y:number;radius:number;strength?:number}[];
  clip?: Bounds;
}

export interface TextArt {
  readonly frame: OffscreenSurface;
  readonly type: Lettering;
  /** Zero in plain, reduced or off modes. */
  readonly atMs: number;
  /** Continuous sample coordinates in cells. Return null for a hole or a density in [0,1]. */
  layer(sample:(x:number,y:number,atMs:number)=>number|null,options?:TextLayer):this;
  /** Up to 1024 seeded, wrapping particles. Velocity is measured in cells per second. */
  particles(options?: {
    count?:number;seed?:number;glyph?:string;ink?:number;dx?:number;dy?:number;clip?:Bounds;
  }):this;
  transitionFrom(previous:Frame,progress:number,transition?:TransitionKind,seed?:number):
    ScreenSnapshot & {coverage?:Uint8Array};
}

/** Sample a smooth, repeatable field at arbitrary coordinates, including negatives. */
export function texture(x:number,y:number,seed?:number):number;
/** Build one ordinary terminal surface using a fresh, per-caller presentation snapshot. */
export function textArt(cols:number,rows:number,
  caps?:PresentationCapabilities & {readonly reducedMotion?:boolean;readonly boldBright?:boolean},
  options?:{atMs?:number;mode?:MotionMode}):TextArt;

import type { DrawTarget } from './draw.js';
import type { Frame } from './node.js';

/** Synchronous, local integer samples. A number is a constant brush. */
export type Brush = number | ((x:number,y:number)=>number);
export function solid(color:number):(x:number,y:number)=>number;
/** A clamped gradient between two distinct points using TAF RGB colors. */
export function linearGradient(x0:number,y0:number,x1:number,y1:number,from:number,to:number):(x:number,y:number)=>number;

export interface Drawing {
  /** Full surface dimensions in sample units. Clipping preserves the origin. */
  readonly width:number;
  readonly height:number;
  plot(x:number,y:number,brush:Brush):void;
  /** Includes both endpoints. Half ties round toward larger coordinates. */
  line(x0:number,y0:number,x1:number,y1:number,brush:Brush):void;
  /** Outline with the given outer dimensions. */
  rect(x:number,y:number,w:number,h:number,brush:Brush):void;
  fill(x:number,y:number,w:number,h:number,brush:Brush):void;
  /** Return a new local origin while preserving the current clip. */
  translate(dx:number,dy:number):this;
  /** Intersect the clip with a local rectangle without shifting the origin. */
  clip(x:number,y:number,w:number,h:number):this;
}

/** Draw one narrow glyph at a time on a Screen or Canvas. Recreate on resize. */
export function drawing(target:DrawTarget,options?:{glyph?:string;bg?:number;at?:number}):Drawing;
export interface SubcellDrawing extends Drawing {
  /** A live Surface frame shared by derived contexts, with two samples per cell. */
  readonly frame:Frame;
}
/** Allocate cols × rows terminal cells. Plot at cols × (2*rows) resolution. */
export function subcells(cols:number,rows:number,background?:number):SubcellDrawing;

import type { Scene, Camera, Renderer } from './scene.js';
export * from './scene.js';

export interface CellLabel {
  x:number; y:number; z:number; text:string;
  /** ANSI foreground 0-15 and background 0-7. */
  color?:number; background?:number; range?:number;
}
export interface CellFrame3D {
  readonly cols:number;
  readonly rows:number;
  readonly chars:string[];
  /** Packed 0xRRGGBB for preview. Use paint to preserve terminal palette indices. */
  readonly fg:Uint32Array;
  readonly bg:Uint32Array;
  paint(screen:{set(x:number,y:number,ch:string,fg:number,bg:number):void},x?:number,y?:number):void;
}
export interface CellViewport3D {
  readonly width:number;
  readonly height:number;
  render(scene:Scene,camera?:Camera,labels?:readonly CellLabel[]):CellFrame3D;
}
export interface ViewportOptions {
  tier?:'ansi16'|'indexed256'|'truecolor'|'graphics';
  cols?:number; rows?:number; width?:number; height?:number;
}
export function createViewport3D(options:ViewportOptions & {tier:'graphics'}):Renderer;
export function createViewport3D(options?:ViewportOptions & {tier?:'ansi16'|'indexed256'|'truecolor'}):CellViewport3D;
export function createViewport3D(options:ViewportOptions):CellViewport3D | Renderer;

export * from './obj.js';
export * from './sequence.js';

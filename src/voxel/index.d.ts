export declare const BLOCK: Readonly<{
  AIR:0; BEDROCK:1; STONE:2; EARTH:3; MOSS:4; WOOD:5; LEAF:6; SAND:7; CRYSTAL:8;
}>;
export declare const EYE: 1.6;
export interface Point { x:number; y:number; z:number }
export interface World {
  readonly spawn:Readonly<Point>;
  get(x:number,y:number,z:number):number;
  set(x:number,y:number,z:number,id:number):boolean;
}
export interface GeneratedWorld extends World {
  /** Latest successful write, null before the first write, undefined for replaced readers. */
  lastEdit?():Readonly<Point & {revision:number}>|null|undefined;
  biome(x:number,z:number):string;
  changes():IterableIterator<[number,number,number,number]>;
  override(x:number,y:number,z:number):number|null;
}
export interface Player extends Point {
  yaw:number; pitch:number; vy:number; grounded:boolean;
}
export interface Input {
  forward?:number; strafe?:number; turn?:number; look?:number; jump?:boolean;
}
export interface Hit extends Point {
  nx:number; ny:number; nz:number; distance:number; id:number;
}
export declare function createWorld(seed?:number):GeneratedWorld;
export declare function canOccupy(world:World,point:Point):boolean;
export declare function createPlayer(world:World):Player;
export declare function direction(player:Player):Point;
export declare function step(world:World,player:Player,input:Input,dtSeconds:number):Player;
export declare function raycast(world:World,x:number,y:number,z:number,dx:number,dy:number,dz:number,reach:number):Hit|null;
export declare function target(world:World,player:Player):Hit|null;
export declare function mine(world:World,player:Player):Hit|null;
export declare function place(world:World,player:Player,id:number,occupants?:Iterable<Point>):Hit|null;
export interface CellFrame {
  cols:number; rows:number; ch:string[]; fg:Int32Array; bg:Int32Array;
}
export interface PixelFrame {
  width:number; height:number; pixels:Uint16Array;
}
export interface Viewport<F> {
  /** Successful reuses, full traces, and retained terrain buffer capacity. */
  readonly terrainStats:Readonly<{hits:number; misses:number; bytes:number}>;
  render(world:World,player:Player,sky?:Daylight):F;
  project(world:World,player:Player,point:Point):{x:number;y:number;depth:number}|null;
}
export interface ViewportOptions {
  /** Retain one camera's geometric samples per viewport. Defaults to false. */
  reuseTerrain?:boolean;
  tier?:'ansi16'|'indexed256'|'truecolor'|'graphics';
  cols?:number; rows?:number; width?:number; height?:number;
}
export declare function createVoxelViewport(options:ViewportOptions & {tier:'graphics'}):Viewport<PixelFrame>;
export declare function createVoxelViewport(options?:ViewportOptions & {tier?:'ansi16'|'indexed256'|'truecolor'}):Viewport<CellFrame>;
export declare function createVoxelViewport(options:ViewportOptions):Viewport<CellFrame|PixelFrame>;
export interface Daylight {
  seconds:number; phase:'Dawn'|'Day'|'Dusk'|'Night'; light:number;
}
export declare function daylight(seconds:number):Daylight;
export interface Animal extends Point {
  kind:'Mote'|'Briar'; hp:number;
}
export interface Strike {
  kind:Animal['kind']; killed:boolean;
}
export interface Wildlife {
  readonly animals:ReadonlyArray<Animal>;
  step(players:Player[],sky:Daylight,dt:number):Player[];
  focus(player:Player):Animal|null;
  strike(player:Player,beforeHit?:(result:Strike)=>void):Strike|null;
}
export declare function createWildlife(world:World,seed?:number):Wildlife;

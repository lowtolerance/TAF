export declare const BLOCK: Readonly<{
  AIR:0; BEDROCK:1; STONE:2; EARTH:3; MOSS:4; WOOD:5; LEAF:6; SAND:7; CRYSTAL:8;
}>;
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
export declare function createWorld(seed?:number):GeneratedWorld;

/** A safe integer or a nonempty string of at most 128 UTF-16 units. */
export type GenerationSeed = number | string;
export type RandomSnapshot = {version:1; seed:GenerationSeed; index:number};
export interface SeededRandom {
  /** A number in [0,1). */
  next():number;
  /** A uniform integer in [0,limit). */
  int(limit:number):number;
  snapshot():RandomSnapshot;
  restore(snapshot:unknown):void;
}
export function createSeededRandom(seed:GenerationSeed):SeededRandom;
export function createGradientNoise(seed:GenerationSeed):(x:number,y:number)=>number;
export function createSimplexNoise(seed:GenerationSeed):(x:number,y:number)=>number;

export type GenerationPoint = {x:number; y:number};
export type GenerationOptions = {seed:GenerationSeed; width:number; height:number};
export type CellLayout = {width:number; height:number; rows:readonly string[]};
export type GeneratedMap = {
  width:number;
  height:number;
  /** Rows of '.' floor and '#' wall, with a solid outside border. */
  rows:string[];
  spawn:GenerationPoint;
  exit:GenerationPoint;
};
export type RoomBounds = GenerationPoint & {width:number; height:number};
export type CityBlock = RoomBounds & {zone:'market'|'works'|'housing'|'park'};
export function generateDungeon(options:GenerationOptions & {
  roomSpan?:number;
  modules?:readonly {id:string; rows:readonly string[]}[];
}):GeneratedMap & {rooms:(RoomBounds & {module?:string})[]};
export function generateCity(options:GenerationOptions & {
  blockSize?:number;
}):GeneratedMap & {blocks:CityBlock[]};
export function generateCave(options:GenerationOptions & {
  /** Initial wall probability. */
  density?:number;
  rounds?:number;
}):GeneratedMap;
/** Flood from a chosen tile, defaulting to the first floor tile. */
export function validateConnectivity(map:CellLayout,from?:GenerationPoint):{
  connected:boolean; reachable:number; total:number;
};
export function placeLoot(map:CellLayout,options:{
  seed:GenerationSeed;
  count:number;
  from?:GenerationPoint;
  exclude?:readonly GenerationPoint[];
  /** Minimum Manhattan distance to excluded points and earlier placements. */
  minDistance?:number;
  allow?:(x:number,y:number)=>boolean;
}):GenerationPoint[];

export type TerrainBiome = 'water'|'beach'|'meadow'|'forest'|'desert'|'mountain'|'snow';
export type TerrainCell = {height:number; biome:TerrainBiome};
export type TerrainChunk = {
  readonly id:string;
  /** Chunk coordinates. Multiply by size for world coordinates. */
  readonly x:number;
  readonly y:number;
  readonly size:number;
  readonly cells:readonly Readonly<TerrainCell>[];
};
export type TerrainSnapshot = {
  version:1;
  seed:GenerationSeed;
  size:number;
  scale:number;
  edits:(GenerationPoint & {cell:TerrainCell})[];
};
export interface Terrain {
  readonly seed:GenerationSeed;
  readonly size:number;
  readonly scale:number;
  sample(x:number,y:number):Readonly<TerrainCell>;
  /** Pass null to return to the seeded value. */
  set(x:number,y:number,cell:TerrainCell|null):void;
  chunk(cx:number,cy:number):TerrainChunk;
  /** Square window in chunks. Loaded includes edited chunks that need repaint. */
  stream(cx:number,cy:number,radius?:number):{loaded:TerrainChunk[]; unloaded:string[]};
  snapshot():TerrainSnapshot;
}
export function createTerrain(options:{seed:GenerationSeed; size?:number; scale?:number}):Terrain;
export function restoreTerrain(snapshot:unknown):Terrain;

export type CollapseTile = {
  id:string;
  /** Matching edge labels in north, east, south, west order. */
  edges:readonly [string,string,string,string];
  weight?:number;
};
export type CollapseResult = {status:'solved'; decisions:number; cells:string[]} |
  {status:'impossible'|'budget'; decisions:number; cells:[]};
/** Row-major wave function collapse with backtracking and optional pinned cells. */
export function collapseTiles(options:GenerationOptions & {
  tiles:readonly CollapseTile[];
  fixed?:readonly (GenerationPoint & {id:string})[];
  maxDecisions?:number;
}):CollapseResult;

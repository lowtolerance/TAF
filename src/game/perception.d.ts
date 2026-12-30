import type {EntityId} from './world.js';
export type SensePoint = {x:number; y:number};
export interface SpatialIndex {
  readonly size: number;
  /** Insert or replace a detached point sample for a positive entity ID. */
  set(id: EntityId, point: SensePoint): void;
  remove(id: EntityId): boolean;
  clear(): void;
  /** Inclusive Euclidean radius. Distance order, then ascending entity ID. */
  nearby(center: SensePoint, radius: number): EntityId[];
}
export function createSpatialIndex(options?: {cellSize?:number}): SpatialIndex;

export interface SenseOptions {
  range: number;
  /** Test intervening grid cells, excluding the two endpoints. */
  opaque?: (x:number,y:number)=>boolean;
}
export function canSee(from: SensePoint,to: SensePoint,options: SenseOptions & {
  /** Nonzero direction required for a field narrower than 360 degrees. */
  facing?: SensePoint;
  /** Full viewing angle in degrees, default 360. */
  fov?: number;
}): boolean;
export function canHear(from: SensePoint,to: SensePoint,options: SenseOptions & {
  /** Extra distance per blocked cell or corner, default 3. */
  wallCost?: number;
}): boolean;

export type Observation = {x:number; y:number; tick:number};
export type Awareness = {
  lastSeen: Observation | null;
  lastHeard: Observation | null;
  target: Observation | null;
  sense: 'sight' | 'sound' | null;
};
export function updateAwareness(previous: Awareness | null | undefined,options: {
  tick: number;
  seen?: SensePoint | null;
  heard?: SensePoint | null;
  /** Retain observations at most this many ticks old, default 30. */
  ttl?: number;
}): Awareness;

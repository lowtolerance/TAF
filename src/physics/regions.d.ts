import type {BodyOptions, BoxBody, Dimensions, PhysicsVector, PhysicsWorld} from './index.js';

/** Position is the centre in absolute world metres. Size gives full extents. */
export type PhysicsRegionBox<D extends Dimensions> = BodyOptions<D> & {
  type?: 'fixed';
  position: PhysicsVector<D>;
  size: PhysicsVector<D>;
};

export interface PhysicsRegionsOptions<D extends Dimensions> {
  /** Width of each horizontal chunk in metres. */
  size: number;
  /** Integer Chebyshev radius around each focus. Default 1. */
  radius?: number;
  /** Maximum union size, including empty regions. Default 256, maximum 4096. */
  maxRegions?: number;
  /** Synchronous, side-effect-free source. Chunk indices use floor, with z=0 in 2D.
   *  The combined active set can contain up to 16,384 boxes. */
  generate(x: number, z: number): readonly PhysicsRegionBox<D>[];
}

export interface PhysicsRegion<D extends Dimensions> {
  readonly x: number;
  readonly z: number;
  /** Owned by the region manager. Use refresh to apply edits. */
  readonly bodies: readonly BoxBody<D>[];
}

export interface PhysicsRegionStats {
  readonly active: number;
  readonly bodies: number;
  /** Cumulative loads, including replacement chunks. */
  readonly loaded: number;
  /** Cumulative removals, including replaced chunks. */
  readonly evicted: number;
}

export interface PhysicsRegions<D extends Dimensions> {
  /** Entries are ordered by x then z. Retained regions keep their body handles. */
  readonly regions: readonly PhysicsRegion<D>[];
  readonly stats: PhysicsRegionStats;
  /** Load the union of at most 4096 focus windows and remove the rest.
   *  All chunk indices must be within ±2^22. Returns true if membership changed. */
  update(positions: readonly PhysicsVector<D>[]): boolean;
  /** Regenerate one active region. Returns false for an inactive region. */
  refresh(x: number, z?: number): boolean;
  /** Remove all managed boxes, preserving other world bodies. */
  free(): void;
}

export function createPhysicsRegions<D extends Dimensions>(
  world: PhysicsWorld<D>, options: PhysicsRegionsOptions<D>
): PhysicsRegions<D>;

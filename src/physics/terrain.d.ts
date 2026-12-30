import type {BoxBody, Dimensions, PhysicsVector, PhysicsWorld} from './index.js';

/** TAF-Voxel block access. Zero is air and one is immutable bedrock. */
export interface VoxelSource {
  get(x:number, y:number, z:number): number;
  set(x:number, y:number, z:number, id:number): boolean;
}

export interface VoxelTerrainOptions<D extends Dimensions> {
  source: VoxelSource;
  /** Inclusive lower corner. The 2D plane uses z = 0 in the source. */
  min: PhysicsVector<D>;
  /** Positive integer extents, at most 16,384 unit cells in total. */
  size: PhysicsVector<D>;
}

export interface VoxelBlock<D extends Dimensions> {
  readonly position: PhysicsVector<D>;
  readonly id: number;
}

export interface VoxelCell<D extends Dimensions> extends VoxelBlock<D> {
  /** Adjacent cells can share a body. Read cells again after topology changes. */
  readonly body: BoxBody<D>;
}

export interface VoxelTerrain<D extends Dimensions> {
  readonly cells: readonly VoxelCell<D>[];
  /** False for out of bounds, unchanged, protected or rejected edits. */
  set(position: PhysicsVector<D>, id: number): boolean;
  /** Remove editable cells whose centres are at most radius metres away. */
  destroy(center: PhysicsVector<D>, radius: number): readonly VoxelBlock<D>[];
  /** Refresh the physics window after external changes to the source. */
  sync(): void;
  /** Remove this window's colliders without changing the source. */
  free(): void;
}

export function createVoxelTerrain<D extends Dimensions>(
  world: PhysicsWorld<D>, options: VoxelTerrainOptions<D>
): VoxelTerrain<D>;

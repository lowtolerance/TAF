import type {BallBody,DeformableKind,DeformableSnapshot,Dimensions,PhysicsMaterialName,
  PhysicsVector,PhysicsWorld} from './index.js';

export interface DeformableOptions<D extends Dimensions> {
  /** Defaults to mesh. Presets control stiffness, pinning, bending and yield. */
  kind?: DeformableKind;
  /** World-space centre of the initial node grid. */
  position: PhysicsVector<D>;
  /** Span between outer node centres. Use zero for each one-node axis. */
  size: PhysicsVector<D>;
  /** Node counts along each axis, from 2 to 1024 nodes in total. */
  resolution: PhysicsVector<D>;
  /** Fixed zero-based indices, X fastest. An empty list releases every pin. */
  pinned?: readonly number[];
  /** Total dynamic mass in kilograms, distributed evenly. */
  mass?: number;
  /** Collision radius, at most half the shortest spacing. */
  radius?: number;
  velocity?: PhysicsVector<D>;
  material?: PhysicsMaterialName;
  layer?: number;
  mask?: number;
  /** Axial link stiffness in N/m. */
  stiffness?: number;
  /** Relative velocity damping rate per second. */
  damping?: number;
  /** Ratio of second-neighbour bending to axial stiffness. */
  bend?: number;
  /** Bulk modulus for triangle area or tetrahedral volume. Zero disables it. */
  bulk?: number;
  /** Constraint passes per fixed tick, from 1 to 24. Default 6. */
  iterations?: number;
  /** Tear a link at this fractional extension beyond its current rest length. */
  tearStrain?: number;
  /** Begin plastic flow above this fractional compression or extension. */
  yieldStrain?: number;
  /** Plastic flow rate per second. */
  creep?: number;
  /** Maximum permanent change as a fraction of original length, between 0 and 1 exclusive. */
  plasticLimit?: number;
}

export interface Deformable<D extends Dimensions = Dimensions> {
  readonly id: number;
  readonly kind: DeformableKind;
  /** Initial node handles, including any later removed from the world. */
  readonly nodes: readonly BallBody<D>[];
  /** Distribute one impulse across all surviving mobile nodes. */
  applyImpulse(impulse: PhysicsVector<D>): void;
  /** Cut links crossing a world plane. Nodes on the plane stay on its positive side. */
  cut(axis: D extends 2 ? 0 | 1 : 0 | 1 | 2, coordinate: number): number;
  /** Live components, including detached single nodes. */
  groups(): readonly (readonly BallBody<D>[])[];
  /** Immutable topology. Look up node poses by body ID in the world snapshot. */
  snapshot(): DeformableSnapshot<D>;
  /** Retire remaining nodes, including detached components. Idempotent. */
  free(): void;
}

/** Attach a deformable lattice to an existing fixed-step world. */
export function createDeformable<D extends Dimensions>(
  world: PhysicsWorld<D>, options: DeformableOptions<NoInfer<D>>
): Deformable<D>;

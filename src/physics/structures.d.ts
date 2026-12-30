import type {BallBody,Dimensions,PhysicsBody,PhysicsJoint,PhysicsMaterialName,
  PhysicsVector,PhysicsWorld} from './index.js';

export interface BondOptions<D extends Dimensions> {
  /** Distinct solid bodies in the same orientation, at least one dynamic. */
  a: PhysicsBody<D>;
  b: PhysicsBody<D>;
  /** Damage budget in N·s, overriding the structure default. */
  strength?: number;
  /** Optional override of the relative attachment speed threshold in m/s. */
  breakSpeed?: number;
}
export interface StructureOptions<D extends Dimensions> {
  bonds: readonly BondOptions<D>[];
  /** Positive default damage budget in N·s for each weld. Default 10. */
  strength?: number;
  /** Impulse allowance per dynamic endpoint per tick in N·s. Default 1. */
  impactThreshold?: number;
  breakSpeed?: number;
}
export interface PhysicsBond<D extends Dimensions = Dimensions> {
  readonly a: PhysicsBody<D>;
  readonly b: PhysicsBody<D>;
  readonly joint: PhysicsJoint<D,'fixed'>;
  readonly strength: number;
  /** Remaining damage budget, zero when the weld is gone. */
  readonly health: number;
  readonly broken: boolean;
}
export interface PhysicsStructure<D extends Dimensions = Dimensions> {
  readonly bonds: readonly PhysicsBond<D>[];
  /** Damage every incident bond by amount. Returns the number broken. */
  damage(body: PhysicsBody<D>, amount: number): number;
  /** Live connected components, including detached individual members. */
  groups(): readonly (readonly PhysicsBody<D>[])[];
  /** Release the welds and leave all member bodies in the world. */
  free(): void;
}
export function createStructure<D extends Dimensions>(
  world: PhysicsWorld<D>, options: StructureOptions<D>
): PhysicsStructure<D>;

export interface SoftBodyOptions<D extends Dimensions> {
  position: PhysicsVector<D>;
  /** Full outside dimensions at rest, including the corner radii. */
  size: PhysicsVector<D>;
  /** Total mass in kg. Default 1. */
  mass?: number;
  /** Corner radius, at most 1/4 of the smallest span. Defaults to 1/5. */
  radius?: number;
  /** Spring stiffness, default 180. */
  stiffness?: number;
  /** Spring damping, default 5. */
  damping?: number;
  /** Optional radial break threshold for all springs in m/s. */
  breakSpeed?: number;
  material?: PhysicsMaterialName;
  velocity?: PhysicsVector<D>;
  layer?: number;
  mask?: number;
}
export interface PhysicsSoftBody<D extends Dimensions = Dimensions> {
  /** Initial corner balls. Bit 0 selects +X, bit 1 +Y and bit 2 +Z. */
  readonly nodes: readonly BallBody<D>[];
  /** All original edges and diagonals. */
  readonly springs: readonly PhysicsJoint<D,'spring'>[];
  /** Centre of the surviving nodes, including detached nodes. */
  readonly center: PhysicsVector<D>;
  /** Divide one total impulse evenly between surviving nodes. */
  applyImpulse(impulse: PhysicsVector<D>): void;
  /** Remove the remaining corner bodies and attached joints. */
  free(): void;
}
export function createSoftBody<D extends Dimensions>(
  world: PhysicsWorld<D>, options: SoftBodyOptions<D>
): PhysicsSoftBody<D>;

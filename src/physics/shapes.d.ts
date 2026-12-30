import type {Dimensions,PhysicsRotation,PhysicsVector} from './index.js';

export type PhysicsMaterialName = 'default'|'ice'|'rubber'|'wood'|'steel'|'stone';
/** In order of increasing priority when the two rules differ. */
export type PhysicsCombine = 'average'|'min'|'multiply'|'max';
export interface MaterialOptions {
  /** Gameplay preset. Explicit coefficients override individual preset values. */
  material?: PhysicsMaterialName;
  friction?: number;
  restitution?: number;
  frictionCombine?: PhysicsCombine;
  restitutionCombine?: PhysicsCombine;
}
export type PhysicsMaterial = Readonly<Required<MaterialOptions>>;
export interface CapsuleGeometry {
  readonly radius: number;
  /** Half of the straight segment along local Y. Caps add a radius at each end. */
  readonly halfHeight: number;
}
export interface ConvexGeometry<D extends Dimensions> {
  /** Unordered local points spanning the full dimension. At most 256. */
  readonly points: readonly PhysicsVector<D>[];
}
type PartShape<D extends Dimensions> =
  | {readonly shape:'box'; readonly size:PhysicsVector<D>}
  | {readonly shape:'ball'; readonly radius:number}
  | ({readonly shape:'capsule'} & CapsuleGeometry)
  | ({readonly shape:'convex'} & ConvexGeometry<D>);
type PartPose<D extends Dimensions> = {
  readonly position:PhysicsVector<D>;
  readonly rotation:PhysicsRotation<D>;
};
export type PhysicsPart<D extends Dimensions> = PartShape<D> & PartPose<D>;
export interface CompoundOptions<D extends Dimensions> {
  /** 1–32 child shapes in body-local coordinates. Mass is split equally among the parts. */
  readonly parts: readonly (PartShape<D> & Partial<PartPose<D>>)[];
}
export interface CompoundGeometry<D extends Dimensions> {
  readonly parts: readonly PhysicsPart<D>[];
}

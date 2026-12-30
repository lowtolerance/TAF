import type {Dimensions, PhysicsBody, PhysicsVector} from './index.js';

export interface CollisionOptions {
  /** 16-bit membership bitset, 1–65535. Defaults to layer 1. */
  layer?: number;
  /** 16-bit physical filter, 0–65535. Both bodies must accept one another. Defaults to all layers. */
  mask?: number;
  /** Report trigger transitions without physical response. Defaults to false. */
  sensor?: boolean;
}

export interface PhysicsQueryFilter<D extends Dimensions> {
  /** Ignore one live body in this world, including all its colliders. */
  exclude?: PhysicsBody<D>;
  /** Select body layers independently of their physical masks. Defaults to all layers. */
  mask?: number;
  /** Include sensors in addition to solid bodies. Defaults to false. */
  includeSensors?: boolean;
}

export interface RaycastOptions<D extends Dimensions> extends PhysicsQueryFilter<D> {
  origin: PhysicsVector<D>;
  /** Nonzero world direction. Normalized internally. */
  direction: PhysicsVector<D>;
  /** Positive distance in world units. */
  maxDistance: number;
}
export interface BallCastOptions<D extends Dimensions> extends RaycastOptions<D> {
  radius: number;
}
export interface OverlapBallOptions<D extends Dimensions> extends PhysicsQueryFilter<D> {
  position: PhysicsVector<D>;
  radius: number;
}
export interface OverlapBoxOptions<D extends Dimensions> extends PhysicsQueryFilter<D> {
  position: PhysicsVector<D>;
  /** Full extents of the axis-aligned query box. */
  size: PhysicsVector<D>;
}
export interface PhysicsHit<D extends Dimensions = Dimensions> {
  readonly body: PhysicsBody<D>;
  /** Distance travelled by the ray or ball centre, zero for initial overlap. */
  readonly distance: number;
  /** World-space contact point. */
  readonly point: PhysicsVector<D>;
  readonly normal: PhysicsVector<D>;
}

export interface PhysicsQueries<D extends Dimensions> {
  /** Nearest hit, breaking equal distances by lowest body ID. */
  raycast(options: RaycastOptions<D>): PhysicsHit<D> | null;
  castBall(options: BallCastOptions<D>): PhysicsHit<D> | null;
  /** Overlaps include each matching body once, ordered by ascending body ID. */
  overlapBall(options: OverlapBallOptions<D>): readonly PhysicsBody<D>[];
  overlapBox(options: OverlapBoxOptions<D>): readonly PhysicsBody<D>[];
}

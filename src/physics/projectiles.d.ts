import type {BallBody, Dimensions, PhysicsBody, PhysicsVector} from './index.js';
import type {CollisionOptions} from './spatial.js';

/** Shots and explosions ignore sensors and require both masks to match. */
type ImpactFilter = Pick<CollisionOptions, 'layer' | 'mask'>;
export interface ProjectileOptions<D extends Dimensions> extends ImpactFilter {
  position: PhysicsVector<D>;
  velocity: PhysicsVector<D>;
  /** Radius in metres. Default 0.1. */
  radius?: number;
  /** Mass in kilograms. Default 0.1. */
  mass?: number;
  /** Multiplier on world gravity. Set to zero for a straight shot. Default 1. */
  gravityScale?: number;
  /** Seconds until retirement, rounded up to the next whole tick. Default 5. */
  lifetime?: number;
}

export interface ExplosionOptions<D extends Dimensions> extends ImpactFilter {
  position: PhysicsVector<D>;
  /** Radius in metres, measured to the centre of each dynamic body. */
  radius: number;
  /** Peak impulse at the centre, decreasing linearly to zero at the edge. */
  impulse: number;
}

export interface PhysicsImpact<D extends Dimensions = Dimensions> {
  /** Retired identity only. Use the saved position for hit effects. */
  readonly projectile: BallBody<D>;
  readonly target: PhysicsBody<D>;
  /** World-space contact point estimated from the sweep or final contact. */
  readonly position: PhysicsVector<D>;
}

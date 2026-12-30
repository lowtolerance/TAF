import type {BoxBody, Dimensions, PhysicsBody, PhysicsVector} from './index.js';
import type {CollisionOptions} from './spatial.js';

export interface CharacterOptions<D extends Dimensions> extends Pick<CollisionOptions, 'layer' | 'mask'> {
  /** Initial box centre, not the feet. */
  position: PhysicsVector<D>;
  /** Full extents in metres, default 0.6 x 1.8 with depth 0.6 in 3D. */
  size?: PhysicsVector<D>;
  /** Horizontal speed in metres per second, default 4. */
  speed?: number;
  /** Upward takeoff speed in metres per second, default 6. */
  jumpSpeed?: number;
  /** Highest automatic stair in metres, default 0.35. Zero disables stepping. */
  stepHeight?: number;
  /** Walkable slope angle in radians in [0, pi/2), default pi/4. */
  maxSlope?: number;
}

export interface PhysicsCharacter<D extends Dimensions> {
  /** Upright kinematic box controlled by move(). Use world.removeBody to retire it. */
  readonly body: BoxBody<D>;
  /** True when the last step accepted a supported jump with positive takeoff speed. */
  readonly jumped: boolean;
  readonly grounded: boolean;
  readonly support: PhysicsBody<D> | null;
  /** Queue one tick of movement. X and Z are clamped to unit length together.
   * Y is ignored. Gravity acts along Y and a jump requires ground contact. */
  move(direction: PhysicsVector<D>, jump?: boolean): void;
}

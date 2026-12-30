import type {BoxBody,Dimensions,PhysicsRotation,PhysicsVector} from './index.js';
import type {CollisionOptions} from './spatial.js';
export interface VehicleOptions<D extends Dimensions> extends Pick<CollisionOptions, 'layer' | 'mask'> {
  position?: PhysicsVector<D>;
  velocity?: PhysicsVector<D>;
  rotation?: PhysicsRotation<D>;
  /** Chassis length, height and (in 3D) width, in metres. */
  size?: PhysicsVector<D>;
  mass?: number;
  radius?: number;
  /** Suspension travel in metres from full droop to the mount. */
  travel?: number;
  /** Per wheel, in N/m and N·s/m. */
  stiffness?: number;
  damping?: number;
  grip?: number;
  acceleration?: number;
  maxSpeed?: number;
}
export interface PhysicsWheel<D extends Dimensions> {
  readonly mount: PhysicsVector<D>;
  readonly position: PhysicsVector<D>;
  readonly compression: number;
  readonly grounded: boolean;
  readonly spin: number;
  readonly steer: number;
}
export interface PhysicsVehicle<D extends Dimensions> {
  readonly body: BoxBody<D>;
  readonly wheels: readonly PhysicsWheel<D>[];
  readonly radius: number;
  readonly travel: number;
  /** Signed speed along local +X in metres per second. */
  readonly speed: number;
  /** Mean compression in metres. */
  readonly compression: number;
  /** One tick of throttle and steering (-1..1), brake (0..1). Steering is 3D only. */
  drive(controls?: {throttle?: number; brake?: number; steer?: D extends 3 ? number : never}): void;
}

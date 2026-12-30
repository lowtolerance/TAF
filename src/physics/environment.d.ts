import type {Dimensions, PhysicsBody, PhysicsVector} from './index.js';

export interface EnvironmentOptions<D extends Dimensions> {
  kind: 'water' | 'wind';
  /** Centre and full extents of an axis-aligned region in metres. */
  position: PhysicsVector<D>;
  size: PhysicsVector<D>;
  /** Target velocity in m/s. Defaults to still water or air. */
  flow?: PhysicsVector<D>;
  /** Displaced mass per square metre (2D) or cubic metre (3D). Defaults to 1 for water. Wind requires 0. */
  buoyancy?: number;
  /** Nonnegative linear and angular drag rate in inverse seconds. Water defaults to 3 and wind to 1. */
  drag?: number;
  /** Select body membership layers independently of their collision masks. Defaults to all. */
  mask?: number;
}

export interface EnvironmentSample<D extends Dimensions> {
  /** Fraction of a solid body's total collider volume inside this region, from 0 to 1. */
  readonly fraction: number;
  /** Area (2D) or volume (3D) displaced. Compound parts contribute separately. */
  readonly volume: number;
  /** World-space centre of displacement, or the body origin for an empty sample. */
  readonly center: PhysicsVector<D>;
}

export interface PhysicsEnvironment<D extends Dimensions> extends Readonly<Required<EnvironmentOptions<D>>> {
  /** Sample immediately without advancing time. Ignores sensors and excluded layers. */
  sample(body: PhysicsBody<D>): EnvironmentSample<D>;
  setFlow(velocity: PhysicsVector<D>): void;
  /** Stop affecting bodies. Safe to repeat. */
  remove(): void;
}

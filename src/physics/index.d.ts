import type {Deformable} from './deformable.js';
export * from './deformable.js';
import type {EnvironmentOptions, PhysicsEnvironment} from './environment.js';
export * from './environment.js';
export * from './structures.js';
export * from './timeline.js';
import type {CollisionOptions, PhysicsQueries} from './spatial.js';
import type {MaterialOptions, PhysicsMaterial, CapsuleGeometry, ConvexGeometry,
  CompoundGeometry, CompoundOptions} from './shapes.js';
import type {MotorOptions, MotorJoint, PhysicsBreak} from './machines.js';
export * from './spatial.js';
export * from './shapes.js';
export * from './machines.js';
export * from './stream.js';
import type {VehicleOptions,PhysicsVehicle} from './vehicle.js';
export * from './vehicle.js';
import type {CharacterOptions, PhysicsCharacter} from './character.js';
import type {ProjectileOptions, ExplosionOptions, PhysicsImpact} from './projectiles.js';
import type {PhysicsSnapshot} from './snapshot.js';
export * from './snapshot.js';
export * from './character.js';
export * from './projectiles.js';
export * from './terrain.js';
export * from './regions.js';

export type Dimensions = 2 | 3;
export type PhysicsVector<D extends Dimensions> = D extends 2
  ? readonly [number, number] : readonly [number, number, number];
/** Radians in 2D. Quaternion [x, y, z, w] in 3D. */
export type PhysicsRotation<D extends Dimensions> = D extends 2
  ? number : readonly [number, number, number, number];

export interface WorldOptions<D extends Dimensions> {
  /** Integer 1–240. The host calls step() at this rate, default 60. */
  tickRate?: number;
  /** Metres per second squared. Defaults to -9.81 along Y. */
  gravity?: PhysicsVector<D>;
}

export interface BodyOptions<D extends Dimensions> extends CollisionOptions, MaterialOptions {
  type?: 'fixed' | 'dynamic' | 'kinematic';
  position?: PhysicsVector<D>;
  rotation?: PhysicsRotation<D>;
  velocity?: PhysicsVector<D>;
  /** Positive mass in kilograms. Defaults to 1. */
  mass?: number;
  /** Continuous collision detection for fast-moving dynamic bodies. */
  ccd?: boolean;
}

interface BodyState<D extends Dimensions> extends Readonly<Required<CollisionOptions>>, PhysicsMaterial {
  /** Positive identity unique to this world, never recycled after removal. */
  readonly id: number;
  readonly type: 'fixed' | 'dynamic' | 'kinematic';
  readonly position: PhysicsVector<D>;
  readonly rotation: PhysicsRotation<D>;
  readonly velocity: PhysicsVector<D>;
  readonly sleeping: boolean;
  /** Effective mass. Fixed and kinematic bodies report Infinity. */
  readonly mass: number;
  readonly ccd: boolean;
  setVelocity(velocity: PhysicsVector<D>): void;
  /** Dynamic bodies only. Contributions add for the next tick and then clear. */
  applyForce(force: PhysicsVector<D>): void;
  /** Dynamic bodies only. Omit the world-space point to act at the centre of mass. */
  applyImpulse(impulse: PhysicsVector<D>, worldPoint?: PhysicsVector<D>): void;
}

export type BoxBody<D extends Dimensions> = BodyState<D> & {
  readonly shape: 'box';
  readonly size: PhysicsVector<D>;
};
export type BallBody<D extends Dimensions> = BodyState<D> & {
  readonly shape: 'ball';
  readonly radius: number;
};
export type CapsuleBody<D extends Dimensions> = BodyState<D> & CapsuleGeometry & {readonly shape:'capsule'};
export type ConvexBody<D extends Dimensions> = BodyState<D> & ConvexGeometry<D> & {readonly shape:'convex'};
export type CompoundBody<D extends Dimensions> = BodyState<D> & CompoundGeometry<D> & {readonly shape:'compound'};
export type PhysicsBody<D extends Dimensions = Dimensions> =
  BoxBody<D> | BallBody<D> | CapsuleBody<D> | ConvexBody<D> | CompoundBody<D>;

export interface JointOptions<D extends Dimensions> {
  /** Body-local offsets from the centre. Both default to zero. */
  anchorA?: PhysicsVector<D>;
  anchorB?: PhysicsVector<D>;
  /** Allow the connected bodies to collide with each other. Default false. */
  collide?: boolean;
  /** Positive relative speed at the anchors in metres per second. */
  breakSpeed?: number;
}
export type SliderOptions<D extends Dimensions> = JointOptions<D> & MotorOptions & {axis:PhysicsVector<D>};
export type HingeOptions<D extends Dimensions> = JointOptions<D> & MotorOptions & {
  /** Local axis, default [0,0,1] in 3D. Omit in 2D. */
  axis?: D extends 3 ? PhysicsVector<3> : never;
};
export interface SpringOptions<D extends Dimensions> extends JointOptions<D> {
  length: number;
  stiffness: number;
  damping: number;
}
type JointState<D extends Dimensions> = Readonly<Required<Omit<JointOptions<D>,'breakSpeed'>>> & {
  readonly breakSpeed?:number;
  readonly a: PhysicsBody<D>;
  readonly b: PhysicsBody<D>;
};
type JointKinds<D extends Dimensions> = {
  fixed: {readonly type: 'fixed'};
  slider: MotorJoint & {readonly type:'slider'; readonly axis:PhysicsVector<D>};
  hinge: MotorJoint & {readonly type: 'hinge'; readonly axis: D extends 3 ? PhysicsVector<3> : undefined};
  rope: {readonly type: 'rope'; readonly length: number};
  spring: {readonly type: 'spring'; readonly length: number; readonly stiffness: number; readonly damping: number};
};
export type PhysicsJoint<D extends Dimensions = Dimensions, K extends keyof JointKinds<D> = keyof JointKinds<D>> =
  JointState<D> & JointKinds<D>[K];

export interface PhysicsContact<D extends Dimensions = Dimensions> {
  readonly type: 'start' | 'end';
  readonly a: PhysicsBody<D>;
  readonly b: PhysicsBody<D>;
}

export interface PhysicsTrigger<D extends Dimensions = Dimensions> {
  readonly type: 'enter' | 'exit';
  readonly sensor: PhysicsBody<D>;
  readonly other: PhysicsBody<D>;
}
export interface PhysicsWorld<D extends Dimensions = Dimensions> extends PhysicsQueries<D> {
  environment(options: EnvironmentOptions<D>): PhysicsEnvironment<D>;
  readonly deformables: readonly Deformable<D>[];
  readonly triggers: readonly PhysicsTrigger<D>[];
  readonly breaks: readonly PhysicsBreak<D>[];
  capsule(options: BodyOptions<D> & CapsuleGeometry): CapsuleBody<D>;
  convex(options: BodyOptions<D> & ConvexGeometry<D>): ConvexBody<D>;
  compound(options: BodyOptions<D> & CompoundOptions<D>): CompoundBody<D>;
  slider(a: PhysicsBody<D>, b: PhysicsBody<D>, options: SliderOptions<D>): PhysicsJoint<D,'slider'>;
  /** A detached, immutable display snapshot. Capturing never advances the simulation. */
  snapshot(): PhysicsSnapshot<D>;
  readonly dimensions: D;
  readonly tickRate: number;
  readonly tick: number;
  readonly gravity: PhysicsVector<D>;
  readonly bodies: readonly PhysicsBody<D>[];
  readonly joints: readonly PhysicsJoint<D>[];
  /** Collision transitions during the last step, excluding removed bodies. */
  readonly contacts: readonly PhysicsContact<D>[];
  character(options: CharacterOptions<D>): PhysicsCharacter<D>;
  vehicle(options?: VehicleOptions<D>): PhysicsVehicle<D>;
  projectile(options: ProjectileOptions<D>): BallBody<D>;
  explode(options: ExplosionOptions<D>): readonly PhysicsBody<D>[];
  readonly impacts: readonly PhysicsImpact<D>[];
  setGravity(gravity: PhysicsVector<D>): void;
  /** The size is the full extent along each local axis, in metres. */
  box(options: BodyOptions<D> & {size: PhysicsVector<D>}): BoxBody<D>;
  ball(options: BodyOptions<D> & {radius: number}): BallBody<D>;
  hinge(a: PhysicsBody<D>, b: PhysicsBody<D>, options?: HingeOptions<D>): PhysicsJoint<D,'hinge'>;
  fixed(a: PhysicsBody<D>, b: PhysicsBody<D>, options?: JointOptions<D>): PhysicsJoint<D,'fixed'>;
  rope(a: PhysicsBody<D>, b: PhysicsBody<D>, options: JointOptions<D> & {length: number}): PhysicsJoint<D,'rope'>;
  spring(a: PhysicsBody<D>, b: PhysicsBody<D>, options: SpringOptions<D>): PhysicsJoint<D,'spring'>;
  removeJoint(joint: PhysicsJoint<D>): void;
  /** Also removes all attached joints. */
  removeBody(body: PhysicsBody<D>): void;
  /** Advance by exactly 1/tickRate seconds, independently of frame output. */
  step(): void;
  /** Releases the world's WASM allocations. Safe to call more than once. */
  free(): void;
}

export function createPhysicsWorld(options?: WorldOptions<2> & {dimensions?: 2}): Promise<PhysicsWorld<2>>;
export function createPhysicsWorld<D extends Dimensions>(options: WorldOptions<D> & {dimensions: D}): Promise<PhysicsWorld<D>>;

/** Preload the optional solver, then create independent worlds synchronously. */
export function createPhysicsFactory(options?: WorldOptions<2> & {dimensions?: 2}): Promise<() => PhysicsWorld<2>>;
export function createPhysicsFactory<D extends Dimensions>(options: WorldOptions<D> & {dimensions: D}): Promise<() => PhysicsWorld<D>>;

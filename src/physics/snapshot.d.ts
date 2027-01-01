import type {Dimensions, PhysicsBody, PhysicsJoint, PhysicsVector} from './index.js';

type SerializedBody<B> = B extends unknown
  ? Omit<B,'mass'|'setVelocity'|'applyForce'|'applyImpulse'> & {
    /** Fixed and kinematic bodies use null for infinite effective mass. */
    readonly mass: number | null;
  } : never;
type SerializedJoint<J> = J extends unknown
  ? Omit<J,'a'|'b'|'axis'|'setMotor'> & {readonly a: number; readonly b: number} &
    (J extends {axis: infer A} ? A extends undefined ? {} : {readonly axis: A} : {})
  : never;

export type PhysicsSnapshotBody<D extends Dimensions = Dimensions> = SerializedBody<PhysicsBody<D>>;
export type PhysicsSnapshotJoint<D extends Dimensions = Dimensions> = SerializedJoint<PhysicsJoint<D>>;

export type DeformableKind = 'mesh' | 'rope' | 'cloth' | 'flag' | 'curtain' | 'net' |
  'jelly' | 'rubber' | 'flesh' | 'metal';
/** All node references are world body IDs, including those in links and cells. */
export interface DeformableSnapshot<D extends Dimensions = Dimensions> {
  readonly id: number;
  readonly kind: DeformableKind;
  readonly nodes: readonly number[];
  readonly links: readonly (readonly [a: number, b: number, restLength: number])[];
  readonly cells: readonly (D extends 2
    ? readonly [number,number,number] : readonly [number,number,number,number])[];
}

/** JSON-safe render state. Contact endpoints are live ids. Impact ids may already be retired. */
export interface PhysicsSnapshot<D extends Dimensions = Dimensions> {
  readonly worldId: string;
  /** Increases on every capture, including edits within a paused tick. */
  readonly revision: number;
  readonly dimensions: D;
  readonly tickRate: number;
  readonly tick: number;
  readonly gravity: PhysicsVector<D>;
  readonly bodies: readonly PhysicsSnapshotBody<D>[];
  /** Absent for worlds without deformables. */
  readonly deformables?: readonly DeformableSnapshot<D>[];
  readonly joints: readonly PhysicsSnapshotJoint<D>[];
  readonly contacts: readonly Readonly<{type: 'start' | 'end'; a: number; b: number}>[];
  readonly triggers: readonly Readonly<{type: 'enter' | 'exit'; sensor: number; other: number}>[];
  readonly breaks: readonly Readonly<{type: PhysicsJoint<D>['type']; a: number; b: number; speed: number}>[];
  readonly impacts: readonly Readonly<{projectile: number; target: number; position: PhysicsVector<D>}>[];
}

export interface PhysicsDelta<D extends Dimensions = Dimensions> {
  readonly worldId: string;
  readonly baseRevision: number;
  readonly revision: number;
  readonly tick: number;
  /** New or changed bodies in ascending id order. */
  readonly bodies: PhysicsSnapshot<D>['bodies'];
  readonly removed: readonly number[];
  /** Replacement topology, omitted when unchanged. An empty list clears all meshes. */
  readonly deformables?: readonly DeformableSnapshot<D>[];
  readonly gravity?: PhysicsVector<D>;
  readonly joints?: PhysicsSnapshot<D>['joints'];
  readonly contacts?: PhysicsSnapshot<D>['contacts'];
  readonly triggers?: PhysicsSnapshot<D>['triggers'];
  readonly breaks?: PhysicsSnapshot<D>['breaks'];
  readonly impacts?: PhysicsSnapshot<D>['impacts'];
}

/** Validate and freeze a decoded keyframe. Throws for invalid data. */
export function readPhysicsSnapshot<D extends Dimensions>(value: PhysicsSnapshot<D>): PhysicsSnapshot<D>;
export function readPhysicsSnapshot(value: unknown): PhysicsSnapshot;
export function diffPhysicsSnapshots<D extends Dimensions>(base: PhysicsSnapshot<D>, next: PhysicsSnapshot<D>): PhysicsDelta<D>;
/** Requires the exact base revision from the same world. Request a new keyframe on mismatch. */
export function applyPhysicsDelta<D extends Dimensions>(base: PhysicsSnapshot<D>, delta: PhysicsDelta<D>): PhysicsSnapshot<D>;

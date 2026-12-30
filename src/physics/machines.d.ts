import type {Dimensions,PhysicsBody,BallBody,BoxBody,CapsuleBody,PhysicsJoint,PhysicsVector,PhysicsWorld} from './index.js';

/** Targets in radians or metres (per second for velocity). */
export type PhysicsMotor = Readonly<{
  /** Positive damping, default 20. */
  damping?: number;
  /** Positive torque or force cap, default 1000. */
  maxForce?: number;
} & (
  | {velocity: number; position?: never; stiffness?: never}
  | {position: number; velocity?: never; /** Positive stiffness, default 100. */ stiffness?: number}
)>;

export interface MotorOptions {
  /** Increasing [min,max] angle in radians or travel in metres. */
  limits?: readonly [number,number];
  motor?: PhysicsMotor | null;
}

export interface MotorJoint {
  readonly limits?: readonly [number,number];
  readonly motor: PhysicsMotor | null;
  /** Wake both bodies and change the drive. Pass null to disengage. */
  setMotor(motor: PhysicsMotor | null): void;
}

export interface PhysicsBreak<D extends Dimensions = Dimensions> {
  readonly joint: PhysicsJoint<D>;
  /** Relative speed at the attachments in m/s, excluding free slider motion. */
  readonly speed: number;
}

export interface RagdollOptions<D extends Dimensions> {
  /** Torso centre. The dummy starts upright in the XY plane. */
  position: PhysicsVector<D>;
  /** Uniform multiplier for the 3.22 m reference pose. */
  scale?: number;
  /** Total mass in kg, default 10. */
  mass?: number;
  /** Optional break threshold in m/s for every hinge. */
  breakSpeed?: number;
  layer?: number;
  mask?: number;
}

type Limb = `${'left'|'right'}${'UpperArm'|'Forearm'|'Thigh'|'Shin'}`;
export interface PhysicsRagdoll<D extends Dimensions = Dimensions> {
  readonly parts: Readonly<{
    torso: BoxBody<D>;
    head: BallBody<D>;
  } & Record<Limb, CapsuleBody<D>>>;
  /** Stable initial handles, including detached limbs and broken links. */
  readonly bodies: readonly PhysicsBody<D>[];
  readonly joints: readonly PhysicsJoint<D,'hinge'>[];
  /** Remove remaining bodies and their attached joints. Safe to repeat. */
  free(): void;
}

export function createRagdoll<D extends Dimensions>(
  world: PhysicsWorld<D>, options: RagdollOptions<D>
): PhysicsRagdoll<D>;

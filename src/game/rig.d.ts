import type {PhysicsRagdoll} from '../physics/machines.js';
import type {PhysicsWorld,Dimensions} from '../physics/index.js';

export type RigPoint = {x:number; y:number};
export type RigRoot = RigPoint & {angle?:number};
/** Absolute local angles in radians. Missing bones take their bind angle. */
export type RigPose = Record<string,number>;
export type RigBone = {
  name:string;
  parent?:string | null;
  length:number;
  angle?:number;
  /** In parent coordinates, measured from its tip. */
  offset?:RigPoint;
};
export type RigSegment = RigPoint & {angle:number; endX:number; endY:number};
export interface Rig {
  forward(pose?:RigPose,root?:RigRoot): Record<string,RigSegment>;
  blend(from:RigPose,to:RigPose,weight:number): RigPose;
  /** Rotate the end bone and its parent. The end must attach directly at the parent's tip. */
  solveIK(options:{
    pose?:RigPose;
    root?:RigRoot;
    end:string;
    target:RigPoint;
    bend?:-1 | 1;
  }): {pose:RigPose; reachable:boolean; tip:RigPoint};
}
export function createRig(options:{bones:readonly RigBone[]}): Rig;
export function createRagdollRig(options?:{scale?:number}): Rig;

export type RigFrame = {root:RigPoint; pose:RigPose};
/** Read a live 2D or 3D physics ragdoll in its XY plane. */
export function readRagdollPose(doll:PhysicsRagdoll): RigFrame;
export type RagdollBlendState = RigFrame & {
  mode:'animated' | 'falling' | 'ragdoll' | 'recovering';
  ticks:number;
  source:RigFrame | null;
};
export interface RagdollBlend {
  start(animation:RigFrame): RagdollBlendState;
  /** Supply a live doll while physics owns the character. Omit it to recover. */
  step(previous:RagdollBlendState,animation:RigFrame,doll?:PhysicsRagdoll | null): RagdollBlendState;
}
export function createRagdollBlend(options?:{fallTicks?:number; recoveryTicks?:number}): RagdollBlend;
/** Set or release hinge drives, returning the number of surviving joints updated. */
export function driveRagdoll<D extends Dimensions>(world:PhysicsWorld<D>,doll:PhysicsRagdoll<D>,
  pose:RigPose | null,options?:{stiffness?:number; damping?:number; maxForce?:number}): number;
